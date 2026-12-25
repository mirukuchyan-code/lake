import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Rooms, startServer} from './server.mjs';
import {main as cli} from './cli.mjs';

async function withServer(fn, rooms = new Rooms()) {
  const server = await startServer({port: 0, rooms});
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, route, body, token) => {
    const headers = {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (token) headers['x-seat-token'] = token;
    const response = await fetch(base + route, {method, headers, body: body === undefined ? undefined : JSON.stringify(body)});
    return {status: response.status, body: await response.json()};
  };
  try {
    await fn({base, call, rooms});
  } finally {
    for (const room of rooms.rooms.values()) clearTimeout(room.timer);
    await new Promise(resolve => server.close(resolve));
  }
}

async function playSeat(call, roomId, seat, pick = legal => legal[0].action) {
  for (let guard = 0; guard < 2000; guard++) {
    const wait = await call('GET', `/rooms/${roomId}/wait?as=${seat.playerId}&timeoutMs=5000`, undefined, seat.token);
    assert.equal(wait.status, 200);
    if (wait.body.reason === 'finished' || wait.body.reason === 'cancelled') return wait.body;
    if (!wait.body.yourTurn) continue;
    const act = await call('POST', `/rooms/${roomId}/act`, {playerId: seat.playerId, token: seat.token, action: pick(wait.body.legal), basedOnStep: wait.body.step});
    assert.equal(act.status, 200, JSON.stringify(act.body));
  }
  throw new Error('seat never finished');
}

test('两个 AI 加一个机器人：坐满自动开局，各自 wait/act 打完一整局', async () => {
  await withServer(async ({call}) => {
    const created = await call('POST', '/rooms', {seats: 3, bots: ['greedy'], botDelayMs: 0, maxRounds: 8, seed: 11});
    assert.equal(created.status, 201);
    const id = created.body.room.id;
    assert.deepEqual(created.body.room.openSeats.map(s => s.id), ['p1', 'p2']);
    const a = (await call('POST', `/rooms/${id}/join`, {name: 'P1'})).body;
    assert.equal(a.room.status, 'lobby');
    const b = (await call('POST', `/rooms/${id}/join`, {name: 'P2'})).body;
    assert.equal(b.room.status, 'running', '坐满自动开局');
    const [endA, endB] = await Promise.all([playSeat(call, id, a), playSeat(call, id, b, legal => legal.at(-1).action)]);
    assert.equal(endA.room.status, 'finished');
    assert.equal(endB.room.status, 'finished');
    assert.equal(endA.room.winner.place, 1);
    const watch = (await call('GET', `/rooms/${id}`)).body;
    assert.equal(watch.view.finished, true);
    assert.ok(!JSON.stringify(watch).includes(a.token), '公开局面里没有凭证');
  });
});

test('全机器人桌自己打完，给人看戏', async () => {
  await withServer(async ({call}) => {
    const created = await call('POST', '/rooms', {seats: 4, bots: ['steady', 'greedy', 'random', 'steady'], botDelayMs: 0, maxRounds: 6});
    assert.equal(created.body.room.status, 'running');
    assert.deepEqual(created.body.room.seats.map(s => s.name), ['稳稳1', '贪贪', '骰骰', '稳稳2']);
    const id = created.body.room.id;
    let watch;
    for (let i = 0; i < 50; i++) {
      watch = (await call('GET', `/rooms/${id}/watch?after=${watch?.room.step ?? -1}&timeoutMs=2000`)).body;
      if (watch.room.status === 'finished') break;
    }
    assert.equal(watch.room.status, 'finished');
    assert.equal(watch.view.ranking.length, 4);
  });
});

