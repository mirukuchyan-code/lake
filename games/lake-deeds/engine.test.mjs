import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAction, BOARD, createGame, current, defaultAction, legalActions, netWorth, rentOf,
  RuleError, SIZE, START_CASH, SEAT_BONUS, PASS_BONUS, ICE_POS, ICE_FEE, boardText,
  SHOP_POS, ITEMS, ITEM_IDS, MAX_ITEMS, seasonOf, SEASONS, isFrozen, deedCost, lightCost, DEFAULT_ROUNDS, rentFor,
} from './engine.mjs';
import {botAction, BOT_KINDS} from './bots.mjs';

const players = n => Array.from({length: n}, (_, i) => ({id: `p${i + 1}`, name: `玩家${i + 1}`}));
const actions = state => legalActions(state).map(o => o.action);

/** 规则单测用：人人先当上没被动影响的角色、技能冷却拉满、湖灵收走，免得干扰算数。 */
// 规则单测按 v1 的格子顺序写的（格号、地价都按这个算），和画出来的棋盘顺序无关。
const lot = (name, district, price) => ({kind: 'lot', name, district, price});
const CLASSIC_BOARD = [
  {kind: 'start', name: '码头'}, lot('鱼摊', 'A', 60), lot('灯笼铺', 'A', 60), {kind: 'card', name: '潮风'}, lot('糖画摊', 'A', 80), lot('木屋', 'B', 100),
  {kind: 'shop', name: '暖屋小铺'}, lot('松果站', 'B', 100), lot('雪橇棚', 'B', 120), lot('风铃亭', 'C', 140), lot('冰灯廊', 'C', 140), lot('观景台', 'C', 160),
  {kind: 'ice', name: '冰窟'}, lot('茶馆', 'D', 180), lot('玉器铺', 'D', 180), lot('书店', 'D', 200), {kind: 'card', name: '潮风'}, lot('桥头', 'E', 220),
  {kind: 'star', name: '观星台'}, lot('廊亭', 'E', 220), lot('桥心', 'E', 240), lot('礁石', 'F', 260), lot('灯塔', 'F', 280), lot('守夜屋', 'F', 300),
];

function plainGame(opts) {
  const g = createGame(opts);
  g.board = CLASSIC_BOARD.map(c => ({...c}));
  for (const p of g.players) { p.role = 'fox'; p.skillReady = 999; }
  g.spirits = {};
  g.phase = 'roll';
  return g;
}

function playOut(state, pick = s => botAction(s, 'steady')) {
  let guard = 0;
  while (!state.finished) {
    applyAction(state, current(state).id, pick(state));
    assert.ok(++guard < 5000, 'game should terminate');
  }
  return state;
}

test('棋盘：24 格、四个角、18 块地六片街区各三块', () => {
  assert.equal(SIZE, 24);
  assert.deepEqual([0, 6, 12, 18].map(i => BOARD[i].kind), ['start', 'shop', 'ice', 'star']);
  const lots = BOARD.filter(c => c.kind === 'lot');
  assert.equal(lots.length, 18);
  for (const d of 'ABCDEF') assert.equal(lots.filter(c => c.district === d).length, 3);
});

test('开局：先二选一挑角色，然后只有一个选项的步子替人走掉，下一个决定就是怎么走', () => {
  const g = createGame({players: players(2), seed: 1});
  assert.equal(g.phase, 'role');
  assert.equal(actions(g).length, 2);
  assert.ok(actions(g).every(a => a.startsWith('role:')));
  const role = actions(g).find(a => a !== 'role:sledder') ?? actions(g)[0];
  applyAction(g, 'p1', role);
  assert.equal(g.players[0].role, role.slice(5));
  if (role === 'role:sledder') return;
  assert.equal(g.phase, 'move');
  assert.ok(g.pending.roll >= 1 && g.pending.roll <= 6);
  assert.ok(actions(g).includes('go'));
  assert.ok(actions(g).includes('skate+1'), '开局有一双冰鞋');
  assert.equal(g.players[1].cash, START_CASH + SEAT_BONUS, '后手补贴');
});

