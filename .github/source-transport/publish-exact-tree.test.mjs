import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { hash, blobHash, stageHash, parseApprovedRequest, validateRequest, prepareTransport, publishTransport, repository } from './publish-exact-tree.mjs';

function fixture() {
  const files = new Map([
    ['package.json', Buffer.from('{"license":"ISC","scripts":{}}\n')],
    ['src/main.ts', Buffer.from('throw new Error("candidate source must never execute during transport");\n')],
  ]);
  const manifest = { schemaVersion: 2, publicRepository: repository, qualificationClass: 'private-required',
    projectionPolicySha256: 'b'.repeat(64), promotionPolicySha256: 'c'.repeat(64), publicVersion: '0.4.0',
    files: [...files].map(([path, bytes]) => ({ path, bytes: bytes.length, gitBlobSha1: blobHash(bytes) })) };
  files.set('PUBLIC-PROJECTION-MANIFEST.json', Buffer.from(JSON.stringify(manifest) + '\n'));
  const request = { schemaVersion: 1, publicRepository: repository, candidateRef: 'candidate/synthetic-source-1',
    publicTreeSha1: 'd'.repeat(40), publicManifestSha256: hash(files.get('PUBLIC-PROJECTION-MANIFEST.json')),
    publicStageSha256: stageHash(files), projectionPolicySha256: manifest.projectionPolicySha256,
    promotionPolicySha256: manifest.promotionPolicySha256, qualificationClass: 'private-required' };
  const tree = { sha: request.publicTreeSha1, truncated: false,
    tree: [...files].map(([path, bytes]) => ({ path, type: 'blob', mode: '100644', sha: blobHash(bytes), size: bytes.length })) };
  const requests = [];
  let ref = null;
  let parents = [];
  const api = async (route, method = 'GET', body) => {
    requests.push({ route, method, body });
    if (route === '/git/ref/heads/' + request.candidateRef) return ref;
    if (route.startsWith('/git/trees/')) return tree;
    if (route.startsWith('/git/blobs/')) {
      const bytes = [...files.values()].find(bytes => blobHash(bytes) === route.split('/').at(-1));
      if (!bytes) throw new Error('missing fixture blob');
      return { sha: blobHash(bytes), size: bytes.length, encoding: 'base64', content: bytes.toString('base64') };
    }
    if (route === '/git/commits' && method === 'POST') {
      assert.deepEqual(body.parents, []); assert.equal(body.tree, request.publicTreeSha1);
      return { sha: 'e'.repeat(40), tree: { sha: request.publicTreeSha1 }, parents };
    }
    if (route === '/git/commits/' + 'e'.repeat(40)) return { sha: 'e'.repeat(40), tree: { sha: request.publicTreeSha1 }, parents };
    if (route === '/git/refs' && method === 'POST') {
      assert.deepEqual(Object.keys(body).sort(), ['ref', 'sha']);
      if (ref) throw new Error('creation conflict');
      ref = { ref: body.ref, object: { type: 'commit', sha: body.sha } }; return ref;
    }
    throw new Error('unexpected provider operation ' + method + ' ' + route);
  };
  return { request, tree, files, requests, api, setRef: value => { ref = value; }, setParents: value => { parents = value; } };
}

test('runtime pins exact approved one-shot request bytes, not merely its schema', () => {
  const bytes = fs.readFileSync(new URL('./request.json', import.meta.url));
  const value = parseApprovedRequest(bytes);
  assert.equal(value.publicTreeSha1, '809d2711bf7dfe4cec7ffdf00839ddda20096fbd');
  for (const key of ['candidateRef', 'publicTreeSha1', 'publicManifestSha256', 'publicStageSha256']) {
    const changed = { ...value, [key]: key === 'candidateRef' ? 'candidate/other' : 'f'.repeat(key === 'publicTreeSha1' ? 40 : 64) };
    assert.throws(() => parseApprovedRequest(Buffer.from(JSON.stringify(changed) + '\n')), /one-shot request/);
  }
});

test('read-only verification does not execute source or mutate provider state', async () => {
  const f = fixture(); const files = await prepareTransport(f.request, f.api);
  assert.equal(stageHash(files), f.request.publicStageSha256);
  assert.ok(f.requests.every(item => item.method === 'GET'));
});

test('publisher uses parents=[] and a creation-only candidate ref with full readback', async () => {
  const f = fixture(); const files = await prepareTransport(f.request, f.api);
  const result = await publishTransport(f.request, files, f.api);
  assert.equal(result.publicCandidateSha, 'e'.repeat(40)); assert.equal(result.deploymentAuthorized, false);
  assert.deepEqual(f.requests.filter(item => item.method !== 'GET').map(item => [item.method, item.route]),
    [['POST', '/git/commits'], ['POST', '/git/refs']]);
});

for (const [label, mutate] of [
  ['truncated tree', f => { f.tree.truncated = true; }],
  ['symlink mode', f => { f.tree.tree[0].mode = '120000'; }],
  ['duplicate native tree path', f => { f.tree.tree.push(f.tree.tree[0]); }],
  ['changed approved stage', f => { f.request.publicStageSha256 = 'f'.repeat(64); }],
  ['changed manifest', f => { f.request.publicManifestSha256 = 'f'.repeat(64); }],
  ['escaped path', f => { f.tree.tree[0].path = '../private'; }],
]) test(`rejects ${label} before any source publication`, async () => {
  const f = fixture(); mutate(f);
  await assert.rejects(prepareTransport(f.request, f.api));
  assert.ok(f.requests.every(item => item.method === 'GET'));
});

test('rejects a pre-existing or racing candidate without force or overwrite', async () => {
  const f = fixture(); const files = await prepareTransport(f.request, f.api);
  f.setRef({ ref: 'refs/heads/' + f.request.candidateRef, object: { sha: 'f'.repeat(40), type: 'commit' } });
  await assert.rejects(publishTransport(f.request, files, f.api), /appeared/);
  assert.ok(f.requests.every(item => item.method === 'GET'));
});

test('refuses a provider-returned parented commit before creating its ref', async () => {
  const f = fixture(); const files = await prepareTransport(f.request, f.api); f.setParents([{ sha: 'f'.repeat(40) }]);
  await assert.rejects(publishTransport(f.request, files, f.api), /parentless/);
  assert.ok(!f.requests.some(item => item.method === 'POST' && item.route === '/git/refs'));
});

test('rejects foreign repositories, ambiguous fields, downgrade and ref escapes', () => {
  for (const change of [{ publicRepository: 'other/repo' }, { extra: 'value' }, { qualificationClass: 'ordinary' },
    { candidateRef: 'gh-pages' }, { candidateRef: 'candidate/../release-control' }]) {
    assert.throws(() => validateRequest({ ...fixture().request, ...change }));
  }
});