test('凭证、轮次、过期局面、重复请求都有清楚的回答', async () => {
  await withServer(async ({call}) => {
    const id = (await call('POST', '/rooms', {seats: 2})).body.room.id;
    const a = (await call('POST', `/rooms/${id}/join`, {name: 'P3', kind: 'human'})).body;
    assert.equal((await call('POST', `/rooms/${id}/join`, {name: 'P3'})).status, 409, '重名');
    const b = (await call('POST', `/rooms/${id}/join`, {name: 'P5'})).body;
    assert.equal((await call('POST', `/rooms/${id}/join`, {name: 'P4'})).status, 409, '坐满了');

    assert.equal((await call('GET', `/rooms/${id}/look?as=p1`, undefined, b.token)).status, 403);
    const look = (await call('GET', `/rooms/${id}/look?as=p1`, undefined, a.token)).body;
    assert.equal(look.yourTurn, true);
    assert.ok(look.legal.length >= 2);
    assert.match(look.howToPlay, /legal/);

    const notYours = await call('POST', `/rooms/${id}/act`, {playerId: 'p2', token: b.token, action: 'go'});
    assert.equal(notYours.status, 409);
    assert.match(notYours.body.error, /还没轮到你/);

    const stale = await call('POST', `/rooms/${id}/act`, {playerId: 'p1', token: a.token, action: 'go', basedOnStep: look.step - 1});
    assert.equal(stale.status, 409);
    assert.equal(stale.body.stale, true);
    assert.deepEqual(stale.body.look.legal, look.legal, '过期时直接带回新局面');

    const illegal = await call('POST', `/rooms/${id}/act`, {playerId: 'p1', token: a.token, action: 'fly'});
    assert.equal(illegal.status, 400);
    assert.match(illegal.body.error, /能做的是/);

    const first = await call('POST', `/rooms/${id}/act`, {playerId: 'p1', token: a.token, action: look.legal[0].action, requestId: 'same', say: '测试消息'});
    assert.equal(first.status, 200);
    const again = await call('POST', `/rooms/${id}/act`, {playerId: 'p1', token: a.token, action: look.legal[0].action, requestId: 'same'});
    assert.deepEqual(again.body, first.body, '同一个 requestId 不会走两次');
    assert.equal(first.body.chat.at(-1).text, '测试消息');
    assert.ok(first.body.events.length > 0);
  });
});

test('房主：带 dropEmpty 提前开、解散；非房主不行', async () => {
  await withServer(async ({call}) => {
    const created = (await call('POST', '/rooms', {seats: 4})).body;
    const id = created.room.id;
    await call('POST', `/rooms/${id}/join`, {name: 'P1'});
    assert.equal((await call('POST', `/rooms/${id}/start`, {hostToken: created.hostToken})).status, 409, '一个人开不了');
    await call('POST', `/rooms/${id}/join`, {name: 'P2'});
    assert.equal((await call('POST', `/rooms/${id}/start`, {hostToken: 'x'})).status, 403);
    assert.equal((await call('POST', `/rooms/${id}/start`, {hostToken: created.hostToken})).status, 409, '有空座要 dropEmpty');
    const started = await call('POST', `/rooms/${id}/start`, {hostToken: created.hostToken, dropEmpty: true});
    assert.equal(started.status, 200);
    assert.equal(started.body.room.seats.length, 2);
    assert.equal((await call('POST', `/rooms/${id}/cancel`, {hostToken: created.hostToken})).body.status, 'cancelled');
  });
});

test('建房参数校验', async () => {
  await withServer(async ({call}) => {
    assert.equal((await call('POST', '/rooms', {seats: 9})).status, 400);
    assert.equal((await call('POST', '/rooms', {bots: ['wizard']})).status, 400);
    assert.equal((await call('POST', '/rooms', {seats: 2, bots: ['steady', 'steady', 'steady']})).status, 400);
    assert.equal((await call('GET', '/rooms/zzzzzz')).status, 404);
    assert.equal((await call('GET', '/rooms/abcdef')).status, 404);
  });
});