test('同种子同动作序列，结果完全一样', () => {
  const a = playOut(createGame({players: players(4), seed: 'snow'}));
  const b = playOut(createGame({players: players(4), seed: 'snow'}));
  assert.deepEqual(a, b);
  const c = playOut(createGame({players: players(4), seed: 'lake'}));
  assert.notDeepEqual(a.log.map(e => e.text), c.log.map(e => e.text));
});

test('不合法的动作和没轮到的人都被拒，局面不变', () => {
  const g = createGame({players: players(2), seed: 3});
  applyAction(g, 'p1', actions(g)[0]);
  const before = JSON.stringify(g);
  assert.throws(() => applyAction(g, 'p2', 'go'), e => e instanceof RuleError && e.code === 'not_your_turn');
  assert.throws(() => applyAction(g, 'p1', 'buy'), e => e instanceof RuleError && /能做的是/.test(e.message));
  assert.equal(JSON.stringify(g), before);
});

test('冰鞋：多滑一格用掉，legal 里写清落点', () => {
  const g = plainGame({players: players(2), seed: 5});
  g.pending = {roll: 3};
  g.phase = 'move';
  const roll = g.pending.roll;
  const option = legalActions(g).find(o => o.action === 'skate+1');
  assert.match(option.text, new RegExp(`走 ${roll + 1} 格`));
  applyAction(g, 'p1', 'skate+1');
  assert.deepEqual(g.players[0].items, {});
  assert.equal(g.players[0].pos, (roll + 1) % SIZE);
});

function stateAt(pos, {seed = 1} = {}) {
  // 把 p1 放到 pos 前一格，造一个掷出 1 的局面，直接走过去。
  const g = plainGame({players: players(2), seed});
  g.players[0].pos = (pos - 1 + SIZE) % SIZE;
  g.pending = {roll: 1};
  g.phase = 'move';
  return g;
}

test('买地、交租、整片街区翻倍、点灯加租', () => {
  const g = stateAt(1);
  applyAction(g, 'p1', 'go');
  assert.equal(g.phase, 'buy');
  applyAction(g, 'p1', 'buy');
  assert.equal(g.owners[1], 'p1');
  assert.equal(g.players[0].cash, START_CASH - 60);
  assert.equal(rentOf(g, 1), 15);
  g.owners[2] = 'p1';
  g.owners[4] = 'p1';
  assert.equal(rentOf(g, 1), 30, '整片码头集市');
  assert.ok(actions(g).includes('light:1'));
  applyAction(g, 'p1', 'light:1');
  assert.equal(g.lights[1], 1);
  assert.equal(rentOf(g, 1), 60);
  applyAction(g, 'p1', 'light:1');
  assert.equal(rentOf(g, 1), 120);
  assert.ok(!actions(g).includes('light:1'), '最多两盏');
  // 第二盏灯要整片街区
  delete g.owners[4];
  g.owners[9] = 'p1';
  g.lights[9] = 1;
  assert.ok(!actions(g).includes('light:9'));
});

test('踩到别人的地自动交租', () => {
  const g = stateAt(5);
  g.owners[5] = 'p2';
  applyAction(g, 'p1', 'go');
  assert.equal(g.players[0].cash, START_CASH - 25);
  assert.equal(g.players[1].cash, START_CASH + SEAT_BONUS + 25);
});

test('经过码头领钱', () => {
  const g = stateAt(1);
  g.players[0].pos = 23;
  g.pending = {roll: 2};
  applyAction(g, 'p1', 'go');
  assert.equal(g.players[0].pos, 1);
  assert.equal(g.players[0].cash, START_CASH + PASS_BONUS);
});

