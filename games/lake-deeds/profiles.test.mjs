import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, writeFileSync, rmSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {Rooms, startServer, roomsFromEnv} from './server.mjs';
import {ROLE_IDS, STARTER_ROLES, applyAction, current, createGame, publicView} from './engine.mjs';
import {Profiles} from './profiles.mjs';
import {botAction} from './bots.mjs';
import {main as cli} from './cli.mjs';

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'lake-test-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  return dir;
}

async function serve(t, rooms = new Rooms()) {
  const server = await startServer({rooms, port: 0});
  const base = 'http://127.0.0.1:' + server.address().port;
  t.after(async () => {
    for (const room of rooms.rooms.values()) clearTimeout(room.timer);
    await new Promise(resolve => server.close(resolve));
    rooms.profiles.db.close();
  });
  async function call(route, body, status = 200) {
    const options = body ? {method: 'POST', body: JSON.stringify(body)} : {};
    const res = await fetch(base + '/api/lake-deeds' + route, options);
    assert.equal(res.status, status, route);
    return res.json();
  }
  return {base, rooms, call};
}

// Use the same settlement code as completed games. No fixture-only balance API.
function earn(profiles, playerKey, n) {
  const owner = profiles.identify(playerKey);
  for (let i = 0; i < n; i++) profiles.reward('fixture-' + i, [{id:'p', owner}], [{id:'p', place:1}]);
}

test('purchase receipts survive restarts, duplicate calls and competing requests', async t => {
  const dir = scratch(t);
  const {base, call, rooms} = await serve(t, roomsFromEnv({LAKE_DEEDS_DATA_DIR: dir}));
  const {playerKey, snowflakes, owned} = await call('/profile', {}, 201);
  assert.deepEqual(owned, STARTER_ROLES);
  assert.equal(snowflakes, 0);
  const draw = {playerKey, requestId:'one'};
  const buy = {playerKey, requestId:'two', role:'fox'};
  for (const [path, body] of [['/buy',buy], ['/draw',draw]]) await call(path, body, 409);
  await call('/buy', {...buy,role:'other'}, 400);
  await call('/draw', {playerKey}, 400);
  earn(rooms.profiles, playerKey, 4);
  const results = await Promise.all(Array.from({length: 8}, () => call('/buy', buy)));
  for (const a of results) assert.deepEqual(a, {owned:[...STARTER_ROLES,'fox'], snowflakes:40, role:'fox'});
  await call('/buy', {...buy,requestId:'new'}, 409);
  await call('/draw', {...draw,requestId:'two'}, 409);
  const drawn = await Promise.all(Array.from({length: 8}, () => call('/draw', draw)));
  assert(drawn.every(r => r.snowflakes === 10 && r.role === drawn[0].role && r.owned.length === 6));
  assert(!results[0].owned.includes(drawn[0].role));
  const restart = roomsFromEnv({LAKE_DEEDS_DATA_DIR:dir});
  try {
    assert.deepEqual(restart.profiles.spend('buy', buy), results[0]);
    assert.deepEqual(restart.profiles.spend('draw', draw), drawn[0]);
    assert.deepEqual(restart.profiles.collection(playerKey), {owned: drawn[0].owned, snowflakes:10});
    earn(restart.profiles, playerKey, 5);
    const outcomes = await Promise.all(['x','y'].map(requestId => fetch(base + '/draw',
      {method:'POST',body: JSON.stringify({playerKey, requestId})}).then(r => r.status)));
    assert.deepEqual(outcomes.sort(), [200,409]);
    assert.equal(restart.profiles.collection(playerKey).snowflakes, 5);
  } finally { restart.profiles.db.close(); }
});

