import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync, readFileSync, readdirSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Rooms, roomsFromEnv, startServer} from './server.mjs';
import {createGame, ROLE_IDS, STARTER_ROLES} from './engine.mjs';
import {identity} from './aisay.mjs';

const key = randomUUID();
const user = () => ({accountId:randomUUID(),ownerId:randomUUID()});
const buy = (who, role='fox') => ({...who, requestId:randomUUID(),kind:'buy',role});
const draw = who => ({...who,requestId:randomUUID(),kind:'draw'});
const paid = (who, {orderId,amount}) => ({...who,orderId,amount,paid:true});

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(),'lake-wallet-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}

async function service(t, options={}) {
  const rooms = new Rooms({wallet:'aisay',serviceKey:key,...options});
  const server = await startServer({rooms,port:0});
  const url = 'http://127.0.0.1:'+server.address().port+'/api/lake-deeds';
  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    for (const r of rooms.rooms.values()) clearTimeout(r.timer);
    await new Promise(resolve=>server.close(resolve));
    rooms.profiles.db.close();
  }
  t.after(close);
  async function call(path, body, status=200, auth=key) {
    const headers = auth ? {Authorization:'Bearer '+auth} : {};
    const r = await fetch(url+path,{method:body?'POST':'GET',headers,body:JSON.stringify(body)});
    const data = await r.json();
    assert.equal(r.status,status,path+' '+(data.code ?? ''));
    return data;
  }
  return {rooms,call,close,
    order: (body, status) => call('/aisay/orders',body,status),
    confirm: (body, status) => call('/aisay/confirm',body,status)};
}

test('configuration selects exactly one wallet, default remains local', async t => {
  const dir = scratch(t);
  const env = {LAKE_DEEDS_DATA_DIR:dir};
  const local = roomsFromEnv(env);
  const {playerKey} = local.profiles.create();
  const owner = local.profiles.identify(playerKey);
  local.profiles.reward('match',[{id:'p',owner}],[{id:'p',place:1}]);
  local.profiles.db.close();
  const original = readFileSync(join(dir,'profiles.sqlite'));
  assert.throws(()=>roomsFromEnv({...env,LAKE_DEEDS_WALLET:'aisay'}),/LAKE_DEEDS_AISAY_KEY/);
  assert.throws(()=>roomsFromEnv({...env,LAKE_DEEDS_WALLET:'typo'}),/LAKE_DEEDS_WALLET/);
  const external = roomsFromEnv({...env,LAKE_DEEDS_WALLET:'aisay',LAKE_DEEDS_AISAY_KEY:key});
  assert(external.aisay);
  external.profiles.db.close();
  const {call,order,confirm} = await service(t,{dataDir:dir});
  for (const path of ['/profile','/draw','/buy']) await call(path,{playerKey},409);
  const board = await call('/board');
  assert(board.externalWallet);
  assert.equal(board.currencyName,'金币');
  assert.deepEqual(board.prices,{draw:30,buy:60});
  const u = user();
  await confirm(paid(u,await order(draw(u))));
  assert.deepEqual(readFileSync(join(dir,'profiles.sqlite')),original);
  const snow = await service(t,{wallet:'snow',dataDir:dir});
  await snow.call('/aisay/orders',draw(u),404);
  const archived = await snow.call('/collection',{playerKey});
  assert.deepEqual(archived,{owned:STARTER_ROLES,snowflakes:25});
  assert.equal((await snow.call('/board')).externalWallet,false);
});

