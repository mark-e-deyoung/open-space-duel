// Public synthetic tooling experiment. No product source or release operation.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { join, resolve, extname } from 'node:path';
import { tmpdir } from 'node:os';
import { build, version } from 'vite';
import { chromium } from '@playwright/test';

const evidence = resolve('probe-evidence');
await mkdir(evidence, { recursive: true });
const root = await mkdtemp(join(tmpdir(), 'public-delivery-'));
const files = async (dir, prefix = '') => {
  const rows = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = prefix + entry.name;
    if (entry.isDirectory()) rows.push(...await files(join(dir, entry.name), path + '/'));
    else if (entry.isFile()) {
      const bytes = await readFile(join(dir, entry.name));
      rows.push({ path, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
    }
  }
  return rows.sort((a,b)=>a.path.localeCompare(b.path));
};
const closure = (manifest, start) => {
  const keys = new Set(), paths = new Set(), pending = [start];
  while (pending.length) {
    const key = pending.pop();
    if (keys.has(key)) continue;
    keys.add(key);
    const m = manifest[key];
    assert.ok(m, 'missing emitted reference '+key);
    for (const path of [m.file, ...(m.css??[]), ...(m.assets??[])]) paths.add(path);
    pending.push(...(m.imports??[]));
  }
  return [...paths].sort();
};
async function fixture(kind) {
  const dir = join(root,kind);
  await mkdir(dir);
  await writeFile(join(dir,'index.html'),'<!doctype html><title>Public delivery probe</title><button id="core">Core: 0</button><button id="optional">Open detail</button><output id="result"></output><script type="module" src="/main.js"></script>');
  await writeFile(join(dir,'shared.js'),'export const format = (n) => String(n);');
  await writeFile(join(dir,'detail.css'),'#result { color: rgb(0,128,0); }');
  // Deterministic nontrivial payload, deliberately not an OSD feature.
  const table = Array.from({length:4096},(_,i)=>((i*2654435761)>>>0).toString(16));
  await writeFile(join(dir,'detail.js'),"import './detail.css'; import {format} from './shared.js'; const table="+JSON.stringify(table)+"; export const detail=()=>format(table.length)+':'+table[1024];");
  const source = kind==='eager' ? "import {detail} from './detail.js'; const getDetail=async()=>detail();" : "const getDetail=async()=>{const {detail}=await import('./detail.js');return detail();};";
  await writeFile(join(dir,'main.js'),"import {format} from './shared.js'; "+source+" let count=0; document.querySelector('#core').onclick=()=>document.querySelector('#core').textContent='Core: '+format(++count); document.querySelector('#optional').onclick=async()=>{try{document.querySelector('#result').textContent=await getDetail();}catch{document.querySelector('#result').textContent='Detail unavailable';}};");
  await build({root:dir,configFile:false,base:'./',logLevel:'warn',build:{manifest:true,outDir:'dist',assetsInlineLimit:0}});
  const dist=join(dir,'dist');
  const manifest=JSON.parse(await readFile(join(dist,'.vite','manifest.json'),'utf8'));
  const inventory=await files(dist);
  const initial=closure(manifest,'index.html');
  const initialBytes=inventory.filter(f=>initial.includes(f.path)).reduce((n,f)=>n+f.bytes,0);
  const detail=Object.entries(manifest).find(([key])=>key==='detail.js');
  const dynamicFile=detail?.[1].file??null;
  if(kind==='deferred'){assert.ok(dynamicFile);assert.ok(!initial.includes(dynamicFile));}
  await writeFile(join(evidence,kind+'-manifest.json'),JSON.stringify(manifest,null,2));
  await writeFile(join(evidence,kind+'-inventory.json'),JSON.stringify(inventory,null,2));
  return {kind,dist,manifest,initial,initialBytes,dynamicFile};
}
async function serve(fixture, failOptional=false) {
  const requests=[];
  const server=createServer(async(req,res)=>{
    const path=new URL(req.url,'http://127.0.0.1').pathname.slice(1)||'index.html';
    requests.push(path);
    if(!/^[A-Za-z0-9._/-]+$/.test(path)||path.split('/').includes('..')||(failOptional&&path===fixture.dynamicFile)){
      res.writeHead(404);res.end();return;
    }
    try {
      const content=await readFile(join(fixture.dist,path));
      const types={'.html':'text/html','.js':'application/javascript','.css':'text/css'};
      res.writeHead(200,{'Content-Type':types[extname(path)]??'application/octet-stream','Cache-Control':'no-store'});
      res.end(content);
    } catch {res.writeHead(404);res.end();}
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  return {requests,url:'http://127.0.0.1:'+server.address().port+'/',close:()=>new Promise(r=>server.close(r))};
}
let browser;
try {
  const eager=await fixture('eager'),deferred=await fixture('deferred');
  assert.ok(deferred.initialBytes<eager.initialBytes);
  browser=await chromium.launch();
  const observations=[];
  for(const [app,fail] of [[eager,false],[deferred,false],[deferred,true]]){
    const venue=await serve(app,fail);
    const context=await browser.newContext();
    try {
      const page=await context.newPage();
      await page.goto(venue.url,{waitUntil:'load'});
      await page.locator('#core').click();
      assert.equal(await page.locator('#core').textContent(),'Core: 1');
      const before=[...venue.requests];
      if(app.dynamicFile)assert.ok(!before.includes(app.dynamicFile));
      await page.locator('#optional').click();
      await page.waitForFunction(()=>document.querySelector('#result').textContent.length>0);
      const output=await page.locator('#result').textContent();
      assert.equal(output,fail?'Detail unavailable':'4096:'+((1024*2654435761)>>>0).toString(16));
      if(app.dynamicFile)assert.ok(venue.requests.includes(app.dynamicFile));
      await page.locator('#core').click();
      assert.equal(await page.locator('#core').textContent(),'Core: 2');
      await page.screenshot({path:join(evidence,app.kind+(fail?'-failed':'')+'.png')});
      observations.push({kind:app.kind,failedOptional:fail,before,after:[...venue.requests],output,coreUsable:true});
    } finally {await context.close();await venue.close();}
  }
  const receipt={vite:version,browser:browser.version(),scope:'synthetic only',eagerInitialBytes:eager.initialBytes,deferredInitialBytes:deferred.initialBytes,observations};
  await writeFile(join(evidence,'receipt.json'),JSON.stringify(receipt,null,2));
  console.log('PUBLIC_VITE_DELIVERY '+JSON.stringify(receipt));
  console.log('PUBLIC_VITE_MANIFEST '+JSON.stringify(deferred.manifest));
} finally {await browser?.close();await rm(root,{recursive:true,force:true});}
