import {stripTypeScriptTypes} from 'node:module'
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
const file=process.argv[2]||'src/game/render/canvas.ts'
const src=stripTypeScriptTypes(readFileSync(file,'utf8').replace(/^import[^;]*;/,'')).replace('export class','class')
function run(){
 const names=new Proxy({},{get:(_,k)=>k})
 const EntityType=names,BoosterType=names,ShipClass=names
 // RENDERER
 const c=document.createElement('canvas');c.width=240;c.height=144
 const ctx=c.getContext('2d',{willReadFrequently:true})
 const r=new CanvasRenderer(c)
 const at=(type,x,y,radius,extra={})=>({type,position:{x,y},radius,rotation:0,...extra})
 function ship(x,y,id,rotation,shipClass,color){
  const weapon={projectileColor:color}
  return at('Ship',x,y,10,{ownerId:id,rotation,shipClass,energy:80,maxEnergy:100,isThrusting:true,stats:{primaryColor:color,secondaryColor:color,primaryWeapon:weapon,secondaryWeapon:weapon}})
 }
 const state={tick:42,worldWidth:240,worldHeight:144,entities:[
 at('Asteroid',26,28,12),at('Asteroid',120,116,17),at('Asteroid',216,18,8),
 ship(57,90,'a',-.4,'Standard','#00ffcc'),ship(184,47,'b',Math.PI-.4,'Interceptor','#00ff00'),
 at('Projectile',99,72,2,{ownerId:'a',velocity:{x:6,y:-2.5}}),at('Projectile',146,63,2,{ownerId:'b',velocity:{x:-6,y:2.5}})],
 particles:[{position:{x:136,y:108},color:'#fb4',life:.8,size:2}],playerBoosters:{}}
 const original=r.drawEntity.bind(r)
 let flags=0
 r.drawEntity=(e,id,s)=>{
  const {x,y}=e.position
  ctx.save();ctx.translate(x,y)
  if(e.type==='Ship'){
   ctx.rotate(e.rotation)
   const color=e.ownerId===id?e.stats.primaryColor:e.stats.secondaryColor
   if(flags&2&&!s.playerBoosters[e.ownerId]?.some(b=>b.type==='PhaseShift')){
    const g=ctx.createRadialGradient(0,0,2,0,0,22)
    g.addColorStop(0,color+'66');g.addColorStop(1,color+'00')
    ctx.fillStyle=g;ctx.fillRect(-22,-22,44,44)
   }
   if(flags&4&&e.isThrusting&&!s.isPaused&&!s.isGameOver){
    const g=ctx.createLinearGradient(-7,0,-31,0)
    g.addColorStop(0,'#ffb63d');g.addColorStop(1,'#ff440000')
    ctx.fillStyle=g;ctx.beginPath();ctx.moveTo(-7,-3);ctx.lineTo(-27-s.tick%5,0);ctx.lineTo(-7,3);ctx.fill()
   }
  }
  if(flags&8&&e.type==='Projectile'&&e.velocity&&Math.hypot(e.velocity.x,e.velocity.y)>0){
   const owner=s.entities.find(o=>o.type==='Ship'&&o.ownerId===e.ownerId)
   const tint=owner?(owner.ownerId===id?owner.stats.primaryWeapon:owner.stats.secondaryWeapon).projectileColor:e.color||'#ff00ff'
   ctx.rotate(Math.atan2(e.velocity.y,e.velocity.x))
   const g=ctx.createLinearGradient(0,0,-15,0)
   g.addColorStop(0,tint);g.addColorStop(1,'#0000')
   ctx.fillStyle=g;ctx.fillRect(-15,-1,15,2)
  }
  ctx.restore()
  original(e,id,s)
  if(flags&192){
   ctx.save();ctx.translate(x,y)
   if((flags&64)&&e.type==='Ship'&&!e.invulnerabilityTimer&&!e.isShieldActive&&!s.playerBoosters[e.ownerId]?.length){
    ctx.rotate(e.rotation)
    ctx.strokeStyle=e.ownerId===id?e.stats.primaryColor:e.stats.secondaryColor
    ctx.lineWidth=3
    ctx.beginPath();ctx.moveTo(16,-7);ctx.lineTo(22,0);ctx.lineTo(16,7);ctx.stroke()
   }
   if((flags&128)&&e.type==='Projectile'){
    ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(0,0,e.radius*.72,0,Math.PI*2);ctx.fill()
   }
   ctx.restore()
  }
 }
 let layers
 function stars(t){
  if(!layers){
   layers=[0,1].map(k=>{
    const a=document.createElement('canvas');a.width=c.width;a.height=c.height
    const g=a.getContext('2d');g.fillStyle=k?'#253348':'#42516a'
    for(let i=k;i<Math.round(c.width*c.height/422);i+=2)g.fillRect(i*73%c.width,(i*i*11+i*17)%c.height,1,1)
    return a
   })
  }
  layers.forEach((a,k)=>{const shift=Math.floor(t/(k?7:3))%c.width;ctx.drawImage(a,shift,0);ctx.drawImage(a,shift-c.width,0)})
 }
 function draw(mask,t=42,measure=false){
  flags=state.isPaused||state.isGameOver?mask&1:mask;state.tick=t
  const before=!measure&&JSON.stringify(state)
  r.render(state,'a')
  if(!measure&&before!==JSON.stringify(state))throw Error('state mutation')
  if((flags&16)&&!(flags&256)){
   ctx.save();ctx.globalCompositeOperation='lighten'
   for(let i=0;i<Math.round(c.width*c.height/422);i++){
    ctx.fillStyle=i%2?'#253348':'#42516a'
    ctx.fillRect((i*73+Math.floor(t/(i%2?7:3)))%c.width,(i*i*11+i*17)%c.height,1,1)
   }
   ctx.restore()
  }
  if(flags&32){
   ctx.save();ctx.fillStyle='#ffba55'
   for(let i=0;i<9;i++){
    const d=3+(i*7+t)%12
    ctx.fillRect(state.particles[0].position.x+Math.cos(i*2.4)*d,state.particles[0].position.y+Math.sin(i*2.4)*d,1.4,1.4)
   }
   ctx.restore()
  }
  if(!measure)return c.toDataURL()
 }
 if(location.hash==='#arena'){
  c.width=state.worldWidth=1200;c.height=state.worldHeight=900
  for(const e of state.entities){ e.position.x*=5;e.position.y*=6 }
  state.entities.push(ship(920,660,'c',-2.6,'Dreadnought','#9933ff'))
  for(let i=0;i<30;i++) state.entities.push(at('Asteroid',40+i*397%1130,40+i*113%790,11+i%16))
  for(let i=0;i<24;i++) state.entities.push(at('Projectile',90+i*163%1030,70+i*73%770,2,{ownerId:i%2?'a':'b',velocity:{x:i%2?6:-6,y:2}}))
  const frames=[]
  for(const mask of [0,1,9,63,201,73,137,319]){
   draw(mask)
   const dest=document.createElement('canvas');dest.width=360;dest.height=270
   const d=dest.getContext('2d');d.imageSmoothingQuality='high';d.drawImage(c,0,0,360,270)
   frames.push(dest.toDataURL())
  }
  if(new Set(frames.slice(0,7)).size!==7)throw Error('downsampling')
  let reductions=0
  for(const w of [320,360,390,568]){
   const d=document.createElement('canvas');d.width=w;d.height=Math.round(.75*w)
   const g=d.getContext('2d')
   const cells=new Set()
   for(const mask of [9,73,137,201]){
    draw(mask);g.drawImage(c,0,0,d.width,d.height)
    const pixels=g.getImageData(0,0,d.width,d.height)
    const v=pixels.data
    for(let i=0;i<v.length;i+=4)v[i]=v[i+1]=v[i+2]=Math.round(.2126*v[i]+.7152*v[i+1]+.0722*v[i+2])
    g.putImageData(pixels,0,0);cells.add(d.toDataURL());reductions++
   }
   if(cells.size!==4)throw Error('gray cells '+w)
  }
  if(draw(319,40)===draw(47,40)||draw(272,40)===draw(272,44))throw Error('cache inactive')
  const stats={},masks=[0,1,9,63,16,47,319]
  for(const m of masks)stats[m]=[]
  for(let round=0;round<12;round++){
   for(const mask of masks.reverse()){
    for(let i=0;i<20;i++){
     const start=performance.now()
     draw(mask,round*20+i,true)
     if(round>=2)stats[mask].push(performance.now()-start)
    }
   }
  }
  for(const m of masks){
   const times=stats[m].sort((a,b)=>a-b)
   stats[m]={n:times.length,p50:times[99],p95:times[189],over16:times.filter(t=>t>16.67).length}
  }
  document.body.textContent=JSON.stringify({frames,stats,reductions})
  return
 }
 const baseline=draw(0), seen=new Set()
 for(let n=0;n<64;n++){
  const a=draw(n);if(a!==draw(n))throw Error('unstable '+n)
  seen.add(a)
 }
 if(seen.size!==64||draw(0)!==baseline)throw Error('missing effect or reset')
 const frames=[baseline,draw(1),draw(63)]
 if(draw(0,40)!==draw(0,44)||draw(16,40)===draw(16,44))throw Error('background motion')
 Object.defineProperty(performance,'now',{value:()=>0,configurable:true})
 const probe=state.entities[5]
 const velocity=probe.velocity
 probe.velocity={x:0,y:0}
 const second=state.entities.pop()
 if(draw(8)!==draw(0))throw Error('zero-speed trail')
 probe.velocity=velocity
 probe.position.x=2
 draw(8)
 if(ctx.getImageData(239,72,1,1).data[1]>40)throw Error('wrap join')
 const removed=state.entities.pop()
 if(draw(8)!==draw(0))throw Error('stale shot')
 state.entities.push(removed,second)
 probe.position.x=99
 const saved=structuredClone(state)
 function crop(mask){draw(mask);return ctx.getImageData(32,65,50,50).data.join(',')}
 const e=state.entities[3],other=state.entities[4]
 let checks=0
 for(const kind of ['Standard','Dreadnought','Interceptor']){
  e.shipClass=other.shipClass=kind
  for(let mode=0;mode<16;mode++){
   e.invulnerabilityTimer=mode&1;e.isShieldActive=!!(mode&2)
   state.playerBoosters.a=mode&4?[{type:'PhaseShift'}]:[]
   state.isPaused=!!(mode&8)
   const a=draw(63,40)
   if(state.isPaused&&a!==draw(63,44))throw Error('paused drift')
   if(mode&4&&crop(1)!==crop(0))throw Error('phase fill')
   checks++
  }
 }
 Object.assign(state,saved)
 state.entities[3].invulnerabilityTimer=10;state.entities[3].isShieldActive=true

 const protection=[draw(0),draw(63)]
 state.playerBoosters.a=[{type:'PhaseShift'}]
 const phase=draw(0)
 document.body.textContent=JSON.stringify({unique:seen.size,checks,frames,protection,phase})
}
const folder=mkdtempSync(tmpdir()+'/vectors-')
writeFileSync(folder+'/scene.html','<body><script>('+run.toString().replace('// RENDERER',()=>src.replace("// Render Particles","if((flags&272)===272)stars(state.tick);").replace(/(this\.ctx\.closePath\(\);\s*)(this\.ctx\.stroke\(\);\s*\/\/ Draw Energy Bar)/,'$1if((flags&1)&&!isGhost){this.ctx.save();this.ctx.fillStyle=color;this.ctx.globalAlpha*=.42;this.ctx.fill();this.ctx.restore();this.ctx.lineWidth=2.6;} $2'))+')()</script>')
function capture(hash){const dom=execFileSync(process.env.CHROME||'chromium',['--headless',...(process.getuid()===0?['--no-sandbox']:[]),'--user-data-dir='+folder+'/profile','--dump-dom','file://'+folder+'/scene.html'+hash],{encoding:'utf8',stdio:['ignore','pipe','inherit']})
return JSON.parse(dom.split('<body>')[1].split('</body>')[0])
}
const result=capture('')
const arena=capture('#arena')
for(const [i,img] of arena.frames.entries())writeFileSync('frame-arena'+i+'.png',Buffer.from(img.split(',')[1],'base64'))
console.log('PASS states',result.checks,'gray',arena.reductions)
console.log('draw CPU ms',JSON.stringify(arena.stats))
console.log('PASS arena 1200x900 to 360x270')
console.log('64 repeatable frames, reset and state checks passed',result.unique)
for(const [i,img] of [...result.frames,...result.protection,result.phase].entries())writeFileSync('frame'+i+'.png',Buffer.from(img.split(',')[1],'base64'))
