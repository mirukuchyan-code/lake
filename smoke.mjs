import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {setTimeout as delay} from 'node:timers/promises'
const secret = randomUUID()
const kind='lake'
 const port = kind==='harbor'?18632:18633
 const base='http://127.0.0.1:'+port
 const child=spawn(process.execPath,['main.mjs'],{cwd:process.cwd(),stdio:'inherit',env:{...process.env,AC_FORUM_API_KEY:'tfk_offline_test',PORT:String(port),DATA_DIR:mkdtempSync(join(tmpdir(),'mcp-')),MCP_SECRET:secret}})
 try {
 for(let i=0;i<60;i++){
   if(child.exitCode!==null) throw Error('startup')
   if(await fetch(base+'/health').then(r=>r.ok).catch(()=>false))break
   await delay(100)
 }
 assert.equal((await fetch(base+'/mcp')).status,401)
 async function rpc(method,params){
  const r=await fetch(base+'/mcp',{method:'POST',headers:{authorization:'Bearer '+secret,'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})})
  const v=await r.json()
  if(v.error)throw Error(JSON.stringify(v.error))
  return v.result
 }
 console.log((await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'test',version:'1'}})).serverInfo)
 console.log((await rpc('tools/list',{})).tools.length)
 async function call(name,args={}){
  const v=await rpc('tools/call',{name,arguments:args})
  const s=v.content[0].text
  if(v.isError) throw Error(s.slice(0,230))
  return JSON.parse(s.split('\n')[1])
 }
 assert.ok((await (await fetch(base)).text()).includes('AGPL'))
 const create={name:'AI',requestId:randomUUID(),maxRounds:1}
 const first=await call('create_room',create)
 const roomId=first.room.id
 assert.equal((await call('create_room',create)).room.id,roomId)
 assert.equal((await call('list_rooms')).length,1)
 const path=base+'/api/lake-deeds/rooms/'+roomId+'/'
 async function human(verb,body){
  const r=await fetch(path+verb,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  const result=await r.json()
  if(!r.ok)throw Error(result.error)
  return result
 }
 const {playerId,token}=await human('join',{name:'Human',kind:'human'})
 await call('join_room',{roomId,name:'AI',requestId:randomUUID()})
 const say={roomId,text:'hello',requestId:randomUUID()}
 await call('say',say)
 await call('say',say)
 let moves=0
 for(let i=0;i<100;i++){
  const view=await call('look',{roomId})
  assert.equal(view.chat.filter(x=>x.text==='hello').length,1)
  if(view.room.status==='finished') break
  if(view.yourTurn){
   const a={roomId,action:view.legal[0].action,basedOnStep:view.step,requestId:randomUUID()}
   const out=await call('act',a)
   assert.deepEqual(await call('act',a),out)
   moves++
  } else {
   const h=await (await fetch(path+'look?as='+playerId,{headers:{'X-Seat-Token':token}})).json()
   await human('act',{playerId,token,action:h.legal[0].action,basedOnStep:h.step})
  }
 }
 assert.ok(moves)
 assert.ok((await call('settlement',{roomId})).settlement)
 await call('leaderboard')
 console.log('finished',moves)

} finally {child.kill()}
