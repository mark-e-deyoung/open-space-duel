// Synthetic Vite preview routing only. No product build or deployment.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build, preview, version } from 'vite';
import { chromium } from '@playwright/test';

const evidence=resolve('probe-evidence');
await mkdir(evidence,{recursive:true});
const root=await mkdtemp(join(tmpdir(),'preview-routing-'));
const base='/open-space-duel/';
let server, browser;
const receipt={scope:'synthetic only',vite:version,base,http:[],browser:[]};
try{
  await writeFile(join(root,'index.html'),'<!doctype html><title>Preview probe</title><button id="ready">Ready: 0</button><script type="module" src="/main.js"></script>');
  await writeFile(join(root,'main.js'),'let n=0;const b=document.querySelector("#ready");b.onclick=()=>b.textContent="Ready: "+(++n);');
  const config={root,configFile:false,base,logLevel:'warn',build:{outDir:'dist'}};
  await build(config);
  server=await preview({...config,preview:{host:'127.0.0.1',port:3000,strictPort:true}});
  const origin='http://127.0.0.1:3000';
  for(const path of ['/','/index.html','/open-space-duel','/open-space-duel/','/open-space-duel/index.html']){
    const res=await fetch(origin+path,{redirect:'manual',headers:{accept:'text/html'}});
    receipt.http.push({path,status:res.status,location:res.headers.get('location'),bodyHasFixture:(await res.text()).includes('Preview probe')});
  }
  browser=await chromium.launch();
  receipt.engine=browser.version();
  for(const [name,path] of [['root','/'],['project',base]]){
    const context=await browser.newContext({baseURL:origin+path});
    try{
      const page=await context.newPage(), requests=[], errors=[];
      page.on('response',r=>requests.push({path:new URL(r.url()).pathname,status:r.status()}));
      page.on('requestfailed',r=>errors.push(r.failure()?.errorText??'failed'));
      let status=null, playable=false, error=null;
      try{
        const res=await page.goto('./index.html?probe=1',{waitUntil:'load',timeout:10000});
        status=res?.status()??null;
        const btn=page.locator('#ready');
        if(await btn.count()){
          await btn.click({timeout:3000});
          playable=(await btn.textContent())==='Ready: 1';
        }
      }catch(e){error=String(e);}
      receipt.browser.push({name,configuredBase:origin+path,requested:new URL('./index.html?probe=1',origin+path).href,final:page.url(),status,playable,requests,errors,error});
      await page.screenshot({path:join(evidence,name+'.png')});
    }finally{await context.close();}
  }
  assert.equal(receipt.browser.find(r=>r.name==='project')?.playable,true,'project-path control must load actual emitted JS');
  assert.equal(receipt.browser.find(r=>r.name==='project')?.status,200);
  assert.ok(receipt.browser.find(r=>r.name==='project')?.requests.some(r=>r.status===200&&r.path.startsWith(base+'assets/')&&r.path.endsWith('.js')));
}finally{
  await writeFile(join(evidence,'receipt.json'),JSON.stringify(receipt,null,2));
  console.log('PUBLIC_VITE_PREVIEW '+JSON.stringify(receipt));
  await browser?.close();
  if(server)await new Promise((ok,fail)=>server.httpServer.close(err=>err?fail(err):ok()));
  await rm(root,{recursive:true,force:true});
}
