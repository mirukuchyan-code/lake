// 雪湖地契 · 房间服务。只用 Node 标准库；房间在内存里。合同见 ROOM_API.md。
// 规则全在 engine.mjs，这里只管座位、凭证、轮到谁、超时和长轮询。
import {createServer} from 'node:http';
import {randomBytes, timingSafeEqual} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {appendFileSync, mkdirSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {
  themeText, STARTER_ROLES, ROLE_IDS,
  applyAction, boardText, createGame, current, defaultAction, HOW_TO_PLAY, legalActions,
  phaseName, publicView, RuleError, BOARD, DISTRICTS, ITEMS, SEASONS, ROLES, SPIRITS, DEFAULT_ROUNDS, RULES_INFO, MODES, MAPS, RACE_GOAL, RACE_ROUNDS, LANES, FORKS, LANE_LEN, CENTER_NAME,
} from './engine.mjs';
import {Profiles, PRICES, ProfileError} from './profiles.mjs';
import {AISay, identity} from './aisay.mjs';
import {botAction, BOT_KINDS, BOT_NAMES} from './bots.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(HERE, '../../web/public/lake-deeds');
const MAX_BODY = 16 * 1024;
const NAME_MAX = 24;
const SAY_MAX = 200;
const WAIT_MAX_MS = 55_000;
const AFK_AFTER = 3;
const REPLAY_FORMAT = 'lake-deeds/1';
const HISTORY_KEEP = 2000;

class HttpError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}

const newToken = () => randomBytes(24).toString('hex');
const sameToken = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string' || Buffer.byteLength(a) !== Buffer.byteLength(b)) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
};
const intIn = (value, min, max, fallback, label) => {
  if (value === undefined || value === null) return fallback;
  if (!Number.isInteger(value) || value < min || value > max) throw new HttpError(400, `${label} 要是 ${min} 到 ${max} 的整数`);
  return value;
};
function rejectKey(value) {
  if (/ldp_[0-9a-f]{64}/i.test(String(value))) throw new HttpError(400, '请勿在公开字段中填写玩家钥匙');
}
const cleanText = (value, max, label) => {
  if (typeof value !== 'string' || !value.trim()) throw new HttpError(400, `${label} 不能为空`);
  rejectKey(value);
  const text = value.trim().replace(/\s+/g, ' ');
  if ([...text].length > max) throw new HttpError(400, `${label} 最多 ${max} 个字`);
  return text;
};

// 同一种机器人来了几个就编号：稳稳1、稳稳2。
function botName(bots, index) {
  const kind = bots[index];
  const same = bots.filter(b => b === kind).length;
  return same > 1 ? `${BOT_NAMES[kind]}${bots.slice(0, index + 1).filter(b => b === kind).length}` : BOT_NAMES[kind];
}

export class Rooms {
  /**
   * notifier：有事时收一条 {event, roomId, ...}（回调地址由 startServer 按环境变量接上）。
   * dataDir：打完的局把结算追加进 dataDir/history.jsonl，排行榜从这里算；不给就只记在内存里。
   */
  constructor({maxRooms = 32, lobbyTtlMs = 30 * 60_000, now = () => Date.now(), notifier = null, dataDir = null,
    wallet = 'snow', serviceKey, economy} = {}) {
    this.rooms = new Map();
    this.maxRooms = maxRooms;
    this.lobbyTtlMs = lobbyTtlMs;
    this.now = now;
    this.counter = 0;
    this.notifier = notifier;
    this.dataDir = dataDir;
    if (!['snow','aisay'].includes(wallet)) throw new Error('LAKE_DEEDS_WALLET 只支持 snow / aisay');
    this.aisay = wallet === 'aisay' ? new AISay(dataDir, serviceKey, now, economy) : null;
    this.profiles = this.aisay ?? new Profiles(dataDir);
    this.history = [];
    if (dataDir) {
      try {
        const lines = readFileSync(path.join(dataDir, 'history.jsonl'), 'utf8').split('\n');
        for (const [index, line] of lines.entries()) {
          if (!line.trim()) continue;
          try {
            const match = JSON.parse(line);
            if (!Array.isArray(match?.players)) throw new Error();
            this.history.push(match);
          } catch {
            console.error('雪湖地契：history.jsonl 记录损坏，跳过行', index + 1);
          }
        }
        this.history = this.history.slice(-HISTORY_KEEP);
      } catch (error) {
        if (error.code !== 'ENOENT') console.error('雪湖地契：history.jsonl 无法读取', error.code);
      }
    }
  }

  /** 回调：只带公开信息，不带任何凭证。发不出去不影响对局。 */
  emitEvent(room, event, extra = {}) {
    if (!this.notifier) return;
    try {
      this.notifier({event, roomId: room.id, status: room.status, step: room.game?.step ?? null, round: room.game?.round ?? null, at: this.now(), ...extra});
    } catch { /* 回调出错不影响对局 */ }
  }

