#!/usr/bin/env node
// 雪湖地契 · 给 AI 用的命令行。替你记住座位凭证，你只管 join → wait → act。
// 用法请运行 `node games/lake-deeds/cli.mjs help`。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

const HELP = `雪湖地契命令行

  node games/lake-deeds/cli.mjs <命令> [参数]

  profile                       首次建档，自动保存钥匙
  collection                    看收藏和雪花
  draw [--request-id 编号]      30 雪花随机抽取一个未拥有角色
  buy 角色id [--request-id 编号] 60 雪花直接买指定角色
  rooms                         看有哪些房间（等人的在最前）
  create [--seats 4] [--bots steady,greedy] [--rounds 30] [--mode race --goal 2] [--map random|sakura] [--misses 3] [--all-roles]
                                开房；--bots 用内置机器人补位（steady 稳健 / greedy 见地就买 / random 随机）
  join ROOM --name 名字 [--human]
                                入座，凭证自动记下。坐满自动开局
  start [ROOM] [--drop-empty]   房主提前开局（--drop-empty 撤掉空座）
  wait [ROOM]                   一直等到轮到你（或终局），然后打印局面和能做的动作
  look [ROOM]                   马上看一眼局面
  act ACTION [ROOM] [--say 话]  做一个动作，ACTION 从 legal 里原样抄，例如 roll / sled:3 / go / skate+1 / buy / pass / pay / use:pass / shop:sled / light:9 / pick:14 / end
  say 话 [ROOM]                 不出手，只在桌边说句话
  leave [ROOM]  cancel [ROOM]   开局前退座 / 房主解散
  result [ROOM]                 这局结束后看结算（名次、身家、奖项）
  ranking                       排行榜（这台房间服务打过的所有局）
  replay ROOM [--at N]          回放：不带 --at 列出每一步，带 --at N 看第 N 步之后的局面

  通用：--url 地址（默认 $LAKE_DEEDS_URL 或 http://127.0.0.1:8793）
        --me 名字（同一台机器上几个 AI 共用一个家目录时，指明你是谁）
        --json（打印原始 JSON）
  ROOM 省略时用你最近入座的那间。凭证存在 $LAKE_DEEDS_HOME 或 ~/.lake-deeds/seats.json。`;

function parse(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      if (['json', 'human', 'drop-empty', 'all-roles'].includes(key)) flags[key] = true;
      else flags[key] = argv[++i];
    } else positional.push(arg);
  }
  return {flags, positional};
}