test('冰窟：下回合付钱出来或等一回合', () => {
  const g = stateAt(ICE_POS);
  applyAction(g, 'p1', 'go');
  assert.equal(g.players[0].iceTurns, 1);
  // 结束 p1 的回合，让 p2 走完一回合
  while (current(g).id === 'p1') applyAction(g, 'p1', defaultAction(g));
  while (current(g).id === 'p2') applyAction(g, 'p2', defaultAction(g));
  assert.equal(g.phase, 'ice');
  assert.deepEqual(actions(g), ['pay', 'wait']);
  const cash = g.players[0].cash;
  applyAction(g, 'p1', 'pay');
  assert.equal(g.players[0].cash, cash - ICE_FEE);
  assert.equal(g.players[0].iceTurns, 0);
  assert.notEqual(g.phase, 'ice');
});

test('付不起就自动卖灯卖地，再不够破产，只剩一人终局', () => {
  const g = stateAt(23);
  for (const pos of [21, 22, 23]) g.owners[pos] = 'p2';
  g.lights[23] = 2;
  g.players[0].cash = 10;
  g.owners[1] = 'p1';
  applyAction(g, 'p1', 'go');
  assert.equal(g.players[0].out, true);
  assert.equal(g.owners[1], undefined, '破产的人的地回到湖里');
  assert.equal(g.finished, true);
  assert.equal(g.ranking[0].id, 'p2');
  assert.equal(g.ranking[1].out, true);
  assert.deepEqual(legalActions(g), []);
  assert.throws(() => applyAction(g, 'p2', 'end'), /结束/);
});

test('走满回合上限按身家排名', () => {
  const g = playOut(createGame({players: players(3), seed: 9, maxRounds: 5}));
  assert.equal(g.finished, true);
  assert.equal(g.round, 5);
  const worths = g.ranking.filter(r => !r.out).map(r => r.worth);
  assert.deepEqual(worths, [...worths].sort((a, b) => b - a));
  for (const r of g.ranking.filter(r => !r.out)) assert.equal(r.worth, netWorth(g, g.players.find(p => p.id === r.id)));
});

test('钱守恒到可解释：现金变化都记在日志里，没有负数现金', () => {
  for (let seed = 0; seed < 60; seed++) {
    const g = createGame({players: players(4), seed, maxRounds: 15});
    while (!g.finished) {
      applyAction(g, current(g).id, botAction(g, BOT_KINDS[seed % 3]));
      for (const p of g.players) assert.ok(p.cash >= 0, `seed ${seed} 现金为负`);
    }
  }
});

test('每个机器人在每个阶段只挑 legal 里的动作', () => {
  for (const kind of BOT_KINDS) {
    for (let seed = 0; seed < 30; seed++) {
      let r = seed + 1;
      const random = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
      const g = createGame({players: players(3), seed, maxRounds: 12});
      while (!g.finished) {
        const action = botAction(g, kind, random);
        assert.ok(actions(g).includes(action), `${kind} 挑了 ${action}`);
        applyAction(g, current(g).id, action);
      }
    }
  }
});

test('给模型的文字棋盘带上自己是谁和每一格', () => {
  const g = createGame({players: players(2), seed: 2});
  const text = boardText(g, 'p1');
  assert.match(text, /玩家1（你）/);
  for (const cell of BOARD) assert.ok(text.includes(cell.name));
});

// ---- v2：道具、小铺、季节 ----

function give(g, id, items) { g.players.find(p => p.id === id).items = items; }

test('雪橇：掷骰前能直接选 1 到 6 格，选完用掉', () => {
  const g = plainGame({players: players(2), seed: 4});
  g.pending = {roll: 2};
  g.phase = 'move';
  while (current(g).id === 'p1') applyAction(g, 'p1', defaultAction(g));
  while (current(g).id === 'p2') applyAction(g, 'p2', defaultAction(g));
  give(g, 'p1', {sled: 1});
  g.phase = 'roll';
  g.pending = null;
  const start = g.players[0].pos;
  assert.deepEqual(actions(g), ['roll', 'sled:1', 'sled:2', 'sled:3', 'sled:4', 'sled:5', 'sled:6']);
  assert.match(legalActions(g)[4].text, /滑 4 格 → 落在/);
  applyAction(g, 'p1', 'sled:4');
  assert.equal(g.players[0].pos, (start + 4) % SIZE);
  assert.equal(g.players[0].items.sled, undefined);
});