  create(body = {}) {
    this.sweep();
    const bots = body.bots ?? [];
    if (!Array.isArray(bots) || bots.some(b => !BOT_KINDS.includes(b))) throw new HttpError(400, `bots 只能用 ${BOT_KINDS.join(' / ')}`);
    // 不写 seats：机器人之外留一个座给开房的人（全机器人桌要写 seats 等于机器人数）。
    const seats = intIn(body.seats, 2, 6, Math.min(6, Math.max(2, bots.length + 1)), 'seats');
    if (bots.length > seats) throw new HttpError(400, '机器人比座位还多');
    const room = {
      id: this.newId(), rewardId: newToken(), allRoles: body.allRoles === true,
      status: 'lobby',
      seed: body.seed === undefined ? randomBytes(4).readUInt32BE() : body.seed,
      map: body.map ?? 'fixed',
      mode: body.mode ?? 'classic',
      goal: intIn(body.goal, 1, 4, RACE_GOAL, 'goal'),
      broke: body.broke,
      maxRounds: intIn(body.maxRounds, 1, 200, body.mode === 'race' ? RACE_ROUNDS : DEFAULT_ROUNDS, 'maxRounds'),
      autoStart: body.autoStart !== false,
      aiTimeoutMs: intIn(body.aiTimeoutSec, 10, 900, 120, 'aiTimeoutSec') * 1000,
      humanTimeoutMs: intIn(body.humanTimeoutSec, 30, 3600, 600, 'humanTimeoutSec') * 1000,
      botSpeed: 1,
      botDelayMs: intIn(body.botDelayMs, 0, 5000, 900, 'botDelayMs'),
      missesBeforeAfk: intIn(body.missesBeforeAfk, 1, 5, AFK_AFTER, 'missesBeforeAfk'),
      actions: [], config: null, settlement: null, lastWaitKey: null, closeReason: null,
      hostToken: newToken(),
      seats: [],
      game: null,
      chat: [],
      requests: new Map(),
      waiters: new Set(),
      timer: null,
      deadlineAt: null,
      createdAt: this.now(), startedAt: null, closedAt: null, touchedAt: this.now(),
    };
    if (!MAPS.includes(room.map)) throw new HttpError(400, `map 只能是 ${MAPS.join(' / ')}`);
    if (!MODES.includes(room.mode)) throw new HttpError(400, `mode 只能是 ${MODES.join(' / ')}`);
    if (room.broke !== undefined && !['out', 'rest'].includes(room.broke)) throw new HttpError(400, 'broke 只能是 out / rest');
    if (typeof room.seed === 'string' && (room.seed.length < 1 || room.seed.length > 128)) throw new HttpError(400, 'seed 字符串 1 到 128 个字');
    if (typeof room.seed !== 'string' && !Number.isSafeInteger(room.seed)) throw new HttpError(400, 'seed 要是整数或字符串');
    rejectKey(room.seed);
    const firstBot = seats - bots.length;
    for (let i = 0; i < seats; i++) {
      const bot = i >= firstBot ? bots[i - firstBot] : null;
      room.seats.push({
        id: `p${i + 1}`,
        kind: bot ? 'bot' : 'open',
        name: bot ? botName(bots, i - firstBot) : null,
        bot, token: null, misses: 0, afk: false,
      });
    }
    this.rooms.set(room.id, room);
    if (room.autoStart && !room.seats.some(s => s.kind === 'open')) this.start(room, room.hostToken, false);
    return {room: this.summary(room), hostToken: room.hostToken};
  }

  newId() {
    for (;;) {
      const id = randomBytes(3).toString('hex');
      if (!this.rooms.has(id)) return id;
    }
  }

  sweep() {
    const now = this.now();
    for (const room of this.rooms.values()) {
      if (room.status === 'lobby' && now - room.touchedAt > this.lobbyTtlMs) this.close(room, 'cancelled', 'idle');
    }
    while (this.rooms.size >= this.maxRooms) {
      const closed = [...this.rooms.values()].filter(r => r.status === 'finished' || r.status === 'cancelled')
        .sort((a, b) => a.closedAt - b.closedAt)[0];
      if (!closed) throw new HttpError(503, '房间满了，等一局结束再开');
      this.rooms.delete(closed.id);
    }
  }

  get(id) {
    const room = this.rooms.get(id);
    if (!room) throw new HttpError(404, '没有这个房间');
    return room;
  }

  list(status) {
    return [...this.rooms.values()].filter(r => !status || r.status === status)
      .sort((a, b) => b.createdAt - a.createdAt).map(r => this.summary(r));
  }

