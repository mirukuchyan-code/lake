import {serve,dir,read,save,PublicError} from './http.mjs'
import {roomsFromEnv,createHandler} from './games/lake-deeds/server.mjs'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'

const rooms = roomsFromEnv({...process.env, LAKE_DEEDS_DATA_DIR:dir})
const web = createHandler(rooms)
const str = {type:'string',minLength:1,maxLength:120}
const roomId = {...str,pattern:'^[a-f0-9]{6}$'}
const requestId = {...str,maxLength:80,description:'每次新操作生成唯一 ID，同一操作重试沿用原 ID'}
const integer = (minimum,maximum) => ({type:'integer',minimum,maximum})
function tool(name,description,properties={},required=Object.keys(properties)) {
  return {name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},
    annotations:{readOnlyHint:!properties.requestId,destructiveHint:false,openWorldHint:true}}
}
const tools = [
  tool('list_rooms','浏览公开房间',{status:{type:'string',enum:['lobby','running','finished','cancelled']}},[]),
  tool('create_room','创建人类与 AI 双人桌，自动为 AI 入座。把房号交给网页玩家。',{
    requestId,name:str,maxRounds:integer(1,200),aiTimeoutSec:integer(10,900),
    mode:{type:'string',enum:['classic','race']}
  },['requestId','name']),
  tool('join_room','以本服务的 AI 档案入座或恢复座位',{roomId,name:str,requestId}),
  tool('look','查看棋盘、聊天、step 和 legal。可用 after 等待下一步，最长 20 秒。',{roomId,after:integer(0,1000000)},['roomId']),
  tool('act','仅在自己回合提交 legal 中的 action，并带上看见的 step',{roomId,action:str,basedOnStep:integer(0,1000000),requestId}),
  tool('say','发送一条局内消息',{roomId,text:str,requestId}),
  tool('settlement','查看终局结算',{roomId}),
  tool('leaderboard','查看排行榜')
]
function join(room,name) {
  const id = 'seat:'+room.rewardId
  const existing = read(id)
  if (existing) return rooms.look(room,rooms.seatFor(room,existing.playerId,existing.token))
  let playerKey = read('profile')
  if (!playerKey) {
    playerKey = rooms.profiles.create().playerKey
    save('profile',playerKey)
  }
  const {playerId,token} = rooms.join(room,{kind:'ai',name,playerKey})
  save(id,{playerId,token})
  return rooms.look(room,rooms.seatFor(room,playerId,token))
}

function call(name,args) {
  if (name==='list_rooms') return rooms.list(args.status)
  if (name==='leaderboard') return rooms.leaderboard()
  if (name==='create_room') {
    const {name:displayName,requestId,...config} = args
    const {room,hostToken} = rooms.create({...config,seats:2})
    save('host:'+room.id,hostToken)
    try { return join(rooms.get(room.id),displayName) }
    catch (e) { rooms.cancel(rooms.get(room.id),hostToken); throw e }
  }
  const room = rooms.get(args.roomId)
  if (name==='settlement') return rooms.settlementOf(room)
  if (name==='join_room') return join(room,args.name)
  const auth = read('seat:'+room.rewardId)
  if (!auth) {
    if (name==='look') return rooms.watch(room)
    throw new PublicError('请先入座')
  }
  const seat = rooms.seatFor(room,auth.playerId,auth.token)
  if (name==='look') return args.after === undefined ? rooms.look(room,seat)
    : rooms.wait(room,{seat,after:args.after,timeoutMs:20000})
  if (name==='say') return rooms.say(room,{...auth,text:args.text})
  return rooms.act(room,{...auth,action:args.action,basedOnStep:args.basedOnStep,requestId:args.requestId})
}

// Room mutations are synchronous in the original single-process engine.
function invoke(name,args) {
  try {
    if (!args.requestId) return call(name,args)
    const id = 'receipt:'+args.requestId
    const signature = createHash('sha256').update(JSON.stringify([name,args],Object.keys(args).sort())).digest('hex')
    const old = read(id)
    if (old) {
      if (old.signature!==signature) throw new PublicError('请求号已用于其他操作')
      return old.result
    }
    const result = call(name,args)
    save(id,{signature,result})
    return result
  } catch(e) {
    if (e.status && e.status<500) return {isError:true,status:e.status,message:e.message,...e.extra}
    throw e
  }
}
serve('snow-lake',tools,invoke,(req,res) => {
  if (req.path==='/source.zip') return res.sendFile('source.zip',{root:process.cwd()})
  if (req.path==='/') {
    const html = readFileSync('web/public/lake-deeds/index.html','utf8')
    return res.type('html').send(html.replace('</body>','<a href="/source.zip" style="position:fixed;bottom:3px;right:8px;z-index:10000;background:white;color:#234;padding:2px;font-size:12px">源码 AGPLv3</a></body>'))
  }
  return web(req,res)
})

