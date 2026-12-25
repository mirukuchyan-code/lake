// 每组每人每座各四次，先确定全部比赛种子，分批计算不会改变配对或骰序。
import {Worker, isMainThread, parentPort, workerData} from 'node:worker_threads';
import {applyAction, createGame, current, ROLE_IDS} from './engine.mjs';
import {botAction} from './bots.mjs';

function randomSource(seed) {
  let rng = seed;
  return n => Math.floor(((rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0) / 2**32) * n);
}

function play(hand, seed, steady = null) {
  const players = hand.map((_, i) => ({id: 'p' + i, name: 'P' + i}));
  const roleOffers = Object.fromEntries(players.map(({id}, i) => [id, [hand[i], hand[(i+1) % hand.length]]]));
  const game = createGame({players, seed, roleOffers});
  const random = randomSource(seed ^ 0x9e3779b9);
  while (!game.finished) {
    const p = current(game);
    const kind = steady === null || game.turn === steady ? 'steady' : 'random';
    const action = game.phase === 'role' ? 'role:' + hand[game.turn] : botAction(game, kind, () => random(2**32) / 2**32);
    applyAction(game, p.id, action);
  }
  return game;
}

function schedule(groups, seed) {
  const random = randomSource(seed);
  const games = [];
  for (let block = 0; block < groups; block++) {
    const deck = ROLE_IDS.slice();
    for (let i = deck.length - 1; i > 0; i--) {
      const j = random(i + 1);
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    for (let start = 0; start < deck.length; start++) {
      const hand = Array.from({length: 4}, (_, i) => deck[(start + i) % deck.length]);
      for (let rotation = 0; rotation < 4; rotation++) {
        games.push({hand: hand.slice(), seed: random(2**32)});
        hand.push(hand.shift());
      }
    }
  }
  return games;
}

function batch(matches) {
  const rows = [];
  for (const {hand, seed} of matches) {
    const game = play(hand, seed);
    game.players.forEach((p, i) => {
      if (p.role !== hand[i]) throw new Error('role assignment failed');
      const {place, worth} = game.ranking.find(r => r.id === p.id);
      rows.push([p.role, i, place, worth, p.stats.passiveGold, p.stats.skillGold]);
    });
  }
  return rows;
}

function duel({weak, strong, seed}) {
  const wins = [0, 0];
  const random = randomSource(seed);
  for (let pair = 0; pair < 1000; pair++) {
    const gameSeed = random(2**32);
    for (const seat of [0, 1]) {
      const game = play(seat ? [strong, weak] : [weak, strong], gameSeed, seat);
      if (game.ranking[0].id === game.players[seat].id) wins[seat]++;
    }
  }
  return wins;
}

function worker(data) {
  return new Promise((resolve, reject) => {
    const task = new Worker(new URL(import.meta.url), {workerData: data});
    task.once('message', resolve);
    task.once('error', reject);
  });
}

function median(values) {
  values.sort((a,b) => a-b);
  const mid = Math.floor(values.length / 2);
  return values.length % 2 ? values[mid] : (values[mid-1] + values[mid]) / 2;
}

async function report(groups, seed) {
  const queue = schedule(groups, seed);
  const stats = Object.fromEntries(ROLE_IDS.map(id => [id, {
    wins: 0, seats: [0,0,0,0], passive: [], skill: [], share: [], skillShare: [],
  }]));
  async function run() {
    while (queue.length) {
      const rows = await worker(queue.splice(0, 40 * 56));
      for (const [role, seat, place, worth, passive, skill] of rows) {
        const s = stats[role];
        s.seats[seat]++;
        if (place === 1) s.wins++;
        s.passive.push(passive);
        s.skill.push(skill);
        if (worth > 0) {
          s.share.push((passive+skill) * 100 / worth);
          s.skillShare.push(skill * 100 / worth);
        }
      }
    }
  }
  await Promise.all([run(),run()]);
  console.log({seed, games: groups * 56, groups});
  console.log('role seats wins rate passive skill n(worth>0) share skillShare');
  for (const [id, s] of Object.entries(stats)) {
    console.log(id, s.seats.join('/'), s.wins, (s.wins * 100 / s.skill.length).toFixed(2),
      median(s.passive), median(s.skill), s.share.length, median(s.share).toFixed(2), median(s.skillShare).toFixed(2));
  }
  const sorted = ROLE_IDS.slice().sort((a,b) => stats[a].wins - stats[b].wins);
  const weak = sorted[0], strong = sorted.at(-1);
  const wins = await worker({weak, strong, seed});
  console.log({weak, strong, wins, steadyPercent: (wins[0]+wins[1])/20});
}

if (isMainThread) await report(Number(process.argv[2] ?? 100), Number(process.argv[3] ?? 20261225));
else parentPort.postMessage(Array.isArray(workerData) ? batch(workerData) : duel(workerData));