  join(room, body = {}) {
    if (room.status !== 'lobby') throw new HttpError(409, '已经开局了，不能再入座');
    const kind = body.kind === 'human' ? 'human' : 'ai';
    const nameText = cleanText(body.name, NAME_MAX, 'name');
    if (room.seats.some(s => s.name === nameText)) throw new HttpError(409, `已经有人叫「${nameText}」了，换个名字`);
    const seat = body.playerId ? room.seats.find(s => s.id === body.playerId) : room.seats.find(s => s.kind === 'open');
    if (!seat) throw new HttpError(body.playerId ? 404 : 409, body.playerId ? '没有这个座位' : '座位坐满了');
    if (seat.kind !== 'open') throw new HttpError(409, '这个座位有人了');
    const {owner, household} = this.aisay ? identity(body)
      : {owner: body.playerKey === undefined ? null : this.profiles.identify(body.playerKey)};
    if (owner && room.seats.some(s => s.owner === owner)) throw new HttpError(409, '每个档案在一桌只能入座一次');
    Object.assign(seat, {owner, household, kind, name: nameText, token: newToken(), misses: 0, afk: false});
    room.touchedAt = this.now();
    const joined = {room: null, playerId: seat.id, token: seat.token};
    this.emitEvent(room, 'joined', {playerId: seat.id, name: seat.name, kind});
    if (room.autoStart && !room.seats.some(s => s.kind === 'open')) this.start(room, room.hostToken, false);
    else this.notify(room);
    joined.room = this.summary(room);
    return joined;
  }

  leave(room, body = {}) {
    if (room.status !== 'lobby') throw new HttpError(409, '开局后不能退座');
    const seat = this.seatFor(room, body.playerId, body.token);
    const name = seat.name;
    Object.assign(seat, {kind: 'open', name: null, token: null, owner: null, household: null});
    room.touchedAt = this.now();
    this.emitEvent(room, 'left', {playerId: seat.id, name});
    this.notify(room);
    return {room: this.summary(room)};
  }

  start(room, hostToken, dropEmpty) {
    if (!sameToken(hostToken, room.hostToken)) throw new HttpError(403, '只有房主能开局');
    if (room.status !== 'lobby') throw new HttpError(409, '这局已经开过了');
    if (room.seats.some(s => s.kind === 'open')) {
      if (!dropEmpty) throw new HttpError(409, '还有空座位，坐满再开，或者带 dropEmpty:true');
      room.seats = room.seats.filter(s => s.kind !== 'open');
    }
    if (room.seats.length < 2) throw new HttpError(409, '至少两个人才能开');
    try {
      const rolePools = Object.fromEntries(room.seats.map(s => [s.id,
        room.allRoles ? ROLE_IDS : s.owner ? this.profiles.owned(s.owner) : STARTER_ROLES]));
      room.game = createGame({rolePools, players: room.seats.map(s => ({id: s.id, name: s.name})), seed: room.seed, maxRounds: room.maxRounds, mode: room.mode, goal: room.goal, broke: room.broke, map: room.map});
    } catch (error) {
      if (error instanceof RuleError) throw new HttpError(400, error.message);
      throw error;
    }
    room.config = {roleOffers: room.game.roleOffers, allRoles: room.allRoles, players: room.seats.map(s => ({id: s.id, name: s.name, kind: s.kind, bot: s.bot || undefined})), seed: room.seed, maxRounds: room.maxRounds, mode: room.mode, goal: room.goal, broke: room.broke, map: room.map};
    room.status = 'running';
    room.startedAt = this.now();
    this.emitEvent(room, 'started', {players: room.config.players.map(p => ({id: p.id, name: p.name, kind: p.kind}))});
    room.botRandomState = (Number.isSafeInteger(room.seed) ? room.seed : room.seed.length * 7919) >>> 0;
    this.afterChange(room);
    return {room: this.summary(room)};
  }

  setSpeed(room, {hostToken, speed}) {
    if (!sameToken(hostToken, room.hostToken)) throw new HttpError(403, '只有房主能调速');
    if (room.status !== 'running' || !room.seats.every(s => s.kind === 'bot')) {
      throw new HttpError(409, '只能给进行中的全机器人桌调速');
    }
    if (![1, 6].includes(speed)) throw new HttpError(400, '速度可选 1 或 6');
    if (room.botSpeed !== speed) {
      room.botSpeed = speed;
      this.afterChange(room); // 取消当前定时器，按新速度等待同一步
    }
    return {botSpeed: room.botSpeed};
  }

  cancel(room, hostToken) {
    if (!sameToken(hostToken, room.hostToken)) throw new HttpError(403, '只有房主能解散');
    if (room.status === 'finished' || room.status === 'cancelled') throw new HttpError(409, '这局已经结束了');
    this.close(room, 'cancelled', 'host');
    return {ok: true, roomId: room.id, status: 'cancelled'};
  }