test('only authenticated platform traffic can seat accounts, inspect wallets, buy or confirm', async t => {
  const {call,order} = await service(t);
  const u = user();
  const {room} = await call('/rooms',{},201);
  const invoice = await order(draw(u));
  for (const auth of [null,randomUUID()]) {
    for (const [route,body] of [
      ['/collection',u], ['/rooms',{}], ['/rooms/'+room.id+'/join',{name:'A',...u}],
      ['/aisay/orders',buy(u)], ['/aisay/confirm',paid(u,invoice)],
      ['/aisay/settlements/'+room.id,undefined],
    ]) {
      const response = await call(route,body,401,auth);
      assert(!JSON.stringify(response).includes(u.ownerId));
    }
  }
  await call('/rooms/'+room.id+'/join',{name:'A',accountId:u.accountId},400);
  await call('/collection',{playerKey:randomUUID()},400);
  await call('/rooms/'+room.id+'/join',{name:'A',...u});
  await call('/rooms/'+room.id+'/join',{name:'B',...u},409);
  assert.deepEqual(await call('/collection',u),{owned:STARTER_ROLES});
});

test('no preview, retries across two services and a restart reuse a single draw', async t => {
  const dir = scratch(t);
  let now = 1000;
  const opts = {dataDir:dir, now:()=>now};
  const one = await service(t,opts), two = await service(t,opts);
  const u = user();
  const request = draw(u);
  const invoice = await one.order(request);
  assert.deepEqual(Object.keys(invoice).sort(),['amount','expiresAt','orderId','status']);
  assert.deepEqual(await two.order(request),invoice);
  assert.deepEqual(await one.call('/collection',u),{owned:STARTER_ROLES});
  assert.equal(one.rooms.aisay.db.prepare('SELECT count(*) AS n FROM unlocks').get().n,0);
  await one.order({...buy(u),requestId:request.requestId},409);
  const body = paid(u,invoice);
  for (const [override,status] of [[{paid:false},400],[{amount:31},409],[{amount:'30'},409],
    [{accountId:randomUUID()},403],[{ownerId:randomUUID()},403],[{orderId:randomUUID()},404]]) {
    const err = await one.confirm({...body,...override},status);
    assert(!('role' in err));
  }
  assert.deepEqual(await one.call('/collection',u),{owned:STARTER_ROLES});
  const results = await Promise.all(Array.from({length:10},(_,i)=>(i%2?one:two).confirm(body)));
  const first = results[0];
  assert(results.every(r=>r.role===first.role && r.owned.length===5));
  assert(!STARTER_ROLES.includes(first.role));
  await two.confirm(paid(u,await one.order(draw(u))));
  await one.close();
  await two.close();
  now = invoice.expiresAt+1;
  const restart = await service(t,opts);
  assert.deepEqual(await restart.confirm(body),first);
  assert.equal((await restart.order(request)).status,'confirmed');
  assert.equal((await restart.call('/collection',u)).owned.length,6);
});

test('expired payments and conflicting direct purchases yield a refund instruction', async t => {
  let now = 32;
  const {order,confirm,call} = await service(t,{now:()=>now});
  const u = user();
  const pending = draw(u);
  const invoice = await order(pending);
  now = invoice.expiresAt;
  assert.equal((await order(pending)).status,'expired');
  assert.equal((await confirm(paid(u,invoice),410)).refundRequired,true);
  await order(buy(u,'fisher'),409);
  const first = await order(buy(u)), second = await order(buy(u));
  const receipt = await confirm(paid(u,first));
  for (let i=0;i<2;i++) {
    const conflict = await confirm(paid(u,second),409);
    assert.equal(conflict.code,'already_owned');
    assert.equal(conflict.refundRequired,true);
  }
  assert.deepEqual(await confirm(paid(u,first)),receipt);
  assert.deepEqual((await call('/collection',u)).owned,[...STARTER_ROLES,'fox']);
  await order(buy(u),409);
  const leftover = await order(draw(u));
  for (let i=0;i<9;i++) await confirm(paid(u,await order(draw(u))));
  assert.equal((await confirm(paid(u,leftover),409)).refundRequired,true);
  await order(draw(u),409);
  assert.deepEqual(new Set((await call('/collection',u)).owned),new Set(ROLE_IDS));
});