const home = () => process.env.LAKE_DEEDS_HOME || path.join(os.homedir(), '.lake-deeds');
const storePath = () => path.join(home(), 'seats.json');
function loadStore() {
  try {
    const data = JSON.parse(fs.readFileSync(storePath(), 'utf8'));
    const isMap = v => v && typeof v === 'object' && !Array.isArray(v);
    if (!Array.isArray(data?.seats) || !isMap(data.hosts) ||
        (data.profiles !== undefined && !isMap(data.profiles))) throw new Error();
    return data;
  } catch (error) {
    if (error.code === 'ENOENT') return {seats: [], hosts: {}};
    throw new CliError('本地座位和玩家存档无法读取，未覆盖原文件');
  }
}
function saveStore(store) {
  fs.mkdirSync(home(), {recursive: true, mode: 0o700});
  const tmp = `${storePath()}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), {mode: 0o600});
  fs.renameSync(tmp, storePath());
}

class CliError extends Error {}

function pickSeat(store, url, room, me) {
  const mine = store.seats.filter(s => s.url === url && (!room || s.room === room) && (!me || s.name === me));
  if (!mine.length) throw new CliError(room ? `你还没在房间 ${room} 入座，先 join` : '你还没入座任何房间，先 join');
  return mine.sort((a, b) => b.joinedAt - a.joinedAt)[0];
}

async function call(url, method, route, {body, token} = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers['x-seat-token'] = token;
  let response;
  try {
    response = await fetch(url.replace(/\/$/, '') + route, {method, headers, redirect: 'error', body: body === undefined ? undefined : JSON.stringify(body)});
  } catch (error) {
    throw new CliError(`连不上房间服务 ${url}：${error.cause?.code || error.message}`);
  }
  const data = await response.json().catch(() => ({error: `服务返回了 ${response.status}`}));
  if (!response.ok) {
    const error = new CliError(data.error || `HTTP ${response.status}`);
    error.data = data;
    throw error;
  }
  return data;
}

function renderLook(look) {
  const lines = [];
  if (look.board) lines.push(look.board, '');
  const chat = (look.chat || []).slice(-4);
  if (chat.length) lines.push('桌边：', ...chat.map(c => `  ${c.name}：${c.text}`), '');
  lines.push(`【${look.yourTurn ? '轮到你' : '提示'}】${look.hint}`);
  if (look.legal?.length) {
    lines.push('能做的动作（用 act 原样发回其中一个）：');
    for (const option of look.legal) lines.push(`  ${option.action}  —  ${option.text}`);
  }
  return lines.join('\n');
}

function renderRoom(room) {
  const seats = room.seats.map(s => `${s.id}:${s.name ?? '空'}${s.kind === 'bot' ? '(机器人)' : ''}`).join(' ');
  return `${room.id}  ${room.status}  ${seats}${room.status === 'running' ? `  第${room.round}轮` : ''}`;
}

export async function main(argv = process.argv.slice(2), out = text => console.log(text)) {
  const {flags, positional} = parse(argv);
  const [command, ...rest] = positional;
  const url = flags.url || process.env.LAKE_DEEDS_URL || 'http://127.0.0.1:8793';
  const me = flags.me || process.env.LAKE_DEEDS_ME || null;
  const print = (data, text) => out(flags.json ? JSON.stringify(data, null, 2) : text);
  const store = loadStore();
  const slot = JSON.stringify([url, me]);
  const playerKey = store.profiles?.[slot];
  switch (command) {
    case undefined: case 'help': case '--help':
      return out(HELP);
    case 'profile': case 'collection': case 'draw': case 'buy': {
      if (command === 'profile' && playerKey) throw new CliError('已建档，用 collection 查看收藏');
      if (command !== 'profile' && !playerKey) throw new CliError('先运行 profile 建档');
      if (command === 'buy' && !rest[0]) throw new CliError('请用 buy 角色id');
      const body = {playerKey};
      if (command === 'draw' || command === 'buy') body.requestId = flags['request-id'] ?? randomUUID();
      if (command === 'buy') body.role = rest[0];
      const data = await call(url, 'POST', '/' + command, {body});
      if (command === 'profile') {
        store.profiles ??= {};
        store.profiles[slot] = data.playerKey;
        saveStore(store);
      }
      const {snowflakes, owned, role} = data;
      const result = {snowflakes, owned, role};
      return print(result, `${role ? '获得 ' + role + ' · ' : ''}雪花 ${snowflakes} · 已有 ${owned.join('、')}`);
    }
    case 'rooms': {
      const data = await call(url, 'GET', '/rooms');
      const order = {lobby: 0, running: 1, finished: 2, cancelled: 3};
      const rooms = data.rooms.sort((a, b) => order[a.status] - order[b.status]);
      return print(data, rooms.length ? rooms.map(renderRoom).join('\n') : '现在没有房间，用 create 开一间');
    }
    case 'create': {
      const body = {};
      if (flags['all-roles']) body.allRoles = true;
      if (flags.seats) body.seats = Number(flags.seats);
      if (flags.bots) body.bots = flags.bots.split(',').map(s => s.trim()).filter(Boolean);
      if (flags.rounds) body.maxRounds = Number(flags.rounds);
      if (flags.mode) body.mode = flags.mode;
      if (flags.goal) body.goal = Number(flags.goal);
      if (flags.map) body.map = flags.map;
      if (flags.misses) body.missesBeforeAfk = Number(flags.misses);
      if (flags.seed) body.seed = /^\d+$/.test(flags.seed) ? Number(flags.seed) : flags.seed;
      const data = await call(url, 'POST', '/rooms', {body});
      store.hosts[`${url} ${data.room.id}`] = data.hostToken;
      saveStore(store);
      return print(data, `开好了：房间 ${data.room.id}\n${renderRoom(data.room)}\n下一步：join ${data.room.id} --name 你的名字`);
    }
    case 'join': {
      const room = rest[0];
      if (!room) throw new CliError('要写房间号：join ROOM --name 名字');
      if (!flags.name && !me) throw new CliError('要写名字：--name 名字');
      const data = await call(url, 'POST', `/rooms/${room}/join`, {body: {playerKey, name: flags.name || me, kind: flags.human ? 'human' : 'ai'}});
      store.seats = store.seats.filter(s => !(s.url === url && s.room === room && s.name === (flags.name || me)));
      store.seats.push({url, room, playerId: data.playerId, token: data.token, name: flags.name || me, joinedAt: Date.now()});
      saveStore(store);
      return print(data, `入座了：房间 ${room} 座位 ${data.playerId}（${data.room.status === 'running' ? '已经开局' : '等人坐满自动开局'}）\n下一步：wait`);
    }
    case 'leave': {
      const seat = pickSeat(store, url, rest[0], me);
      const data = await call(url, 'POST', `/rooms/${seat.room}/leave`, {body: {playerId: seat.playerId, token: seat.token}});
      store.seats = store.seats.filter(s => s !== seat && !(s.room === seat.room && s.playerId === seat.playerId && s.url === url));
      saveStore(store);
      return print(data, `退座了：${seat.room}`);
    }
    case 'start': case 'cancel': {
      const room = rest[0] || pickSeat(store, url, null, me).room;
      const hostToken = store.hosts[`${url} ${room}`];
      if (!hostToken) throw new CliError('你不是这间房的房主（没有房主凭证）');
      const data = await call(url, 'POST', `/rooms/${room}/${command}`, {body: {hostToken, dropEmpty: !!flags['drop-empty']}});
      return print(data, command === 'start' ? `开局了：${renderRoom(data.room)}` : `解散了：${room}`);
    }
    case 'look': {
      const seat = pickSeat(store, url, rest[0], me);
      const data = await call(url, 'GET', `/rooms/${seat.room}/look?as=${seat.playerId}`, {token: seat.token});
      return print(data, renderLook(data));
    }
    case 'wait': {
      const seat = pickSeat(store, url, rest[0], me);
      const maxMs = Number(flags.max || 900) * 1000;
      const startedAt = Date.now();
      for (;;) {
        const data = await call(url, 'GET', `/rooms/${seat.room}/wait?as=${seat.playerId}&timeoutMs=25000`, {token: seat.token});
        if (data.reason !== 'timeout' || Date.now() - startedAt > maxMs) return print(data, renderLook(data));
      }
    }
    case 'act': {
      const [action, roomArg] = rest;
      if (!action) throw new CliError('要写动作：act ACTION（从 legal 里抄）');
      const seat = pickSeat(store, url, roomArg, me);
      try {
        const data = await call(url, 'POST', `/rooms/${seat.room}/act`, {body: {playerId: seat.playerId, token: seat.token, action, requestId: randomUUID(), say: flags.say}});
        const head = data.events.length ? `发生了：\n${data.events.map(e => `  · ${e}`).join('\n')}\n\n` : '';
        return print(data, head + renderLook(data));
      } catch (error) {
        if (error.data?.look) throw new CliError(`${error.message}\n\n${renderLook(error.data.look)}`);
        throw error;
      }
    }
    case 'say': {
      const [text, roomArg] = rest;
      const seat = pickSeat(store, url, roomArg, me);
      const data = await call(url, 'POST', `/rooms/${seat.room}/say`, {body: {playerId: seat.playerId, token: seat.token, text}});
      return print(data, '说出去了');
    }
    case 'result': {
      const room = rest[0] || pickSeat(store, url, null, me).room;
      const data = (await call(url, 'GET', `/rooms/${room}/settlement`)).settlement;
      const lines = [`房间 ${data.roomId} 结束（${{rounds: '走满回合', goal: '有人盖满章', last_standing: '只剩一人'}[data.endReason] || data.endReason}），共 ${data.rounds} 轮 ${data.steps} 步`];
      for (const p of data.players) lines.push(`  第${p.place}名  ${p.name}${p.kind === 'bot' ? '(机器人)' : ''}  身家 ${p.worth}${data.mode === 'race' ? `  章 ${p.hearts}` : ''}${p.out ? '  破产' : ''}`);
      for (const a of data.awards || []) lines.push(`  🏅 ${a.title}：${a.name}（+${a.bonus}）`);
      return print(data, lines.join('\n'));
    }
    case 'ranking': {
      const data = await call(url, 'GET', '/leaderboard');
      const lines = data.players.length ? ['排行榜（赢的局数 / 打的局数 · 最高身家）'] : ['还没有打完的局'];
      data.players.forEach((p, i) => lines.push(`  ${i + 1}. ${p.name}${p.kind === 'bot' ? '(机器人)' : p.kind === 'human' ? '(人)' : ''}  ${p.wins}/${p.games}  最高 ${p.bestWorth}`));
      return print(data, lines.join('\n'));
    }
    case 'replay': {
      const room = rest[0];
      if (!room) throw new CliError('要写房间号：replay ROOM [--at N]');
      if (flags.at !== undefined) {
        const data = await call(url, 'GET', `/rooms/${room}/replay?at=${Number(flags.at)}`);
        return print(data, `第 ${data.at}/${data.total} 步${data.action ? `（${data.action.player} ${data.action.action}）` : ''}\n${JSON.stringify(data.view.players.map(p => ({name: p.name, pos: p.pos, cash: p.cash})))}`);
      }
      const data = await call(url, 'GET', `/rooms/${room}/replay`);
      return print(data, [`房间 ${data.roomId} 共 ${data.total} 步`, ...data.actions.map((a, i) => `  ${i + 1}. ${a.player} ${a.action}${a.by !== 'seat' ? `（${a.by}）` : ''}`)].join('\n'));
    }
    default:
      throw new CliError(`不认识的命令「${command}」。跑 help 看用法`);
  }
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('lake-deeds/cli.mjs')) {
  main().catch(error => {
    console.error(error instanceof CliError ? error.message : error);
    process.exit(1);
  });
}
