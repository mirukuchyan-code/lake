import test from 'node:test';
import assert from 'node:assert/strict';
import {applyAction, createGame, current, defaultAction, legalActions, rentFor, rentOf,
  FORKS, ROLE_IDS, ROLES, STARTER_ROLES, laneToll} from './engine.mjs';
import {botAction} from './bots.mjs';

const players = ['a','b','c','d'].map(id => ({id, name: id.toUpperCase()}));
const act = (game, action) => applyAction(game, current(game).id, action);
const actions = game => legalActions(game).map(o => o.action);
function fixture(role, opts = {}) {
  const game = createGame({players, ...opts});
  for (const p of game.players) {
    p.role = 'merchant';
    p.skillReady = 200;
    p.items = {skate: 1, sled: 1};
  }
  Object.assign(game.players[0], {role, skillReady: 1});
  game.phase = 'manage';
  game.spirits = {};
  return game;
}

test('ferryman: free in a blizzard, exchange ring positions only, then roll', () => {
  const g = fixture('ferryman');
  const [a,b,c,d] = g.players;
  Object.assign(a, {iceTurns: 1, pos: 12, cash: 0});
  b.pos = 23;
  c.lane = {fork: 3, step: 1};
  d.iceTurns = 1;
  g.phase = 'ice';
  g.round = 17;
  assert.deepEqual(actions(g), ['pay']);
  act(g, 'pay');
  assert.deepEqual(actions(g).filter(x => x.startsWith('skill')), ['skill:b']);
  act(g, 'skill:b');
  assert.deepEqual([a.pos, b.pos, a.cash, a.lapReady, b.iceTurns], [23, 12, 0, false, 0]);
  assert.equal(g.phase, 'roll');
  assert(!actions(g).includes('skill:b'));
});

test('courier: choice on landing and skill, resolves only selected card, no double skill', () => {
  const g = fixture('courier');
  const a = current(g);
  const cash = a.cash;
  g.phase = 'move';
  g.pending = {roll: 2};
  g.deck = ['hole','fish','lamp','slip'];
  act(g, 'go');
  assert.equal(defaultAction(g), 'card:hole');
  act(g, 'card:fish');
  assert.equal(a.cash, cash+100);
  act(g, 'skill');
  assert.deepEqual(actions(g), ['card:lamp','card:slip']);
  act(g, 'card:lamp');
  assert.equal(a.cash, cash+150);
  assert.equal(a.iceTurns, 0);
  assert(!actions(g).includes('skill'));
});

test('storyteller: a full circuit of increased rent even from last seat, season income once', () => {
  const g = fixture('storyteller', {maxRounds: 4});
  const p = g.players[3];
  Object.assign(p, {role: 'storyteller', skillReady: 1});
  g.players[0].role = 'merchant';
  g.turn = 3;
  g.owners[1] = p.id;
  const cash = p.cash;
  const rent = rentOf(g, 1);
  act(g, 'skill');
  act(g, 'end');
  assert.equal(p.cash, cash+200);
  assert.equal(rentOf(g, 1), Math.round(1.5*rent));
  for (let i = 0; i < 3; i++) { g.phase = 'manage'; act(g, 'end'); }
  assert.equal(rentOf(g, 1), rent);
});

test('builder: landing bonus on either board, lane discount and two rounds of tolls', () => {
  const g = fixture('builder', {mode: 'race'});
  const [a,b] = g.players;
  const cash = a.cash;
  a.lapReady = true;
  g.phase = 'roll';
  act(g, 'sled:3');
  assert.equal(a.cash, cash+80);
  assert.equal(laneToll(a)*2, laneToll(b));
  act(g, 'pass');
  assert.equal(actions(g).filter(x => x.startsWith('skill:')).length, FORKS.length);
  g.owners[5] = 'a';
  act(g, 'skill:3');
  g.owners[1] = 'b'; // 保留点灯选项，避免管理阶段自动跳过。
  for (let round = 0; round < 2; round++) {
    b.items.sled = 1;
    act(g, 'end');
    b.pos = 0;
    const before = b.cash;
    act(g, 'sled:4');
    assert.equal(b.cash, before-30);
    act(g, 'pass');
    for (let j = 0; j < 3; j++) { g.phase = 'manage'; act(g, 'end'); }
    g.phase = 'manage';
  }
  assert(!g.bridges[3]);
  assert.equal(a.cash, cash+140);
});