function match(players, closedAt = Date.now()) {
  const seats = players.map((p, i)=>({
    id:'s'+i, kind:p?.kind??'ai', afk:p?.afk??false, ...(p?identity(p):{kind:'bot'}),
  }));
  const ranking = seats.map(({id},i)=>({id,place:i+1}));
  return {rewardId:randomUUID(),closedAt,seats,game:{ranking}};
}

test('independent daily slots use Beijing midnight and stable grants after restart', async t => {
  const dir = scratch(t);
  const s = await service(t,{dataDir:dir});
  const a = user(), b = user();
  const day = Date.parse('2026-12-24T15:59:59.999Z');
  const first = match([a,b,user()],day);
  const ledger = s.rooms.aisay;
  const receipt = ledger.settle(first);
  assert.deepEqual(receipt.grants.map(g=>g.amount),[20,10,5]);
  assert.equal(new Set(receipt.grants.map(g=>g.grantId)).size,3);
  assert.deepEqual(ledger.settle(first),receipt);
  for (let i=0;i<2;i++) assert.equal(ledger.settle(match([a,b],day)).grants[0].amount,20);
  await s.close();
  const next = await service(t,{dataDir:dir});
  const db = next.rooms.aisay;
  const limited = db.settle(match([a,user()],day)).grants;
  assert.equal(limited[0].reason,'daily_limit');
  assert.deepEqual(limited.map(g=>g.amount),[0,10]);
  assert.equal(limited[0].day,'2026-12-24');
  assert.deepEqual(db.settle(first),receipt);
  const tomorrow = db.settle(match([a,b],day+1)).grants;
  assert.equal(tomorrow[0].day,'2026-12-25');
  assert.deepEqual(tomorrow.map(g=>g.amount),[20,10]);
});

test('bots, common ownership, final AFK and mixed tables, including rounding', async t => {
  const {rooms} = await service(t);
  const settle = players=>rooms.aisay.settle(match(players)).grants;
  const a = {...user(),kind:'human'}, b = user();
  assert.deepEqual(settle([null,null]).map(g=>[g.reason,g.amount]),[['bot',0],['bot',0]]);
  assert.deepEqual(settle([a,null]).map(g=>g.amount),[0,0]);
  assert.deepEqual(settle([a,{...b,ownerId:a.ownerId}]).map(g=>g.reason),['same_owner','same_owner']);
  const away = settle([{...a,afk:true},b]);
  assert.equal(away[0].reason,'afk');
  assert.deepEqual(away.map(g=>g.amount),[0,10]);
  const mixed = settle([a,b,user(),null]);
  assert.deepEqual(mixed.map(g=>g.amount),[10,5,2,0]);
  assert.equal(mixed[2].reason,'other_half');
  assert.equal(settle([a,b])[0].amount,20);
  assert.equal(settle([a,b])[0].amount,20);
  assert.equal(settle([a,b])[0].amount,0);
});

test('price, awards, cap and expiration are configurable', async t => {
  const economy = {prices:{buy:99,draw:42},awards:{first:9,second:4,other:3},dailyLimit:1,orderSeconds:20};
  const {rooms,order,call} = await service(t,{economy,now:()=>100});
  const a = user(), b = user();
  assert.deepEqual((await call('/board')).prices,economy.prices);
  assert.equal((await order(buy(a))).amount,99);
  const invoice = await order(draw(b));
  assert.equal(invoice.amount,42);
  assert.equal(invoice.expiresAt,20100);
  assert.deepEqual(rooms.aisay.settle(match([a,b])).grants.map(g=>g.amount),[9,4]);
  assert.deepEqual(rooms.aisay.settle(match([a,b])).grants.map(g=>g.amount),[0,0]);
});