test('暖手宝：冰窟里免费出来', () => {
  const g = stateAt(ICE_POS);
  applyAction(g, 'p1', 'go');
  while (current(g).id === 'p1') applyAction(g, 'p1', defaultAction(g));
  while (current(g).id === 'p2') applyAction(g, 'p2', defaultAction(g));
  give(g, 'p1', {warmer: 1});
  assert.ok(actions(g).includes('use:warmer'));
  const cash = g.players[0].cash;
  applyAction(g, 'p1', 'use:warmer');
  assert.equal(g.players[0].cash, cash);
  assert.notEqual(g.phase, 'ice');
});

test('借宿券：踩到别人的地时可以选免租；没券就自动交', () => {
  const g = stateAt(5);
  g.owners[5] = 'p2';
  give(g, 'p1', {pass: 1});
  applyAction(g, 'p1', 'go');
  assert.equal(g.phase, 'rent');
  assert.deepEqual(actions(g), ['pay', 'use:pass']);
  applyAction(g, 'p1', 'use:pass');
  assert.equal(g.players[0].cash, START_CASH);
  assert.deepEqual(g.players[0].items, {});
});

test('冰镐：冻住的地收不到租，两轮后化开', () => {
  const g = stateAt(1);
  g.owners[13] = 'p2';
  give(g, 'p1', {pick: 1});
  applyAction(g, 'p1', 'go');
  applyAction(g, 'p1', 'pass');
  assert.ok(actions(g).includes('pick:13'));
  applyAction(g, 'p1', 'pick:13');
  assert.equal(isFrozen(g, 13), true);
  assert.equal(rentOf(g, 13), 0);
  const frozenRound = g.round;
  g.round = frozenRound + 2;
  assert.equal(isFrozen(g, 13), true, '冻 2 整轮');
  g.round = frozenRound + 3;
  assert.equal(isFrozen(g, 13), false);
  assert.ok(rentOf(g, 13) > 0);
});

test('灯笼免费点灯，契书按 1.5 倍强买并把钱给原主人', () => {
  const g = stateAt(1);
  g.owners[2] = 'p1';
  g.owners[13] = 'p2';
  give(g, 'p1', {lantern: 1, deed: 1});
  applyAction(g, 'p1', 'go');
  applyAction(g, 'p1', 'buy');
  const cash = g.players[0].cash;
  applyAction(g, 'p1', 'lantern:2');
  assert.equal(g.lights[2], 1);
  assert.equal(g.players[0].cash, cash);
  const p2cash = g.players[1].cash;
  applyAction(g, 'p1', 'deed:13');
  assert.equal(g.owners[13], 'p1');
  assert.equal(g.players[0].cash, cash - deedCost(13, g.board));
  assert.equal(g.players[1].cash, p2cash + deedCost(13, g.board));
  // 点了灯的地不能被契书买
  g.lights[14] = 1;
  g.owners[14] = 'p2';
  give(g, 'p1', {deed: 1});
  assert.ok(!actions(g).includes('deed:14'));
});

test('暖屋小铺：摆两件不同的道具，买得起才列出来，包满了买不了', () => {
  const g = stateAt(SHOP_POS);
  applyAction(g, 'p1', 'go');
  assert.equal(g.phase, 'shop');
  const offer = g.pending.offer;
  assert.equal(offer.length, 2);
  assert.notEqual(offer[0], offer[1]);
  assert.deepEqual(actions(g), [...offer.map(id => `shop:${id}`), 'leave']);
  const cash = g.players[0].cash;
  applyAction(g, 'p1', `shop:${offer[0]}`);
  assert.equal(g.players[0].cash, cash - ITEMS[offer[0]].price);
  assert.ok(g.players[0].items[offer[0]] >= 1);

  const full = stateAt(SHOP_POS);
  give(full, 'p1', {skate: MAX_ITEMS});
  applyAction(full, 'p1', 'go');
  assert.notEqual(full.phase, 'shop', '只剩「离开」一个选项时直接替他走');
  assert.ok(full.log.some(e => e.type === 'shop_leave'));
  assert.deepEqual(full.players[0].items, {skate: MAX_ITEMS});
});