test('超时替人走最保守的一步，连着三次就托管，出手后恢复', async () => {
  const rooms = new Rooms();
  const {room} = rooms.create({seats: 2, botDelayMs: 0, maxRounds: 200});
  const r = rooms.get(room.id);
  r.aiTimeoutMs = 20;
  const a = rooms.join(r, {name: 'A'});
  rooms.join(r, {name: 'B'});
  const seatA = r.seats[0];
  await new Promise(resolve => setTimeout(resolve, 400));
  assert.ok(r.game.step > 3, '两个都不动，局面也会往前走');
  assert.ok(r.seats.every(s => s.afk), '连续超时变托管');
  // 托管座位由机器人代打，不会卡住
  const look = rooms.look(r, seatA);
  if (look.yourTurn) {
    rooms.act(r, {playerId: a.playerId, token: a.token, action: look.legal[0].action});
    assert.equal(seatA.afk, false);
  }
  if (r.status === 'running') rooms.cancel(r, r.hostToken);
});

test('命令行：join → wait → act，凭证自己记住', async () => {
  await withServer(async ({base, call}) => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'lake-cli-'));
    process.env.LAKE_DEEDS_HOME = home;
    const lines = [];
    const out = text => lines.push(text);
    await cli(['create', '--seats', '2', '--bots', 'steady', '--url', base], out);
    const id = lines.at(-1).match(/房间 ([0-9a-f]{6})/)[1];
    await cli(['join', id, '--name', 'P1', '--url', base], out);
    assert.match(lines.at(-1), /已经开局/);
    await cli(['wait', '--url', base], out);
    assert.match(lines.at(-1), /能做的动作/);
    const firstAction = lines.at(-1).match(/^ {2}(\S+) {2}—/m)[1];
    await cli(['act', firstAction, '--say', '开冲', '--url', base], out);
    assert.match(lines.at(-1), /发生了/);
    await cli(['rooms', '--url', base], out);
    assert.match(lines.at(-1), new RegExp(id));
    const stored = JSON.parse(fs.readFileSync(path.join(home, 'seats.json'), 'utf8'));
    assert.equal(stored.seats[0].room, id);
    await assert.rejects(cli(['act', 'fly', '--url', base], out), /现在不能做|还没轮到你/);
    await call('POST', `/rooms/${id}/cancel`, {hostToken: stored.hosts[`${base} ${id}`]});
    delete process.env.LAKE_DEEDS_HOME;
  }, new Rooms());
});

test('开房能选玩法：抢湖心亭带上次数，机器人桌打完按章数排', async () => {
  await withServer(async ({call}) => {
    const bad = await call('POST', '/rooms', {mode: 'tag', bots: ['steady', 'greedy'], seats: 2});
    assert.equal(bad.status, 400);
    const made = await call('POST', '/rooms', {mode: 'race', goal: 1, map: 'random', bots: ['steady', 'greedy'], seats: 2, botDelayMs: 0});
    assert.equal(made.status, 201);
    assert.equal(made.body.room.mode, 'race');
    assert.equal(made.body.room.goal, 1);
    assert.equal(made.body.room.broke, 'rest');
    assert.equal(made.body.room.maxRounds, 80);
    assert.equal(made.body.room.map, 'random');
    const board = await call('GET', '/board');
    assert.equal(board.body.forks.length, 4);
    assert.ok(board.body.lanes[3].cells.length === board.body.laneLen);
    for (let i = 0; i < 400; i++) {
      const look = await call('GET', `/rooms/${made.body.room.id}/watch?timeoutMs=2000`);
      if (look.body.room.status === 'finished') { assert.equal(look.body.view.mode, 'race'); assert.equal(look.body.view.board.length, 24); return; }
    }
    assert.fail('race room never finished');
  });
});

