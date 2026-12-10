import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

export const repository = 'mark-e-deyoung/open-space-duel';
export const approvedRequestSha256 = '4f4c73291a7a4ee1c0711c18678100e5527fbc62df181e8f5baf45aa9404de0a';
const fail = message => { throw new Error('exact source transport: ' + message); };
export const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const blobHash = bytes => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
const hex = (value, size) => typeof value === 'string' && new RegExp(`^[0-9a-f]{${size}}$`).test(value);
const fields = ['schemaVersion', 'publicRepository', 'candidateRef', 'publicTreeSha1', 'publicManifestSha256',
  'publicStageSha256', 'projectionPolicySha256', 'promotionPolicySha256', 'qualificationClass'];

export function validateRequest(request) {
  if (!request || Object.keys(request).length !== fields.length || !fields.every(key => Object.hasOwn(request, key)) ||
      request.schemaVersion !== 1 || request.publicRepository !== repository || request.qualificationClass !== 'private-required' ||
      !/^candidate\/[a-zA-Z0-9][a-zA-Z0-9._-]{1,95}$/.test(request.candidateRef) || request.candidateRef.includes('..') ||
      !hex(request.publicTreeSha1, 40) || fields.filter(key => key.endsWith('Sha256')).some(key => !hex(request[key], 64))) {
    fail('invalid closed public-only transport request');
  }
  return request;
}

export function parseApprovedRequest(bytes) {
  if (!Buffer.isBuffer(bytes) || hash(bytes) !== approvedRequestSha256) fail('request bytes differ from the independently approved one-shot request');
  return validateRequest(JSON.parse(bytes));
}

function safePath(value) {
  if (typeof value !== 'string' || !value || value.length > 240 || value.includes('\\') || value.includes(':') ||
      value.split('/').some(part => !part || part === '.' || part === '..' || /[^\x20-\x7e]/.test(part) ||
        (part.startsWith('.') && value !== '.nvmrc'))) fail('unsafe source path');
  return value;
}

export function stageHash(files) {
  const census = [...files].map(([name, bytes]) => ({ path: name, bytes: bytes.length, sha256: hash(bytes) }));
  census.sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
  return hash(Buffer.from(JSON.stringify({ schemaVersion: 1, files: census }) + '\n'));
}

export function verifyFiles(request, files) {
  validateRequest(request);
  if (!(files instanceof Map) || files.size < 2 || files.size > 1000) fail('invalid complete source inventory');
  for (const [name, bytes] of files) {
    safePath(name);
    if (!Buffer.isBuffer(bytes) || bytes.length > 1024 * 1024) fail('invalid or excessive source blob');
  }
  if (stageHash(files) !== request.publicStageSha256) fail('complete source bytes differ from independently approved stage');
  const manifestBytes = files.get('PUBLIC-PROJECTION-MANIFEST.json');
  if (!manifestBytes || hash(manifestBytes) !== request.publicManifestSha256) fail('public manifest bytes mismatch');
  const manifest = JSON.parse(manifestBytes);
  if (manifest.schemaVersion !== 2 || manifest.publicRepository !== repository ||
      manifest.qualificationClass !== 'private-required' || manifest.projectionPolicySha256 !== request.projectionPolicySha256 ||
      manifest.promotionPolicySha256 !== request.promotionPolicySha256 || !Array.isArray(manifest.files) ||
      manifest.files.length !== files.size - 1) fail('manifest scope or census mismatch');
  const seen = new Set();
  for (const file of manifest.files) {
    const name = safePath(file.path);
    const bytes = files.get(name);
    if (name === 'PUBLIC-PROJECTION-MANIFEST.json' || seen.has(name) || !bytes ||
        bytes.length !== file.bytes || blobHash(bytes) !== file.gitBlobSha1) fail('manifest path/blob/size mismatch');
    seen.add(name);
  }
  return manifest;
}

export async function prepareTransport(request, api) {
  validateRequest(request);
  const existing = await api('/git/ref/heads/' + request.candidateRef, 'GET', undefined, true);
  if (existing !== null) fail('candidate ref already exists; creation-only publication required');
  const tree = await api('/git/trees/' + request.publicTreeSha1 + '?recursive=1');
  if (tree.sha !== request.publicTreeSha1 || tree.truncated !== false || !Array.isArray(tree.tree)) fail('incomplete or changed public tree');
  const blobs = [];
  const seen = new Set();
  for (const entry of tree.tree) {
    safePath(entry.path);
    if (seen.has(entry.path) || !hex(entry.sha, 40)) fail('duplicate or malformed native tree entry');
    seen.add(entry.path);
    if (entry.type === 'tree' && entry.mode === '040000') continue;
    if (entry.type !== 'blob' || entry.mode !== '100644' || !Number.isSafeInteger(entry.size) || entry.size < 0 || entry.size > 1024 * 1024) {
      fail('nonregular or excessive native source tree member');
    }
    blobs.push(entry);
  }
  if (blobs.length < 2 || blobs.length > 1000 || blobs.reduce((sum, entry) => sum + entry.size, 0) > 16 * 1024 * 1024) fail('source tree bounds exceeded');
  const files = new Map();
  for (let offset = 0; offset < blobs.length; offset += 8) {
    const rows = await Promise.all(blobs.slice(offset, offset + 8).map(async entry => {
      const blob = await api('/git/blobs/' + entry.sha);
      if (blob.encoding !== 'base64' || typeof blob.content !== 'string' || blob.sha !== entry.sha || blob.size !== entry.size) fail('native source blob identity mismatch');
      const bytes = Buffer.from(blob.content, 'base64');
      if (bytes.length !== entry.size || blobHash(bytes) !== entry.sha) fail('native source blob bytes mismatch');
      return [entry.path, bytes];
    }));
    for (const row of rows) files.set(...row);
  }
  verifyFiles(request, files);
  return files;
}