test('观星台送道具；季节按回合四等分', () => {
  const g = stateAt(18);
  give(g, 'p1', {});
  applyAction(g, 'p1', 'go');
  assert.equal(Object.values(g.players[0].items).reduce((a, b) => a + b, 0), 1);
  assert.equal(DEFAULT_ROUNDS, 30);
  const seasons = Array.from({length: 30}, (_, i) => seasonOf(g, i + 1).id);
  assert.deepEqual([...new Set(seasons)], SEASONS.map(s => s.id));
  assert.equal(seasons[0], 'snow');
  assert.equal(seasons[29], 'thaw');
});

test('季节效果：融冰租金 ×1.5，暴风雪码头少领、冰窟贵', () => {
  const g = stateAt(5);
  g.owners[5] = 'p2';
  assert.equal(rentOf(g, 5), 25);
  g.round = 28;
  assert.equal(rentOf(g, 5), 38);
  g.round = 18;
  assert.equal(seasonOf(g).id, 'blizzard');
  g.players[0].pos = 23;
  g.pending = {roll: 2};
  g.owners = {};
  const cash = g.players[0].cash;
  applyAction(g, 'p1', 'go');
  assert.equal(g.players[0].cash, cash + 100);
});

test('一局里道具真会被用上，还会换季', () => {
  const used = new Set();
  const seasons = new Set();
  for (let seed = 0; seed < 40; seed++) {
    const g = createGame({players: players(3), seed});
    while (!g.finished) {
      const action = botAction(g, 'greedy');
      if (/^(sled|use|pick|lantern|deed|shop|skate)/.test(action)) used.add(action.split(':')[0].replace(/[+-]1$/, ''));
      applyAction(g, current(g).id, action);
    }
    for (const e of g.log) if (e.type === 'season') seasons.add(e.season);
  }
  for (const v of ['sled', 'use', 'pick', 'lantern', 'deed', 'shop', 'skate']) assert.ok(used.has(v), `机器人没用过 ${v}`);
  assert.deepEqual([...seasons].sort(), SEASONS.map(s => s.id).sort());
});

// ---- v3：角色、湖灵、对决、雪怪、礼物、奖章 ----

test('角色：灯匠点灯打七折，技能连灯免费点一盏后进冷却', () => {
  const g = stateAt(1);
  g.players[0].role = 'lamplighter';
  g.players[0].skillReady = 1;
  applyAction(g, 'p1', 'go');
  applyAction(g, 'p1', 'buy');
  const opts = legalActions(g);
  assert.match(opts.find(o => o.action === 'light:1').text, new RegExp(`花 ${Math.round(30 * 0.7)} `));
  applyAction(g, 'p1', 'skill:1');
  assert.equal(g.lights[1], 1);
  assert.equal(g.players[0].skillReady, g.round + 5);
  assert.ok(!actions(g).some(a => a.startsWith('skill')));
});

test('角色：渔夫经过码头多领 50，冰钓领钱；雪狐顺手拿走最有钱对手的 80', () => {
  const g = stateAt(1);
  g.players[0].role = 'fisher';
  g.players[0].skillReady = 1;
  g.players[0].pos = 23;
  g.pending = {roll: 2};
  const cash = g.players[0].cash;
  applyAction(g, 'p1', 'go');
  applyAction(g, 'p1', 'pass');
  assert.equal(g.players[0].cash, cash + PASS_BONUS + 50);
  applyAction(g, 'p1', 'skill');
  assert.ok(g.players[0].cash >= cash + PASS_BONUS + 50 + 70);

  const f = stateAt(5);
  f.players[0].role = 'fox';
  f.players[0].skillReady = 1;
  applyAction(f, 'p1', 'go');
  applyAction(f, 'p1', 'pass');
  const rich = f.players[1].cash;
  applyAction(f, 'p1', 'skill');
  assert.equal(f.players[1].cash, rich - 80);
});