test('回放：同一个种子、同一串动作重算出一样的结局；结算和排行榜记下来，重启也在', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lake-deeds-'));
  const rooms = new Rooms({dataDir});
  await withServer(async ({call}) => {
    const created = await call('POST', '/rooms', {seats: 2, bots: ['greedy'], botDelayMs: 0, maxRounds: 6, seed: 5});
    const id = created.body.room.id;
    assert.equal((await call('GET', `/rooms/${id}/replay`)).status, 409, '开局前没有回放');
    const me = (await call('POST', `/rooms/${id}/join`, {name: 'P1'})).body;
    assert.equal((await call('GET', `/rooms/${id}/settlement`)).status, 409, '没打完没有结算');
    const end = await playSeat(call, id, me);
    assert.equal(end.room.status, 'finished');
    const full = (await call('GET', `/rooms/${id}/replay`)).body;
    assert.equal(full.format, 'lake-deeds/1');
    assert.ok(full.total > 0 && full.actions.every(a => a.player && a.action));
    assert.ok(full.actions.some(a => a.by === 'seat') && full.actions.some(a => a.by === 'bot'));
    const last = (await call('GET', `/rooms/${id}/replay?at=${full.total}`)).body;
    const watch = (await call('GET', `/rooms/${id}`)).body;
    assert.deepEqual(last.view.ranking, watch.view.ranking, '重算到最后一步，名次一模一样');
    const first = (await call('GET', `/rooms/${id}/replay?at=0`)).body;
    assert.equal(first.view.round, 1);
    assert.equal((await call('GET', `/rooms/${id}/replay?at=${full.total + 1}`)).status, 400);
    const {settlement} = (await call('GET', `/rooms/${id}/settlement`)).body;
    assert.equal(settlement.players.length, 2);
    assert.equal(settlement.players[0].place, 1);
    assert.equal(settlement.winner.name, settlement.players[0].name);
    const board = (await call('GET', '/leaderboard')).body;
    assert.equal(board.players.length, 2);
    assert.equal(board.boards.classic.length, 2);
    assert.equal(board.matches[0].roomId, id);
    assert.ok(board.players.find(p => p.name === 'P1' && p.kind === 'ai'));
  }, rooms);
  const again = new Rooms({dataDir});
  assert.equal(again.leaderboard().matches.length, 1, '换个进程排行榜还在');
  fs.rmSync(dataDir, {recursive: true, force: true});
});

test('回调：入座、开局、轮到 AI、终局都发一条，不带凭证；同一回合只叫一次', async () => {
  const events = [];
  const rooms = new Rooms({notifier: e => events.push(e)});
  await withServer(async ({call}) => {
    const created = await call('POST', '/rooms', {seats: 2, bots: ['steady'], botDelayMs: 0, maxRounds: 4, seed: 9, missesBeforeAfk: 2});
    assert.equal(created.body.room.missesBeforeAfk, 2);
    const id = created.body.room.id;
    const me = (await call('POST', `/rooms/${id}/join`, {name: 'P2'})).body;
    await playSeat(call, id, me);
    const kinds = events.map(e => e.event);
    assert.deepEqual(kinds.slice(0, 2), ['joined', 'started']);
    assert.equal(kinds.at(-1), 'finished');
    const waits = events.filter(e => e.event === 'waiting');
    assert.ok(waits.length >= 3 && waits.every(e => e.waitingFor === me.playerId && e.roomId === id));
    const keys = waits.map(e => `${e.round}`);
    assert.equal(new Set(keys).size, keys.length, '一回合只叫一次');
    assert.ok(!JSON.stringify(events).includes(me.token), '回调里没有座位凭证');
    assert.ok(!JSON.stringify(events).includes(created.body.hostToken), '回调里没有房主凭证');
    const fin = events.at(-1);
    assert.equal(fin.players.length, 2);
    assert.equal(fin.players.filter(p => p.won).length, 1);
  }, rooms);
  assert.throws(() => rooms.create({missesBeforeAfk: 9}), /missesBeforeAfk/);
  const r = rooms.create({seats: 2}).room;
  rooms.cancel(rooms.get(r.id), rooms.get(r.id).hostToken);
  assert.deepEqual(events.at(-1), {...events.at(-1), event: 'cancelled', reason: 'host'});
});