test('spending cannot buy an owned role twice or draw duplicates, including at full collection', async t => {
  const {base, call, rooms} = await serve(t);
  const {playerKey} = await call('/profile', {}, 201);
  earn(rooms.profiles, playerKey, 20);
  const buys = await Promise.all(['a','b'].map(requestId => fetch(base + '/buy', {
    method:'POST', body: JSON.stringify({playerKey, role:'keeper', requestId}),
  }).then(r => r.status)));
  assert.deepEqual(buys.sort(), [200,409]);
  await call('/buy', {playerKey, role:'fisher', requestId:'first'}, 409);
  for (let i = 0; i < 9; i++) await call('/draw', {playerKey, requestId:'ticket-'+i});
  await call('/draw', {playerKey, requestId:'extra'}, 409);
  const collection = await call('/collection', {playerKey});
  assert.deepEqual(new Set(collection.owned), new Set(ROLE_IDS));
  assert.equal(collection.snowflakes, 500-60-30*9);
});

test('profile corruption is reported without reinitializing existing storage', t => {
  const dir = scratch(t);
  const file = join(dir, 'profiles.sqlite');
  for (const content of ['broken archive', '']) {
    writeFileSync(file, content);
    assert.throws(() => new Rooms({dataDir: dir}), /存档.*损坏/);
    assert.equal(readFileSync(file, 'utf8'), content);
  }
});

test('damaged history is reported by line number without losing valid results or echoing content', t => {
  const dir = scratch(t);
  const file = join(dir, 'history.jsonl');
  const content = '{"players":[{"name":"P","kind":"ai","place":1}]}\n{"truncated"\n';
  writeFileSync(file, content);
  const report = t.mock.method(console, 'error', () => {});
  const rooms = new Rooms({dataDir:dir});
  try {
    assert.equal(rooms.leaderboard().players[0].wins, 1);
    assert.equal(report.mock.callCount(), 1);
    assert.equal(report.mock.calls[0].arguments.at(-1), 2);
    assert(!JSON.stringify(report.mock.calls[0].arguments).includes('truncated'));
    assert.equal(readFileSync(file, 'utf8'), content);
  } finally { rooms.profiles.db.close(); }
});

test('reward amounts depend on placement, table and final AFK flag, not name', () => {
  const accounts = new Profiles();
  const seats = ['a','b','c','d'].map(id => {
    const {playerKey} = accounts.create();
    return {id, kind:'human', playerKey, owner:accounts.identify(playerKey)};
  });
  const ranking = seats.map(({id}, i) => ({id, place:i+1}));
  seats[3].afk = true;
  const all = {a:25,b:15,c:10};
  assert.deepEqual(accounts.reward('one', seats, ranking), all);
  assert.deepEqual(accounts.reward('one', seats, ranking), all);
  seats[3].kind = 'bot';
  assert.deepEqual(accounts.reward('two', seats, ranking), {a:12,b:7,c:5});
  for (const seat of seats) seat.kind = 'bot';
  assert.deepEqual(accounts.reward('three', seats, ranking), {});
  assert.deepEqual(seats.map(s => accounts.collection(s.playerKey).snowflakes), [37,22,15,0]);
  accounts.db.close();
});

test('joining by the same name never restores a profile, leaving frees the binding', async t => {
  const {rooms, call} = await serve(t);
  const {playerKey} = await call('/profile', {}, 201);
  const second = await call('/profile', {}, 201);
  assert.notEqual(playerKey, second.playerKey);
  earn(rooms.profiles, playerKey, 4);
  await call('/buy', {playerKey, role:'gambler', requestId:'a'});
  const {room} = await call('/rooms', {seed:9}, 201);
  const route = '/rooms/'+room.id;
  const first = await call(route+'/join', {name:'P', playerKey});
  await call(route+'/join', {name:'Q', playerKey}, 409);
  await call(route+'/leave', {playerId:first.playerId, token:first.token});
  await call(route+'/join', {name:'P', owned:ROLE_IDS, roleOffers:['fox','keeper']});
  await call(route+'/join', {name:'Q', playerKey:second.playerKey});
  const match = rooms.get(room.id);
  assert.equal(match.seats[0].owner, null);
  for (const pair of Object.values(match.game.roleOffers)) assert(pair.every(r => STARTER_ROLES.includes(r)));
  assert.deepEqual(await call('/collection', {playerKey:second.playerKey}), {snowflakes:0, owned:STARTER_ROLES});
  await call('/collection', {name:'P'}, 403);
  await call('/collection', {playerKey:first.token}, 403);
  assert.equal((await call('/collection', {playerKey})).snowflakes, 40);
});