  close(room, status, reason = null) {
    if (room.status === 'finished' || room.status === 'cancelled') return;
    room.status = status;
    room.closedAt = this.now();
    room.deadlineAt = null;
    room.closeReason = reason;
    clearTimeout(room.timer);
    room.timer = null;
    if (status === 'finished') {
      room.settlement = this.buildSettlement(room);
      try {
        if (this.aisay) {
          // Only the authenticated settlement response contains account IDs.
          room.settlement.batchId = this.aisay.settle(room).batchId;
        } else {
          const awards = this.profiles.reward(room.rewardId, room.seats, room.game.ranking);
          for (const p of room.settlement.players) p.snowflakes = awards[p.id] ?? 0;
        }
      } catch {
        room.settlement.rewardError = this.aisay ? '金币发放清单写入失败，请人工核对' : '雪花存档写入失败，本局未发放';
        console.error(room.settlement.rewardError, room.id);
      }
      this.record(room.settlement);
      this.emitEvent(room, 'finished', {batchId: room.settlement.batchId, winner: room.settlement.winner, endReason: room.settlement.endReason,
        players: room.settlement.players.map(p => ({id: p.id, name: p.name, kind: p.kind, place: p.place, worth: p.worth, hearts: p.hearts, won: p.place === 1}))});
    } else {
      this.emitEvent(room, 'cancelled', {reason: reason ?? 'host'});
    }
    this.notify(room);
  }

  /** 一局的结算：名次、身家、章、奖章和每人的统计。 */
  buildSettlement(room) {
    const game = room.game;
    const seatOf = id => room.seats.find(s => s.id === id);
    const ranking = game.ranking || [];
    return {
      roomId: room.id, format: REPLAY_FORMAT, mode: room.mode, map: room.map, goal: room.mode === 'race' ? room.goal : null,
      endReason: game.log.at(-1)?.reason ?? null, rounds: game.round, maxRounds: room.maxRounds, steps: room.actions.length,
      winner: ranking[0] ? {id: ranking[0].id, name: ranking[0].name} : null,
      players: ranking.map(r => {
        const p = game.players.find(x => x.id === r.id);
        const seat = seatOf(r.id);
        return {id: r.id, name: r.name, kind: seat?.kind ?? 'ai', bot: seat?.bot || undefined, place: r.place, worth: r.worth, out: r.out,
          hearts: room.mode === 'race' ? (p?.hearts ?? 0) : undefined, role: p?.role ?? null, stats: p ? {...p.stats} : null};
      }),
      awards: game.awards || [],
      startedAt: room.startedAt, finishedAt: room.closedAt,
    };
  }

  record(settlement) {
    this.history.push(settlement);
    if (this.history.length > HISTORY_KEEP) this.history.splice(0, this.history.length - HISTORY_KEEP);
    if (!this.dataDir) return;
    try {
      mkdirSync(this.dataDir, {recursive: true});
      appendFileSync(path.join(this.dataDir, 'history.jsonl'), JSON.stringify(settlement) + '\n');
    } catch (error) {
      console.error('雪湖地契：结算写不进去', error.message);
    }
  }

  settlementOf(room) {
    if (room.status !== 'finished') throw new HttpError(409, '这局还没结束');
    return {settlement: room.settlement};
  }

  /**
   * 回放：规则是确定的（同一个种子、同一串动作，结果一样），所以只存开局设置和每一步动作。
   * 带 at 时从头重算到第 at 步，返回那时的公开局面，网页拿它一步步放。
   */
  replay(room, at = null) {
    if (!room.config) throw new HttpError(409, '还没开局，没有回放');
    const total = room.actions.length;
    const base = {format: REPLAY_FORMAT, roomId: room.id, status: room.status, config: {...room.config}, total, actions: room.actions};
    if (at === null) return {...base, settlement: room.settlement};
    if (!Number.isInteger(at) || at < 0 || at > total) throw new HttpError(400, `at 要是 0 到 ${total} 的整数`);
    const game = createGame({roleOffers: room.config.roleOffers, players: room.config.players.map(p => ({id: p.id, name: p.name})), seed: room.config.seed, maxRounds: room.config.maxRounds,
      mode: room.config.mode, goal: room.config.goal, broke: room.config.broke, map: room.config.map});
    for (const a of room.actions.slice(0, at)) applyAction(game, a.player, a.action);
    const {actions, ...rest} = base;
    return {...rest, at, action: room.actions[at - 1] ?? null, view: publicView(game)};
  }