test('sculptor: own lots cannot freeze and only the first opponent landing gets one penalty', () => {
  const g = fixture('sculptor');
  const [,b] = g.players;
  g.owners[1] = 'a';
  g.owners[4] = 'b';
  b.items.pick = 1;
  act(g, 'skill:3');
  act(g, 'end');
  act(g, 'sled:3');
  assert.equal(b.chilled, true);
  assert(!g.statues[3]);
  act(g, 'pass');
  assert(!actions(g).includes('pick:1'));
  g.phase = 'roll';
  const copy = structuredClone(g);
  current(copy).chilled = false;
  act(copy, 'roll');
  act(g, 'roll');
  assert.equal(g.pending.roll, Math.max(1, copy.pending.roll-2));
  assert.equal(b.chilled, false);
});

test('drinker: lights and lots sell for more, rent shield survives a pass and cannot stack', () => {
  const g = fixture('drinker');
  const p = current(g);
  g.owners = {1:'a', 7:'b'};
  g.lights = {1:1, 7:1};
  const base = rentOf(g, 7);
  act(g, 'skill');
  assert.equal(rentFor(g, 7, p), base/2);
  p.items.pass = 1;
  g.phase = 'rent';
  g.pending = {pos: 7, amount: base/2};
  act(g, 'use:pass');
  assert(p.halfRent);
  g.round = 6;
  assert(!actions(g).includes('skill'));
  p.cash = 0;
  g.phase = 'move';
  g.pending = {roll: 7};
  act(g, 'go');
  assert.equal(p.cash, (180+90)*.8 - base/2);
  assert.equal(rentFor(g, 7, p), base);
});

test('catkeeper: first two payments discounted, cat splits actual rent, expires after two laps', () => {
  const g = fixture('catkeeper');
  const [a,b,c] = g.players;
  g.owners[4] = 'c';
  for (const price of [25,25,50]) {
    assert.equal(rentFor(g, 4, a), price);
    g.phase = 'rent';
    g.pending = {pos: 4, amount: price};
    act(g, 'pay');
  }
  act(g, 'skill:4');
  const cash = [a.cash,b.cash,c.cash];
  act(g, 'end');
  act(g, 'sled:4');
  assert.deepEqual([a.cash,b.cash,c.cash], [cash[0]+15,cash[1]-50,cash[2]+35]);
  for (let j = 0; j < 7; j++) { g.phase = 'manage'; act(g, 'end'); }
  assert(!g.cats[4]);
});

test('gambler: reroll replaces the die once and ties favor the sole gambler on either side', () => {
  const g = fixture('gambler');
  g.phase = 'move';
  g.pending = {roll: 6};
  act(g, 'skill');
  assert.equal(g.phase, 'move');
  assert(!actions(g).includes('skill'));
  assert.equal(g.pending.roll, g.log.at(-1).roll);
  for (const side of [0,1,2]) {
    const duel = fixture('merchant');
    for (const i of side === 2 ? [0,1] : [side]) duel.players[i].role = 'gambler';
    duel.rng = 1;
    const tie = [];
    for (let n = 0; n < 100; n++) {
      const s = structuredClone(duel);
      s.rng = n;
      act(s, 'duel:b');
      const event = s.log.find(e => e.type === 'duel');
      const [,x,y] = event.text.match(/(\d+) 比 (\d+)/);
      if (x === y) { tie.push(event.winner); break; }
    }
    assert.deepEqual(tie, [side === 2 ? undefined : duel.players[side].id]);
  }
});