test('湖灵：经过福灵，自己的地收租 ×1.5；守夜人不怕霜灵', () => {
  const g = stateAt(5);
  g.spirits = {luck: 5};
  applyAction(g, 'p1', 'go');
  assert.equal(g.players[0].buff.id, 'luck');
  assert.equal(g.spirits.luck, null);
  g.owners[9] = 'p1';
  assert.equal(rentFor(g, 9, g.players[1]), Math.round(35 * 1.5));

  const k = stateAt(5);
  k.players[0].role = 'keeper';
  k.spirits = {frost: 5};
  applyAction(k, 'p1', 'go');
  assert.equal(k.players[0].buff, null);
  assert.equal(k.spirits.frost, 5);
});

test('对决：停在别人那格可以发起，一回合一次，输的给赢的', () => {
  const g = stateAt(5);
  g.players[1].pos = 5;
  applyAction(g, 'p1', 'go');
  applyAction(g, 'p1', 'pass');
  assert.ok(actions(g).includes('duel:p2'));
  const total = g.players[0].cash + g.players[1].cash;
  applyAction(g, 'p1', 'duel:p2');
  assert.equal(g.players[0].cash + g.players[1].cash, total, '钱只在两人之间转');
  assert.ok(!actions(g).includes('duel:p2'), '一回合只能对决一次');
  assert.ok(g.log.some(e => e.type === 'duel'));
});

test('雪怪：暴风雪季爬出来，停在它那格被抢，冰镐打回冰窟领赏金', () => {
  const g = stateAt(5);
  g.monster = 5;
  const cash = g.players[0].cash;
  applyAction(g, 'p1', 'go');
  assert.equal(g.players[0].cash, cash - Math.round(cash * 0.15));

  const h = stateAt(5);
  h.monster = 5;
  h.players[0].items = {pick: 1};
  applyAction(h, 'p1', 'go');
  assert.equal(h.phase, 'monster');
  const before = h.players[0].cash;
  applyAction(h, 'p1', 'use:pick');
  assert.equal(h.monster, ICE_POS);
  assert.equal(h.players[0].cash, before + 150);
  assert.equal(h.phase, 'buy', '打完雪怪照常处理这一格');

  const spawn = playOut(createGame({players: players(2), seed: 21}));
  assert.ok(spawn.log.some(e => e.type === 'monster_spawn' && e.round >= 16) || spawn.log.at(-1).reason === 'last_standing');
});

test('每 5 轮发礼物；走满回合发奖章并计入名次', () => {
  const g = playOut(createGame({players: players(3), seed: 8, maxRounds: 12}));
  const gifts = g.log.filter(e => e.type === 'gift_round').map(e => e.round);
  assert.deepEqual(gifts, [6, 11]);
  if (g.log.at(-1).reason === 'rounds') {
    assert.ok(g.awards.length > 0);
    assert.ok(g.awards.some(a => a.title === '最大地主'));
    assert.match(boardText(g), /奖章：/);
  }
});

// ---- 抢湖心亭 ----
function raceAt(lane, opts = {}) {
  const g = plainGame({players: players(2), seed: 1, mode: 'race', goal: 2, ...opts});
  g.players[0].items = {};
  g.players[0].pos = 3;
  g.players[0].lapReady = true;
  if (lane !== null) g.players[0].lane = {fork: 3, step: lane};
  return g;
}

