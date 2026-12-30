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
   if(flags&2){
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
  if(flags&8&&e.type==='Projectile'){
   ctx.rotate(Math.atan2(e.velocity.y,e.velocity.x))
   const g=ctx.createLinearGradient(0,0,-15,0)
   g.addColorStop(0,e.ownerId===id?'#00ffcc':'#00ff00');g.addColorStop(1,'#0000')
   ctx.fillStyle=g;ctx.fillRect(-15,-1,15,2)
  }
  ctx.restore()
  original(e,id,s)
 }
 // Decorate the renderer's existing hull path, preserving its geometry.
 const stroke=ctx.stroke.bind(ctx)
 let hull=false
 ctx.stroke=(...args)=>{
  if(hull&&flags&1){ctx.save();ctx.fillStyle=ctx.strokeStyle;ctx.globalAlpha*=.42;ctx.fill();ctx.restore();ctx.lineWidth=2.6}
  stroke(...args);hull=false
 }
 const close=ctx.closePath.bind(ctx)
 ctx.closePath=()=>{close();hull=['#00ffcc','#00ff00','#9933ff'].includes(ctx.strokeStyle)}
 function draw(mask,t=42){
  flags=mask;state.tick=t
  const before=JSON.stringify(state)
  r.render(state,'a')
  if(before!==JSON.stringify(state))throw Error('state mutation')
  if(flags&16){
   ctx.save();ctx.globalCompositeOperation='lighten'
   for(let i=0;i<82;i++){
    ctx.fillStyle=i%2?'#253348':'#42516a'
    ctx.fillRect((i*73+Math.floor(t/(i%2?7:3)))%240,(i*i*11+i*17)%144,1,1)
   }
   ctx.restore()
  }
  if(flags&32){
   ctx.save();ctx.fillStyle='#ffba55'
   for(let i=0;i<9;i++){
    const d=3+(i*7+t)%12
    ctx.fillRect(136+Math.cos(i*2.4)*d,108+Math.sin(i*2.4)*d,1.4,1.4)
   }
   ctx.restore()
  }
  return c.toDataURL()
 }
 const baseline=draw(0), seen=new Set()
 for(let n=0;n<64;n++){
  const a=draw(n);if(a!==draw(n))throw Error('unstable '+n)
  seen.add(a)
 }
 if(seen.size!==64||draw(0)!==baseline)throw Error('missing effect or reset')
 const frames=[baseline,draw(1),draw(63)]
 if(draw(0,40)!==draw(0,44)||draw(16,40)===draw(16,44))throw Error('background motion')
 const e=state.entities[3];e.invulnerabilityTimer=10;e.isShieldActive=true
 Object.defineProperty(performance,'now',{value:()=>0,configurable:true})
 const protection=[draw(0),draw(63)]
 state.playerBoosters.a=[{type:'PhaseShift'}]
 const phase=draw(0)
 document.body.textContent=JSON.stringify({unique:seen.size,frames,protection,phase})
}
const folder=mkdtempSync(tmpdir()+'/vectors-')
writeFileSync(folder+'/scene.html','<body><script>('+run.toString().replace('// RENDERER',()=>src)+')()</script>')
const dom=execFileSync(process.env.CHROME||'chromium',['--headless',...(process.getuid()===0?['--no-sandbox']:[]),'--user-data-dir='+folder+'/profile','--dump-dom','file://'+folder+'/scene.html'],{encoding:'utf8',stdio:['ignore','pipe','ignore']})
const result=JSON.parse(dom.split('<body>')[1].split('</body>')[0])
console.log('64 repeatable frames, reset and state checks passed',result.unique)
for(const [i,img] of [...result.frames,...result.protection,result.phase].entries())writeFileSync('frame'+i+'.png',Buffer.from(img.split(',')[1],'base64'))