test('命令行：result / ranking / replay', async () => {
  await withServer(async ({base, call}) => {
    const made = await call('POST', '/rooms', {bots: ['steady', 'greedy'], seats: 2, botDelayMs: 0, maxRounds: 4});
    const id = made.body.room.id;
    for (let i = 0; i < 200; i++) {
      const look = await call('GET', `/rooms/${id}/watch?timeoutMs=2000`);
      if (look.body.room.status === 'finished') break;
    }
    const lines = [];
    const out = text => lines.push(text);
    await cli(['result', id, '--url', base], out);
    assert.match(lines.at(-1), /走满回合/);
    assert.match(lines.at(-1), /第1名/);
    await cli(['ranking', '--url', base], out);
    assert.match(lines.at(-1), /1\. \S+\(机器人\) {2}1\/1/);
    await cli(['replay', id, '--url', base], out);
    const total = Number(lines.at(-1).match(/共 (\d+) 步/)[1]);
    assert.ok(total > 0);
    await cli(['replay', id, '--at', '3', '--url', base], out);
    assert.match(lines.at(-1), new RegExp(`^第 3/${total} 步`));
  }, new Rooms());
});

test('one-click start can switch ports without disturbing the existing listener', async t => {
  const first = await startServer({port: 0});
  t.after(() => first.close());
  const port = first.address().port;
  await assert.rejects(startServer({port}), {code: 'EADDRINUSE'});
  const second = await startServer({port, fallbackPort: true});
  t.after(() => second.close());
  assert.notEqual(second.address().port, port);
  for (const server of [first, second]) {
    const base = 'http://127.0.0.1:' + server.address().port;
    assert.deepEqual(await (await fetch(base + '/health')).json(), {ok: true});
    assert.match(await (await fetch(base)).text(), /<title>雪湖地契<\/title>/);
  }
});

test('live speed belongs to the host of a running bot table and preserves replay', async () => {
  await withServer(async ({call, rooms}) => {
    const {body: {room, hostToken}} = await call('POST', '/rooms', {
      seats: 2, bots: ['steady', 'random'], maxRounds: 2, seed: 13, botDelayMs: 360,
    });
    const url = '/rooms/' + room.id;
    const speed = (speed, token = hostToken) => call('POST', url + '/speed', {hostToken: token, speed});
    assert.equal(room.botSpeed, 1);
    assert.equal((await speed(6, 'other')).status, 403);
    assert.equal((await speed(0)).status, 400);
    assert.equal((await speed(6)).body.botSpeed, 6);
    const timer = rooms.get(room.id).timer;
    await speed(6);
    assert.equal(rooms.get(room.id).timer, timer);
    assert.equal((await speed(1)).body.botSpeed, 1);
    await speed(6);
    let current = room;
    while (current.status === 'running') {
      const result = await call('GET', url + '/watch?after=' + current.step);
      current = result.body.room;
      assert.equal(current.botSpeed, 6);
    }
    assert.equal(current.status, 'finished');
    assert.equal((await speed(1)).status, 409);
    const {body: {total}} = await call('GET', url + '/replay');
    const {body: replay} = await call('GET', url + '/replay?at=' + total);
    assert.equal(replay.view.step, current.step);
    assert.deepEqual(replay.view.ranking, (await call('GET', url)).body.view.ranking);
  });
});

test('a mixed table cannot accelerate other players', async () => {
  await withServer(async ({call}) => {
    const {body: {room, hostToken}} = await call('POST', '/rooms', {seats: 2, bots: ['steady']});
    const url = '/rooms/' + room.id;
    await call('POST', url + '/join', {name: 'Guest', kind: 'human'});
    assert.equal((await call('POST', url + '/speed', {hostToken, speed: 6})).status, 409);
  });
});