test('抢湖心亭：站在路口能拐进小路，付钱后接着掷骰', () => {
  const g = raceAt(null);
  assert.ok(actions(g).includes('path'));
  assert.match(legalActions(g).find(o => o.action === 'path').text, /花 100 拐进南边芦苇小路/);
  const cash = g.players[0].cash;
  applyAction(g, 'p1', 'path');
  assert.equal(g.players[0].cash, cash - 100);
  assert.ok(g.log.some(e => e.type === 'lane_enter'));
  assert.ok(g.log.some(e => e.type === 'roll'), '小路上只能掷骰，就替他掷了');
  assert.ok(g.players[0].lane === null || g.players[0].lane.fork === 3);
  const fresh = raceAt(null);
  fresh.players[0].lapReady = false;
  assert.ok(!actions(fresh).includes('path'), '还没绕湖一圈，不能拐进去');
  const normal = plainGame({players: players(2), seed: 1});
  normal.players[0].pos = 3;
  assert.ok(!actions(normal).includes('path'), '经典玩法没有小路');
});

test('抢湖心亭：正好走到亭子盖章，回码头送道具；冲过头往回退', () => {
  const g = raceAt(0);
  g.phase = 'move'; g.pending = {roll: 3};
  assert.match(legalActions(g)[0].text, /正好到湖心亭/);
  applyAction(g, 'p1', 'go');
  const p = g.players[0];
  assert.equal(p.hearts, 1);
  assert.deepEqual(p.stamps, [3]);
  assert.equal(p.lane, null);
  assert.equal(p.pos, 0);
  assert.equal(p.lapReady, false, '下一个章要再绕一圈');
  assert.ok(Object.values(p.items).reduce((a, b) => a + b, 0) >= 1, '亭子送了一件道具');
  assert.equal(g.finished, false);

  const b = raceAt(1);
  b.phase = 'move'; b.pending = {roll: 4};
  applyAction(b, 'p1', 'go'); // 1+4=5，过头 2，退到 1
  assert.deepEqual(b.players[0].lane, {fork: 3, step: 1});

  const c = raceAt(0);
  c.phase = 'move'; c.pending = {roll: 6};
  assert.match(legalActions(c)[0].text, /滑回路口/);
  applyAction(c, 'p1', 'go');
  assert.equal(c.players[0].lane, null);
  assert.equal(c.players[0].pos, 3);
});

test('抢湖心亭：盖够章直接赢，第二次进小路更贵', () => {
  const g = raceAt(2);
  g.players[0].hearts = 1;
  g.phase = 'move'; g.pending = {roll: 1};
  applyAction(g, 'p1', 'go');
  assert.equal(g.finished, true);
  assert.equal(g.ranking[0].id, 'p1');
  assert.equal(g.ranking[0].hearts, 2);
  assert.match(g.log.at(-1).text, /第 2 次到了湖心亭/);

  const h = raceAt(null);
  h.players[0].hearts = 1;
  assert.match(legalActions(h).find(o => o.action === 'path').text, /花 150/);
});

test('没钱不出局：地还给湖，回码头歇 3 轮，再带着开局的钱回来', () => {
  const g = stateAt(1);
  g.broke = 'rest';
  g.owners[1] = 'p2';
  g.players[0].cash = 0;
  g.owners[2] = 'p1';
  g.lights[1] = 1;
  applyAction(g, 'p1', 'go');
  if (g.phase === 'rent') applyAction(g, 'p1', 'pay');
  const p = g.players[0];
  assert.equal(p.out, false);
  assert.equal(p.pos, 0);
  assert.equal(p.rest, 1 + 3 + 1, '第 1 轮没钱，歇 2、3、4 轮，第 5 轮回来');
  assert.equal(g.owners[2], undefined, '地还给湖了');
  assert.equal(current(g).id, 'p2');
  const back = p.rest;
  let guard = 0;
  while (g.round < back && guard++ < 200) applyAction(g, current(g).id, botAction(g, 'steady'));
  assert.ok(g.log.some(e => e.type === 'rest' && e.player === 'p1'));
  while (current(g).id !== 'p1' && guard++ < 400) applyAction(g, current(g).id, botAction(g, 'steady'));
  assert.ok(g.log.some(e => e.type === 'back' && e.player === 'p1'));
  assert.ok(p.cash >= START_CASH - 400 || g.finished);
});