test('default bots only get starters, open draft grants temporary access to all seats', async t => {
  const {rooms, call} = await serve(t);
  const info = await call('/board');
  assert.deepEqual(info.starterRoles, STARTER_ROLES);
  assert.equal(Object.keys(info.roles).length, 14);
  assert.deepEqual(info.prices, {draw:30,buy:60});
  const {playerKey} = await call('/profile', {}, 201);
  for (const allRoles of [false, true]) {
    const {room} = await call('/rooms', {allRoles, seats:4, bots:['steady','steady'], seed:13}, 201);
    await call('/rooms/'+room.id+'/join', {name:'A', playerKey});
    await call('/rooms/'+room.id+'/join', {name:'B'});
    const state = rooms.get(room.id).game;
    const pool = allRoles ? ROLE_IDS : STARTER_ROLES;
    const rolePools = Object.fromEntries(state.players.map(p => [p.id, pool]));
    const expected = createGame({players:state.players, seed:13, rolePools});
    assert.deepEqual(state.roleOffers, expected.roleOffers);
    if (allRoles) assert(Object.values(state.roleOffers).flat().some(id => !STARTER_ROLES.includes(id)));
  }
  assert.deepEqual((await call('/collection', {playerKey})).owned, STARTER_ROLES);
});

test('same seed and saved offers replay after collection changes, no keys in public artifacts', async t => {
  const dir = scratch(t);
  const history = join(dir, 'history.jsonl');
  const legacy = {roomId:'old', mode:'classic', players:[{name:'P',kind:'ai',place:1,worth:1200}]};
  writeFileSync(history, JSON.stringify(legacy)+'\n');
  const notifications = [];
  const {rooms, call} = await serve(t, new Rooms({dataDir:dir, notifier:e => notifications.push(e)}));
  const {playerKey} = await call('/profile', {}, 201);
  const hash = createHash('sha256').update(playerKey).digest('hex');
  earn(rooms.profiles, playerKey, 4);
  await call('/buy', {playerKey, requestId:'buy', role:'drinker'});
  const {room} = await call('/rooms', {seed:2, maxRounds:5, map:'random'}, 201);
  const path = '/rooms/'+room.id;
  const a = await call(path+'/join', {name:'P', playerKey});
  const b = await call(path+'/join', {name:'Q'});
  const match = rooms.get(room.id);
  const game = match.game;
  const expected = createGame({players:game.players, seed:2, map:'random', maxRounds:5,
    rolePools: {p1:[...STARTER_ROLES, 'drinker']}});
  assert.deepEqual(game.roleOffers, expected.roleOffers);
  assert.equal(game.roleOffers.p1[0], 'drinker');
  const outputs = [a, b, await call(path+'/act', {...a,action:playerKey}, 400),
    await call('/collection', {playerKey:playerKey+'x'}, 403),
    await call(path+'/say', {...a,text:playerKey}, 400),
    await call('/rooms', {seed:playerKey}, 400)];
  const firstStep = game.step;
  assert.equal(firstStep, 0);
  while (!game.finished) {
    const seat = current(game).id === a.playerId ? a : b;
    outputs.push(await call(path+'/act', {playerId:seat.playerId,token:seat.token,action:botAction(game)}));
  }
  assert.equal(game.players[0].role, 'drinker');
  const settlement = (await call(path+'/settlement')).settlement;
  const ranked = settlement.players.find(p => p.id === a.playerId);
  assert.equal(ranked.snowflakes, ranked.place === 1 ? 25 : 15);
  assert.equal(settlement.players.find(p => p.id === b.playerId).snowflakes, 0);
  assert.equal((await call('/collection', {playerKey})).snowflakes, 40 + ranked.snowflakes);
  await call('/draw', {playerKey,requestId:'after'});
  const replay = await call(path+'/replay');
  const copy = createGame(replay.config);
  for (const event of replay.actions) applyAction(copy, event.player, event.action);
  assert.deepEqual(publicView(copy), publicView(game));
  const last = await call(path+'/replay?at='+replay.total);
  assert.deepEqual(last.view, JSON.parse(JSON.stringify(publicView(game))));
  outputs.push(replay, last, game.log, settlement, notifications, await call('/leaderboard'), await call(path));
  assert.equal(notifications.filter(e => e.event === 'finished').length, 1);
  assert(!JSON.stringify(outputs).includes(playerKey));
  assert(!JSON.stringify(outputs).includes(hash));
  assert(!readFileSync(history, 'utf8').includes(hash));
  for (const file of readdirSync(dir)) assert(!readFileSync(join(dir, file)).includes(playerKey));
  const restart = new Rooms({dataDir: dir});
  try {
    assert.equal(restart.leaderboard().players.find(p => p.name === 'P').games, 2);
    assert.deepEqual(restart.profiles.collection(playerKey), await call('/collection', {playerKey}));
  } finally { restart.profiles.db.close(); }
});