  /** 排行榜：按名字和身份（真人 / AI / 机器人）合并，经典和抢亭分开排。 */
  leaderboard() {
    const boards = {classic: new Map(), race: new Map()};
    const all = new Map();
    const add = (map, match, p) => {
      const key = `${p.kind}:${p.name}`;
      const e = map.get(key) ?? {identity: key, name: p.name, kind: p.kind, games: 0, wins: 0, bestWorth: 0, totalWorth: 0, stamps: 0, lastPlayedAt: null};
      e.games += 1;
      if (p.place === 1) e.wins += 1;
      e.bestWorth = Math.max(e.bestWorth, p.worth || 0);
      e.totalWorth += p.worth || 0;
      e.stamps += p.hearts || 0;
      e.lastPlayedAt = Math.max(e.lastPlayedAt ?? 0, match.finishedAt ?? 0) || null;
      map.set(key, e);
    };
    for (const match of this.history) {
      for (const p of match.players || []) {
        add(all, match, p);
        add(boards[match.mode === 'race' ? 'race' : 'classic'], match, p);
      }
    }
    const order = list => [...list.values()].map(e => ({...e, avgWorth: Math.round(e.totalWorth / e.games)}))
      .sort((a, b) => b.wins - a.wins || b.wins / b.games - a.wins / a.games || b.bestWorth - a.bestWorth).slice(0, 50);
    return {
      players: order(all), boards: {classic: order(boards.classic), race: order(boards.race)},
      matches: this.history.slice(-30).reverse().map(m => ({roomId: m.roomId, mode: m.mode, map: m.map, winner: m.winner, endReason: m.endReason,
        rounds: m.rounds, players: (m.players || []).map(p => ({name: p.name, kind: p.kind, place: p.place})), finishedAt: m.finishedAt})),
    };
  }

  seatFor(room, playerId, token) {
    const seat = room.seats.find(s => s.id === playerId);
    if (!seat || !seat.token || !sameToken(token, seat.token)) throw new HttpError(403, '座位或凭证不对');
    return seat;
  }

  act(room, body = {}) {
    const seat = this.seatFor(room, body.playerId, body.token);
    const requestId = typeof body.requestId === 'string' ? body.requestId.slice(0, 80) : null;
    if (requestId && room.requests.has(`${seat.id}:${requestId}`)) return room.requests.get(`${seat.id}:${requestId}`);
    if (room.status !== 'running') throw new HttpError(409, room.status === 'lobby' ? '还没开局' : '这局已经结束了', {look: this.look(room, seat)});
    const game = room.game;
    if (body.basedOnStep !== undefined && body.basedOnStep !== game.step) {
      throw new HttpError(409, '局面已经变了，照下面的新局面重新挑', {stale: true, look: this.look(room, seat)});
    }
    if (current(game).id !== seat.id) throw new HttpError(409, `还没轮到你，现在是 ${current(game).name}`, {look: this.look(room, seat)});
    rejectKey(body.action);
    if (body.say != null && body.say !== '') cleanText(body.say, SAY_MAX, 'say');
    let events;
    const stepBefore = game.step;
    try {
      events = applyAction(game, seat.id, body.action);
    } catch (error) {
      if (error instanceof RuleError) throw new HttpError(400, error.message, {look: this.look(room, seat)});
      throw error;
    }
    room.actions.push({step: stepBefore, player: seat.id, action: String(body.action).trim(), by: 'seat'});
    seat.misses = 0;
    seat.afk = false;
    if (body.say !== undefined && body.say !== null && body.say !== '') this.addSay(room, seat, body.say);
    this.afterChange(room);
    const result = {ok: true, events: events.map(e => e.text), ...this.look(room, seat)};
    if (requestId) {
      room.requests.set(`${seat.id}:${requestId}`, result);
      if (room.requests.size > 200) room.requests.delete(room.requests.keys().next().value);
    }
    return result;
  }

  say(room, body = {}) {
    const seat = this.seatFor(room, body.playerId, body.token);
    this.addSay(room, seat, body.text);
    this.notify(room);
    return {ok: true, chat: room.chat.slice(-20)};
  }

  addSay(room, seat, text) {
    room.chat.push({player: seat.id, name: seat.name, text: cleanText(text, SAY_MAX, 'say'), step: room.game?.step ?? 0, at: this.now()});
    if (room.chat.length > 100) room.chat.splice(0, room.chat.length - 100);
  }

  /** 每次局面变了：终局收尾、给轮到的人设超时、机器人和挂机座位接着走、叫醒长轮询。 */
  afterChange(room) {
    clearTimeout(room.timer);
    room.timer = null;
    room.deadlineAt = null;
    const game = room.game;
    if (game.finished) {
      this.close(room, 'finished');
      return;
    }
    const seat = room.seats.find(s => s.id === current(game).id);
    if (seat.kind === 'bot' || seat.afk) {
      const delay = seat.kind === 'bot' ? room.botDelayMs / room.botSpeed : Math.min(room.botDelayMs, 300);
      const run = () => {
        room.timer = null;
        if (room.status !== 'running' || current(game).id !== seat.id) return;
        const action = botAction(game, seat.bot || 'steady', () => this.botRandom(room));
        const stepBefore = game.step;
        applyAction(game, seat.id, action);
        room.actions.push({step: stepBefore, player: seat.id, action, by: seat.kind === 'bot' ? 'bot' : 'afk'});
        this.afterChange(room);
      };
      if (delay === 0) queueMicrotask(run);
      else room.timer = setTimeout(run, delay);
    } else {
      const timeout = seat.kind === 'human' ? room.humanTimeoutMs : room.aiTimeoutMs;
      room.deadlineAt = this.now() + timeout;
      room.timer = setTimeout(() => {
        room.timer = null;
        if (room.status !== 'running' || current(game).id !== seat.id) return;
        seat.misses += 1;
        if (seat.misses >= room.missesBeforeAfk) seat.afk = true;
        const action = defaultAction(game);
        const stepBefore = game.step;
        applyAction(game, seat.id, action);
        room.actions.push({step: stepBefore, player: seat.id, action, by: 'timeout'});
        this.afterChange(room);
      }, timeout);
      // 换到一个真人或 AI 的新回合时发一次 waiting（同一回合里的后续步子不重复发）
      const key = `${seat.id}:${game.round}:${game.turn}`;
      if (room.lastWaitKey !== key) {
        room.lastWaitKey = key;
        this.emitEvent(room, 'waiting', {waitingFor: seat.id, name: seat.name, kind: seat.kind, phase: game.phase, deadlineAt: room.deadlineAt});
      }
    }
    this.notify(room);
  }