test('draft pools are deterministic across collection order and private per seat', () => {
  const g = createGame({players, rolePools: {a: ROLE_IDS, b: ['keeper','fox']}});
  assert.equal(ROLE_IDS.length, 14);
  assert.equal(new Set(ROLE_IDS.map(id => ROLES[id].name)).size, 14);
  assert.deepEqual(new Set(g.roleOffers.b), new Set(['keeper','fox']));
  for (const id of ['c','d']) assert(g.roleOffers[id].every(role => STARTER_ROLES.includes(role)));
  assert.deepEqual(createGame({players, rolePools: {a: ROLE_IDS.slice().reverse(), b: ['fox','keeper']}}), g);
});

for (const options of [{mode:'classic'}, {mode:'race'}, {map:'random'}, {map:'sakura'}]) {
  test('full rounds and deterministic replay ' + JSON.stringify(options), () => {
    for (let i = 0; i < 14; i+=4) {
      const roleOffers = Object.fromEntries(players.map(({id}, j) => [id, [ROLE_IDS[(i+j)%14],ROLE_IDS[(i+j+1)%14]]]));
      const config = {players, ...options, roleOffers, seed: 'fixture-'+i};
      const g = createGame(config);
      const replay = createGame(config);
      while (!g.finished) {
        assert(g.step < 5000);
        const p = current(g);
        const action = g.phase === 'role' ? defaultAction(g) : botAction(g);
        act(g, action);
        applyAction(replay, p.id, action);
      }
      assert.equal(g.ranking.length, players.length);
      assert.deepEqual(g, replay);
    }
  });
}

test('direct skill costs never force a sale, bankruptcy or a rest', () => {
  for (const broke of ['out', 'rest']) {
    for (const role of ['storyteller', 'keeper']) {
      const g = fixture(role, {broke});
      const [,b] = g.players;
      g.owners[4] = 'a';
      const base = rentOf(g, 4);
      b.cash = base + 3;
      act(g, 'skill');
      if (current(g).id === 'a') act(g, 'end');
      assert.equal(rentFor(g, 4, b), base + 3);
      act(g, 'sled:4');
      assert.equal(b.cash, 0);
      assert(!b.out && !b.rest);
      assert.equal(g.players[0].stats.skillGold, 3);
    }
    const bridge = fixture('builder', {broke});
    const [,b] = bridge.players;
    b.cash = 7;
    act(bridge, 'skill:3');
    act(bridge, 'end');
    act(bridge, 'sled:4');
    assert.equal(bridge.players[0].stats.skillGold, 7);
    assert(!b.out && !b.rest);

    const mail = fixture('courier', {broke});
    mail.deck = ['party','treat'];
    for (const p of mail.players) p.cash = 3;
    act(mail, 'skill');
    act(mail, 'card:party');
    assert(mail.players.every(p => !p.out && !p.rest));
    assert.equal(mail.players[0].stats.skillGold, 9);

    const fox = fixture('fox', {broke});
    for (const p of fox.players) p.cash = 1;
    act(fox, 'skill');
    assert.equal(fox.players[0].stats.skillGold, 1);
    assert(fox.players.every(p => !p.out && !p.rest));
  }
});

test('fishing tracks only the extra dock payment and actual skill proceeds', () => {
  const g = fixture('fisher');
  const a = current(g);
  a.pos = 23;
  g.phase = 'roll';
  const before = a.cash;
  act(g, 'sled:1');
  const dock = a.cash;
  act(g, 'skill');
  assert.equal(a.stats.passiveGold, 50);
  assert.equal(dock - before, 200);
  assert.equal(a.stats.skillGold, a.cash - dock);
  assert(a.stats.skillGold >= 70 && a.stats.skillGold <= 170);
});