test('mixed rooms pay once after finish, cancelled and AFK seats get nothing', async t => {
  const {rooms, call} = await serve(t);
  const {playerKey} = await call('/profile', {}, 201);
  let total = 0;
  for (const mode of ['cancel','play','afk']) {
    const {room, hostToken} = rooms.create({seed:4, bots:['steady'], maxRounds:3, botDelayMs:0});
    const live = rooms.get(room.id);
    const seat = rooms.join(live, {name:'P', playerKey});
    if (mode === 'cancel') rooms.cancel(live,hostToken);
    if (mode === 'afk') {
      live.seats[0].afk = true;
      rooms.afterChange(live);
    }
    while (live.status === 'running') {
      if (live.seats[0].afk || current(live.game).id !== seat.playerId) {
        await new Promise(resolve => setImmediate(resolve));
      } else rooms.act(live, {...seat,action: botAction(live.game)});
    }
    if (mode !== 'cancel') {
      const p = live.settlement.players.find(s => s.id === seat.playerId);
      const award = mode === 'afk' ? 0 : p.place === 1 ? 12 : 7;
      assert.equal(p.snowflakes, award);
      total += award;
      rooms.afterChange(live);
    }
    assert.equal((await call('/collection', {playerKey})).snowflakes, total);
  }
});

test('CLI keeps local identity across nicknames and shields keys even in JSON mode', async t => {
  const home = scratch(t);
  const {base, rooms} = await serve(t);
  const previous = process.env.LAKE_DEEDS_HOME;
  process.env.LAKE_DEEDS_HOME = home;
  t.after(() => {
    if (previous === undefined) delete process.env.LAKE_DEEDS_HOME;
    else process.env.LAKE_DEEDS_HOME = previous;
  });
  const outputs = [];
  const run = async (...args) => {
    await cli([...args, '--url', base, '--json'], text => outputs.push(text));
    return JSON.parse(outputs.at(-1));
  };
  assert.deepEqual((await run('profile')).owned, STARTER_ROLES);
  await assert.rejects(run('profile'), /已建档/);
  const file = join(home, 'seats.json');
  const key = Object.values(JSON.parse(readFileSync(file, 'utf8')).profiles)[0];
  earn(rooms.profiles, key, 4);
  const bought = await run('buy','fox','--request-id','fox-1');
  const drawn = await run('draw','--request-id','draw-1');
  assert.equal(bought.snowflakes, 40);
  assert.equal(drawn.snowflakes, 10);
  assert.deepEqual(await run('draw','--request-id','draw-1'), drawn);
  assert.deepEqual((await run('collection')).owned, drawn.owned);
  const created = await run('create','--all-roles');
  const {room} = await run('join',created.room.id,'--name','Example');
  assert.equal(room.allRoles,true);
  assert.equal(rooms.get(room.id).seats[0].owner, rooms.profiles.identify(key));
  assert(!outputs.join('').includes(key));
  for (const broken of ['{invalid', '{"seats":[],"hosts":{},"profiles":[]}']) {
    writeFileSync(file, broken);
    await assert.rejects(run('profile'), /存档无法读取/);
    assert.equal(readFileSync(file,'utf8'), broken);
  }
});