export async function publishTransport(request, files, api) {
  verifyFiles(request, files);
  if (await api('/git/ref/heads/' + request.candidateRef, 'GET', undefined, true) !== null) fail('candidate appeared before publication');
  const commit = await api('/git/commits', 'POST', {
    message: `Sanitized candidate ${request.publicManifestSha256}`,
    tree: request.publicTreeSha1, parents: [],
  });
  const verifyCommit = value => {
    if (!hex(value.sha, 40) || value.tree?.sha !== request.publicTreeSha1 || !Array.isArray(value.parents) || value.parents.length !== 0) {
      fail('candidate commit is not the exact parentless public tree');
    }
  };
  verifyCommit(commit);
  const nativeCommit = await api('/git/commits/' + commit.sha);
  if (nativeCommit.sha !== commit.sha) fail('candidate commit readback changed');
  verifyCommit(nativeCommit);
  // POST creates a new ref and rejects existing refs. Never PATCH, force, or
  // inherit a private/public source ancestor to work around a conflict.
  const created = await api('/git/refs', 'POST', { ref: 'refs/heads/' + request.candidateRef, sha: commit.sha });
  const observed = await api('/git/ref/heads/' + request.candidateRef);
  for (const value of [created, observed]) {
    if (value.ref !== 'refs/heads/' + request.candidateRef || value.object?.sha !== commit.sha || value.object?.type !== 'commit') fail('candidate ref publication readback mismatch');
  }
  const finalCommit = await api('/git/commits/' + observed.object.sha);
  if (finalCommit.sha !== commit.sha) fail('final candidate changed');
  verifyCommit(finalCommit);
  return { schemaVersion: 1, status: 'PUBLISHED_PARENTLESS_SANITIZED_SOURCE_ONLY', ...request,
    publicCandidateSha: commit.sha, qualificationClass: 'private-required', deploymentAuthorized: false };
}

async function main() {
  const mode = process.argv[2];
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  if (!['verify', 'publish'].includes(mode) || process.env.GITHUB_REPOSITORY !== repository ||
      process.env.GITHUB_EVENT_NAME !== 'pull_request' || process.env.GITHUB_ACTOR !== 'mark-e-deyoung' ||
      process.env.GITHUB_TRIGGERING_ACTOR !== 'mark-e-deyoung' ||
      process.env.GITHUB_HEAD_REF !== 'release/v041-exact-candidate-control' || process.env.GITHUB_BASE_REF !== 'release-control' ||
      process.env.TRANSPORT_PR_NUMBER !== '60' || !hex(process.env.TRANSPORT_CONTROL_SHA, 40) || !process.env.GITHUB_TOKEN ||
      execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim() !== process.env.TRANSPORT_CONTROL_SHA) {
    fail('unexpected fixed public PR/control/actor context');
  }
  const api = async (route, method = 'GET', body, missing = false) => {
    if (method !== 'GET' && mode !== 'publish') fail('read-only transport attempted a write');
    const response = await fetch(`https://api.github.com/repos/${repository}` + route, {
      method, headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
        'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), redirect: 'error', signal: AbortSignal.timeout(60000),
    });
    if (missing && response.status === 404) return null;
    if (!response.ok) fail(`GitHub ${method} failed (${response.status}); reconcile candidate ref before retry`);
    return response.json();
  };
  const request = parseApprovedRequest(fs.readFileSync(path.join(root, '.github/source-transport/request.json')));
  const files = await prepareTransport(request, api);
  const stage = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'osd-source-transport-'));
  for (const [name, bytes] of files) {
    const destination = path.join(stage, name);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, bytes, { flag: 'wx', mode: 0o644 });
  }
  // Existing independent boundary verifier only reads data. Its subprocess has
  // no publication token, npm lifecycle, candidate execution, or private input.
  execFileSync(process.execPath, [path.join(root, '.github/public-tests/verify-public-candidate.mjs'), stage], {
    env: { PATH: process.env.PATH, LANG: 'C.UTF-8' }, stdio: 'inherit',
  });
  const receipt = mode === 'publish' ? await publishTransport(request, files, api) :
    { schemaVersion: 1, status: 'VERIFIED_APPROVED_PUBLIC_TREE_NO_WRITE', ...request, files: files.size };
  receipt.publicationControlSha = process.env.TRANSPORT_CONTROL_SHA;
  receipt.workflowRunId = Number(process.env.GITHUB_RUN_ID);
  receipt.workflowRunAttempt = Number(process.env.GITHUB_RUN_ATTEMPT);
  fs.writeFileSync(path.join(root, 'PUBLIC-SOURCE-TRANSPORT-RECEIPT.json'), JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify(receipt));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