// The fake platform owns every credit/debit. Even for tests the room server
// receives only a paid order reference, never a balance or a wallet handle.
test('mock platform: games, duplicate payout, debit, draw and play the new role; no private fields on public surfaces', async t => {
  const dir = scratch(t);
  const events = [];
  const {call,order,confirm,close} = await service(t,{dataDir:dir,notifier:e=>events.push(e)});
  const people = [user(),user()];
  const records = [];
  const postings = new Set();
  const wallet = new Map();
  function post(id,account,amount) {
    if (postings.has(id)) return;
    const next = (wallet.get(account) || 0)+amount;
    assert(next>=0);
    wallet.set(account,next);
    postings.add(id);
  }
  async function play(seed,role) {
    const {room} = await call('/rooms',{seed,seats:2,maxRounds:3},201);
    const path = '/rooms/'+room.id;
    const seats = [];
    for (const [i,who] of people.entries()) {
      const join = await call(path+'/join',{...who,name:'P'+i,kind:i?'ai':'human'});
      records.push(join);
      seats.push({playerId:join.playerId,token:join.token});
    }
    for (let step=0;step<300;step++) {
      const state = await call(path);
      records.push(state);
      if (state.room.status==='finished') break;
      const seat = seats.find(s=>s.playerId===state.room.waitingFor);
      const view = await call(path+'/look?as='+seat.playerId+'&token='+seat.token);
      const action = role && step===0?'role:'+role:view.legal[0].action;
      records.push(await call(path+'/act',{...seat,action}));
    }
    const pub = await call(path+'/settlement',undefined,200,null);
    assert(!pub.payout);
    assert(pub.settlement.players.every(p=>!('snowflakes' in p)));
    if (role) assert.equal(pub.settlement.players.find(p=>p.id==='p1').role,role);
    records.push(pub,await call(path+'/replay'),await call('/leaderboard'));
    const {payout} = await call(path+'/settlement');
    assert.deepEqual((await call(path+'/settlement')).payout,payout);
    const query = '/aisay/settlements/'+pub.settlement.batchId;
    await call(query,undefined,401,null);
    assert.deepEqual(await call(query),payout);
    for (const g of [...payout.grants,...payout.grants]) post(g.grantId,g.accountId,g.amount);
    return payout;
  }
  const last = await play(1);
  await play(2);
  await play(3);
  const a = people[0];
  const previous = wallet.get(a.accountId);
  assert(previous>=30);
  const invoice = await order(draw(a));
  post(invoice.orderId,a.accountId,-invoice.amount);
  post(invoice.orderId,a.accountId,-invoice.amount);
  assert.equal(wallet.get(a.accountId),previous-30);
  const {role,owned} = await confirm(paid(a,invoice));
  assert.equal(owned.length,5);
  assert.deepEqual((await call('/collection',a)).owned,owned);
  const players = people.map((_,i)=>({id:'p'+(i+1),name:'P'+i}));
  const seed = Array.from({length:100},(_,i)=>i).find(seed=>createGame({
    players,seed,rolePools:{p1:owned},
  }).roleOffers.p1.includes(role));
  assert.notEqual(seed,undefined);
  const fourth = await play(seed,role);
  assert(fourth.grants.every(g=>g.reason==='daily_limit' && g.amount===0));
  assert.equal(postings.size,9);
  assert.equal(events.filter(e=>e.event==='finished').length,4);
  const publicData = JSON.stringify([events,records,readFileSync(join(dir,'history.jsonl'),'utf8')]);
  for (const value of [key,...people.flatMap(u=>[u.ownerId,u.accountId])]) assert(!publicData.includes(value));
  assert(!readdirSync(dir).includes('profiles.sqlite'));
  await close();
  const db = readFileSync(join(dir,'aisay.sqlite'));
  for (const value of [key,...people.map(u=>u.ownerId)]) assert(!db.includes(value));
  const fresh = await service(t,{dataDir:dir});
  assert.deepEqual(await fresh.call('/aisay/settlements/'+last.batchId),last);
});