  botRandom(room) {
    let t = (room.botRandomState = (room.botRandomState + 0x9e3779b9) >>> 0);
    t = Math.imul(t ^ (t >>> 16), 0x85ebca6b);
    t = Math.imul(t ^ (t >>> 13), 0xc2b2ae35);
    return ((t ^ (t >>> 16)) >>> 0) / 4294967296;
  }

  notify(room) {
    for (const waiter of [...room.waiters]) waiter();
  }

  /** 长轮询：带座位时轮到自己、终局或超时返回；带 after 时局面走过那一步也返回。 */
  wait(room, {seat = null, after = null, timeoutMs = 25_000} = {}) {
    const ready = () => {
      if (room.status === 'finished') return 'finished';
      if (room.status === 'cancelled') return 'cancelled';
      if (seat && room.status === 'running' && current(room.game).id === seat.id) return 'your_turn';
      const step = room.game?.step ?? -1;
      if (after !== null && step > after) return 'step';
      return null;
    };
    const build = reason => ({reason, ...(seat ? this.look(room, seat) : this.watch(room))});
    const now = ready();
    if (now) return Promise.resolve(build(now));
    return new Promise(resolve => {
      const done = reason => {
        room.waiters.delete(check);
        clearTimeout(timer);
        resolve(build(reason));
      };
      const check = () => { const reason = ready(); if (reason) done(reason); };
      const timer = setTimeout(() => done('timeout'), Math.max(0, Math.min(timeoutMs, WAIT_MAX_MS)));
      room.waiters.add(check);
    });
  }

  summary(room) {
    const game = room.game;
    return {
      id: room.id, status: room.status, botSpeed: room.botSpeed, allRoles: room.allRoles, maxRounds: room.maxRounds, autoStart: room.autoStart, missesBeforeAfk: room.missesBeforeAfk, aiTimeoutSec: room.aiTimeoutMs / 1000,
      map: room.map, mode: room.mode, goal: room.mode === 'race' ? room.goal : null, broke: room.broke ?? (room.mode === 'race' ? 'rest' : 'out'),
      seats: room.seats.map(s => ({id: s.id, kind: s.kind, name: s.name, bot: s.bot || undefined, afk: s.afk || undefined})),
      openSeats: room.seats.filter(s => s.kind === 'open').map(s => ({id: s.id})),
      round: game?.round ?? null, step: game?.step ?? null, phase: game?.phase ?? null,
      waitingFor: room.status === 'running' ? current(game).id : null,
      deadlineAt: room.deadlineAt, winner: game?.ranking?.[0] ?? null,
      createdAt: room.createdAt, startedAt: room.startedAt, closedAt: room.closedAt,
    };
  }

  look(room, seat) {
    const game = room.game;
    const yourTurn = room.status === 'running' && current(game).id === seat.id;
    let hint;
    if (room.status === 'lobby') hint = `还在等人入座（空座 ${room.seats.filter(s => s.kind === 'open').length} 个），坐满自动开局。用 wait 等着。`;
    else if (room.status === 'cancelled') hint = '房间被解散了。';
    else if (room.status === 'finished') hint = `这局结束了：${game.ranking.map(r => `${r.place}. ${r.name}`).join('，')}`;
    else if (yourTurn) hint = themeText(game, `轮到你了（${phaseName(game.phase)}）。从 legal 里挑一个 action 原样发回 act。`);
    else hint = `还没轮到你，现在是 ${current(game).name}（${phaseName(game.phase)}）。用 wait 等着。`;
    return {
      room: this.summary(room), playerId: seat.id, name: seat.name, yourTurn, hint,
      step: game?.step ?? null,
      legal: yourTurn ? legalActions(game) : [],
      board: game ? boardText(game, seat.id) : null,
      howToPlay: themeText(game ?? {map: room.map}, HOW_TO_PLAY),
      chat: room.chat.slice(-8),
    };
  }

