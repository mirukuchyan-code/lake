import test from 'node:test';
import assert from 'node:assert/strict';
import {seating} from '../public/lake-deeds/lobby.js';

const all = ['steady', 'greedy', 'random'];

test('human vs bots never waits for another person', () => {
  for (const n of [1, 2, 3]) {
    const bots = all.slice(0, n);
    assert.deepEqual(seating('solo', 6, bots), {seats: n + 1, bots});
  }
  assert.throws(() => seating('solo', 4, []), /至少/);
});

test('spectators get a full table even with one or no preferred strategies', () => {
  assert.deepEqual(seating('watch', 2, ['steady']), {seats: 2, bots: ['steady', 'steady']});
  assert.deepEqual(seating('watch', 6, []), {seats: 6, bots: [...all, ...all]});
  assert.deepEqual(seating('watch', 2, all).bots, all.slice(0, 2));
});

test('a shared table reserves room for a guest or an external agent', () => {
  assert.throws(() => seating('friends', 4, all), /座位/);
  assert.deepEqual(seating('friends', 5, all), {seats: 5, bots: all});
});