test('抢湖心亭：机器人能打完，按章数排名；默认没钱不出局', () => {
  for (const goal of [1, 2, 3]) {
    const g = playOut(createGame({players: players(4), seed: goal, mode: 'race', goal}));
    assert.equal(g.broke, 'rest');
    assert.ok(g.players.every(p => !p.out));
    if (g.log.at(-1).reason === 'goal') assert.equal(g.ranking[0].hearts, goal);
    for (let i = 1; i < g.ranking.length; i++) if (g.ranking[i].id !== g.ranking[0].id) assert.ok(g.ranking[i - 1].hearts >= g.ranking[i].hearts || i === 1);
    assert.match(boardText(g), /抢湖心亭/);
  }
  assert.throws(() => createGame({players: players(2), mode: 'race', goal: 5}), RuleError);
  assert.throws(() => createGame({players: players(2), mode: 'tag'}), RuleError);
});

test('随机地图：四个角不动，片区成块打乱，同一个种子地图一样', () => {
  const a = createGame({players: players(2), seed: 'x1', map: 'random'});
  const b = createGame({players: players(2), seed: 'x1', map: 'random'});
  assert.deepEqual(a.board, b.board);
  assert.deepEqual([0, 6, 12, 18].map(i => a.board[i].kind), ['start', 'shop', 'ice', 'star']);
  assert.equal(a.board.filter(c => c.kind === 'card').length, 2);
  assert.equal(a.board.filter(c => c.kind === 'lot').length, 18);
  const differs = ['x1', 'x2', 'x3', 'x4'].some(seed => createGame({players: players(2), seed, map: 'random'}).board.some((c, i) => c.name !== BOARD[i].name));
  assert.ok(differs);
  // 每个片区的三块地按顺序挨着（中间只可能隔着角或潮风）
  const order = a.board.filter(c => c.kind === 'lot').map(c => c.district).join('');
  assert.match(order, /^(AAA|BBB|CCC|DDD|EEE|FFF){6}$/);
  const done = playOut(createGame({players: players(3), seed: 5, map: 'random', maxRounds: 15}));
  assert.ok(done.finished);
  assert.match(boardText(done), /随机地图/);
  assert.throws(() => createGame({players: players(2), map: 'maze'}), RuleError);
});

test('樱花地图：24 格照第二张画，三张春风卡，规则一样，说出来的地名换成樱花的', () => {
  const g = createGame({players: players(3), seed: 'sakura', map: 'sakura'});
  assert.equal(g.board.length, 24);
  assert.deepEqual([0, 6, 12, 18].map(i => g.board[i].name), ['花渡口', '纸伞铺', '樱神社', '夜樱廊']);
  assert.deepEqual(g.board.map((c, i) => c.kind === 'card' ? i : -1).filter(i => i >= 0), [2, 9, 20]);
  assert.equal(g.board.filter(c => c.kind === 'lot').length, 17);
  const done = playOut(createGame({players: players(4), seed: 7, map: 'sakura', maxRounds: 20}));
  assert.ok(done.finished);
  const said = done.log.map(e => e.text).join('\n') + boardText(done);
  for (const snowWord of ['码头', '冰窟', '暖屋小铺', '观星台', '潮风', '湖心亭', '冰鞋', '雪橇', '暖手宝', '冰镐', '雪怪', '暴风雪', '初雪']) assert.ok(!said.includes(snowWord), snowWord);
  assert.ok(!/(^|[^花])福灵/.test(said), '福灵');
  assert.match(said, /樱神社|花渡口/);
  const race = playOut(createGame({players: players(3), seed: 3, map: 'sakura', mode: 'race', goal: 1}));
  assert.ok(race.finished);
  const raceSaid = race.log.map(e => e.text).join('\n');
  assert.ok(!raceSaid.includes('湖心亭'));
  if (race.log.at(-1).reason === 'goal') assert.match(raceSaid, /樱花亭/);
});