  watch(room) {
    return {room: this.summary(room), view: room.game ? publicView(room.game) : null, chat: room.chat.slice(-30)};
  }
}

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, '请求太大');
    chunks.push(chunk);
  }
  if (!size) return {};
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new HttpError(400, '请求要是 JSON 对象');
  }
}

function send(response, status, body) {
  const text = JSON.stringify(body);
  response.writeHead(status, {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store'});
  response.end(text);
}

const STATIC_TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png'};

export function createHandler(rooms = new Rooms()) {
  return async function handle(request, response) {
    try {
      const url = new URL(request.url, 'http://local');
      let route = url.pathname.replace(/^\/api\/lake-deeds(?=\/|$)/, '') || '/';
      const method = request.method;
      const seatToken = () => request.headers['x-seat-token'] || url.searchParams.get('token');
      if (method === 'GET' && (route === '/' || /^\/[\w-]+\.(html|js|css|webp)$/.test(route) || /^\/art\/(?:sakura\/)?[\w-]+\.(webp|png)$/.test(route))) {
        const file = route === '/' ? 'index.html' : route.slice(1);
        try {
          const data = await readFile(path.join(WEB_DIR, file));
          response.writeHead(200, {'content-type': STATIC_TYPES[path.extname(file)], 'cache-control': 'no-store'});
          return response.end(data);
        } catch {
          throw new HttpError(404, '没有这个文件');
        }
      }
      if (method === 'GET' && route === '/health') return send(response, 200, {ok: true});
      const ledger = rooms.aisay;
      if (method === 'GET' && route === '/board') {
        const currency = ledger
          ? {externalWallet:true, currencyName:'金币', currencyIcon:'🪙', prices:ledger.config.prices}
          : {externalWallet:false, currencyName:'雪花', currencyIcon:'❄️', prices:PRICES};
        return send(response, 200, {rules: RULES_INFO, lanes: LANES, forks: FORKS, laneLen: LANE_LEN, centerName: CENTER_NAME, board: BOARD, districts: DISTRICTS, items: ITEMS, seasons: SEASONS, roles: ROLES, starterRoles: STARTER_ROLES, ...currency, spirits: SPIRITS, bots: BOT_NAMES, howToPlay: HOW_TO_PLAY});
      }
      if (method === 'GET' && route === '/leaderboard') return send(response, 200, rooms.leaderboard());
      const auth = request.headers.authorization;
      if (ledger && route.startsWith('/aisay/')) {
        ledger.authorize(auth);
        if (method === 'POST' && route === '/aisay/orders') return send(response, 200, ledger.quote(await readBody(request)));
        if (method === 'POST' && route === '/aisay/confirm') return send(response, 200, ledger.confirm(await readBody(request)));
        const batch = route.match(/^\/aisay\/settlements\/([0-9a-f]{48})$/);
        if (method === 'GET' && batch) return send(response, 200, ledger.settlement(batch[1]));
        throw new HttpError(404, '没有这个接口');
      }
      if (method === 'POST' && ledger) {
        if (['/profile','/draw','/buy'].includes(route)) throw new HttpError(409, '当前使用平台金币');
        if (route === '/collection') {
          ledger.authorize(auth);
          const {owner} = identity(await readBody(request));
          return send(response, 200, {owned:ledger.owned(owner)});
        }
        if (route === '/rooms') ledger.authorize(auth);
      }
      if (method === 'POST' && !ledger) {
        if (route === '/profile') {
          await readBody(request);
          return send(response, 201, rooms.profiles.create());
        }
        if (route === '/collection') return send(response, 200, rooms.profiles.collection((await readBody(request)).playerKey));
        if (route === '/draw' || route === '/buy') return send(response, 200, rooms.profiles.spend(route.slice(1), await readBody(request)));
      }
      if (route === '/rooms') {
        if (method === 'GET') return send(response, 200, {rooms: rooms.list(url.searchParams.get('status'))});
        if (method === 'POST') return send(response, 201, rooms.create(await readBody(request)));
      }
      const match = route.match(/^\/rooms\/([0-9a-f]{6})(?:\/([a-z]+))?$/);
      if (!match) throw new HttpError(404, '没有这个接口');
      const room = rooms.get(match[1]);
      const verb = match[2] || '';
      if (method === 'GET') {
        if (verb === '') return send(response, 200, rooms.watch(room));
        if (verb === 'settlement') {
          const result = rooms.settlementOf(room);
          if (ledger && auth) {
            ledger.authorize(auth);
            if (result.settlement.batchId) result.payout = ledger.settlement(result.settlement.batchId);
          }
          return send(response, 200, result);
        }
        if (verb === 'replay') {
          const at = url.searchParams.has('at') ? Number(url.searchParams.get('at')) : null;
          return send(response, 200, rooms.replay(room, at));
        }
        if (verb === 'look' || verb === 'wait') {
          const seat = rooms.seatFor(room, url.searchParams.get('as'), seatToken());
          if (verb === 'look') return send(response, 200, rooms.look(room, seat));
          const after = url.searchParams.has('after') ? Number(url.searchParams.get('after')) : null;
          const timeoutMs = url.searchParams.has('timeoutMs') ? Number(url.searchParams.get('timeoutMs')) || 0 : 25_000;
          return send(response, 200, await rooms.wait(room, {seat, after: Number.isFinite(after) ? after : null, timeoutMs}));
        }
        if (verb === 'watch') {
          const after = url.searchParams.has('after') ? Number(url.searchParams.get('after')) : null;
          const timeoutMs = url.searchParams.has('timeoutMs') ? Number(url.searchParams.get('timeoutMs')) || 0 : 25_000;
          if (after === null) return send(response, 200, {reason: 'now', ...rooms.watch(room)});
          return send(response, 200, await rooms.wait(room, {after: Number.isFinite(after) ? after : -1, timeoutMs}));
        }
      }
      if (method === 'POST') {
        if (ledger && verb === 'join') ledger.authorize(auth);
        const body = await readBody(request);
        if (verb === 'join') return send(response, 200, rooms.join(room, body));
        if (verb === 'leave') return send(response, 200, rooms.leave(room, body));
        if (verb === 'start') return send(response, 200, rooms.start(room, body.hostToken, body.dropEmpty === true));
        if (verb === 'speed') return send(response, 200, rooms.setSpeed(room, body));
        if (verb === 'cancel') return send(response, 200, rooms.cancel(room, body.hostToken));
        if (verb === 'act') return send(response, 200, rooms.act(room, body));
        if (verb === 'say') return send(response, 200, rooms.say(room, body));
      }
      throw new HttpError(404, '没有这个接口');
    } catch (error) {
      if (error instanceof HttpError || error instanceof ProfileError) return send(response, error.status, {error: error.message, ...error.extra});
      console.error('雪湖地契：房间服务出错', error.code ?? error.name);
      return send(response, 500, {error: '房间服务出错了'});
    }
  };
}

export function startServer({host = '127.0.0.1', port = 8793, rooms = new Rooms(), fallbackPort = false} = {}) {
  const server = createServer({requestTimeout: 70_000, headersTimeout: 10_000}, createHandler(rooms));
  server.rooms = rooms;
  // Keep a stable browser origin when the default port is busy on every launch.
  return new Promise((resolve, reject) => {
    let candidate = port;
    function onError(error) {
      if (!fallbackPort || error.code !== 'EADDRINUSE' || !candidate) {
        reject(error);
        return;
      }
      candidate = candidate < Math.min(port + 10, 65535) ? candidate + 1 : 0;
      server.listen(candidate, host);
    }
    server.on('error', onError);
    server.once('listening', () => {
      server.off('error', onError);
      resolve(server);
    });
    server.listen(candidate, host);
  });
}

/** 回调：LAKE_DEEDS_NOTIFY_URL 有值就把事件 POST 过去，可用 LAKE_DEEDS_NOTIFY_TOKEN 设置请求头。不重试。 */
export function webhookNotifier(url, token, fetchImpl = fetch) {
  if (!url) return null;
  return event => {
    const headers = {'content-type': 'application/json'};
    if (token) headers.authorization = `Bearer ${token}`;
    fetchImpl(url, {method: 'POST', headers, body: JSON.stringify(event), signal: AbortSignal.timeout(5000)}).catch(() => {});
  };
}

/** 从环境变量读房间服务设置。 */
export function roomsFromEnv(env = process.env) {
  const num = (value, min, max, fallback) => {
    const n = Number(value);
    return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
  };
  return new Rooms({
    wallet: env.LAKE_DEEDS_WALLET,
    serviceKey: env.LAKE_DEEDS_AISAY_KEY,
    maxRooms: num(env.LAKE_DEEDS_MAX_ROOMS, 2, 128, 32),
    lobbyTtlMs: num(env.LAKE_DEEDS_LOBBY_TTL_MINUTES, 1, 24 * 60, 30) * 60_000,
    notifier: webhookNotifier(env.LAKE_DEEDS_NOTIFY_URL, env.LAKE_DEEDS_NOTIFY_TOKEN),
    dataDir: env.LAKE_DEEDS_DATA_DIR || path.resolve(HERE, '../../data/lake-deeds'),
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const args = process.argv.slice(2);
  const option = (flag, fallback) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : fallback; };
  const port = Number(option('--port', 8793));
  const server = await startServer({host: option('--host', '127.0.0.1'), port, rooms: roomsFromEnv(), fallbackPort: true});
  const address = server.address();
  if (port && port !== address.port) console.log(`端口 ${port} 已占用，改用 ${address.port}。`);
  const host = address.family === 'IPv6' ? `[${address.address}]` : address.address;
  console.log(`雪湖地契 · 浏览器打开 http://${host}:${address.port}/`);
  console.log('按 Ctrl+C 停止服务。');
  const stop = () => server.close(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
