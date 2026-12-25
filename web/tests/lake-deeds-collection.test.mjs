import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import {ROLES} from '../../games/lake-deeds/engine.mjs';
import {
  clampRoleIndex,
  createSpendController,
  decideSwipeTarget,
  extractEconomyMeta,
  filterRoleIds,
  formatCurrencyAmount,
  formatRolePageLabel,
  maskPlayerKey,
  parseImportedKey,
  readWalletBalance,
  resolveCarouselIndex,
  roleDisplayLabel,
  roleMarkGlyph,
  roleMetaParts,
  spendSummary,
  stepRoleIndex,
} from '../public/lake-deeds/collection.js';

test('extractEconomyMeta reads currency, prices, starterRoles, and externalWallet from API', () => {
  const localMeta = {
    currency: {name: '雪花', icon: '❄️'},
    prices: {draw: 30, buy: 60},
    starterRoles: ['fisher', 'lamplighter', 'merchant', 'sledder'],
    roles: {
      fisher: {name: '渔夫'},
      lamplighter: {name: '点灯人'},
      merchant: {name: '行商'},
      sledder: {name: '雪橇手'},
      ferryman: {name: '摆渡人'},
    },
  };
  const local = extractEconomyMeta(localMeta);
  assert.equal(local.currencyName, '雪花');
  assert.equal(local.currencyIcon, '❄️');
  assert.equal(local.drawCost, 30);
  assert.equal(local.buyCost, 60);
  assert.equal(local.externalWallet, false);
  assert.deepEqual(local.starterRoles, ['fisher', 'lamplighter', 'merchant', 'sledder']);
  assert.equal(local.starterSet.has('ferryman'), false);

  const aisayMeta = {
    currency: {name: '金币', icon: '🪙', external: true},
    prices: {draw: 120, buy: 260},
    roles: localMeta.roles,
  };
  const ext = extractEconomyMeta(aisayMeta);
  assert.equal(ext.currencyName, '金币');
  assert.equal(ext.currencyIcon, '🪙');
  assert.equal(ext.drawCost, 120);
  assert.equal(ext.buyCost, 260);
  assert.equal(ext.externalWallet, true);
});

test('readWalletBalance handles snowflakes, balance, coins, or null when external', () => {
  assert.equal(readWalletBalance({owned: [], snowflakes: 95}), 95);
  assert.equal(readWalletBalance({owned: [], balance: 240}), 240);
  assert.equal(readWalletBalance({owned: [], coins: 80}), 80);
  assert.equal(readWalletBalance({owned: [], externalBalance: true}), null);
});

test('roleMetaParts reads name, passive, skill, cd directly from role object', () => {
  assert.deepEqual(
    roleMetaParts({name: '摆渡人', passive: '免出冰费', skill: '换位', cd: 4}, 'ferryman'),
    {id: 'ferryman', name: '摆渡人', passive: '免出冰费', skill: '换位', cd: 4},
  );
  assert.equal(roleDisplayLabel({name: '摆渡人'}, 'ferryman'), '摆渡人');
  assert.equal(roleMarkGlyph({name: '摆渡人'}, 'ferryman'), '摆');
  assert.equal(roleMarkGlyph({}, 'ferryman'), 'f');
});

test('spendSummary formats dynamic currency and supports external wallet mode', () => {
  assert.equal(formatCurrencyAmount(30, '金币'), '30 金币');
  assert.deepEqual(
    spendSummary({balance: 95, cost: 30, unownedCount: 10, kind: 'draw', currencyName: '雪花'}),
    {allowed: true, cost: 30, balance: 95, after: 65, reason: '花 30 雪花，剩 65 雪花'},
  );
  assert.deepEqual(
    spendSummary({balance: 50, cost: 120, unownedCount: 10, kind: 'draw', currencyName: '金币'}),
    {allowed: false, cost: 120, balance: 50, after: 0, shortfall: 70, reason: '还差 70 金币'},
  );
  assert.deepEqual(
    spendSummary({balance: null, cost: 120, unownedCount: 10, kind: 'draw', currencyName: '金币', externalWallet: true}),
    {allowed: true, cost: 120, balance: null, after: null, reason: '花 120 金币'},
  );
  assert.equal(spendSummary({balance: 100, cost: 60, owned: true, kind: 'buy', currencyName: '雪花'}).allowed, false);
});

test('parseImportedKey handles raw key, JSON export, and rejects invalid inputs', () => {
  assert.deepEqual(parseImportedKey('ldk_abc123456789'), {ok: true, key: 'ldk_abc123456789'});
  assert.deepEqual(
    parseImportedKey(JSON.stringify({app: 'lake-deeds', playerKey: 'ldk_xyz987654321'})),
    {ok: true, key: 'ldk_xyz987654321'},
  );
  assert.equal(parseImportedKey('   ').ok, false);
  assert.equal(parseImportedKey('{"bad":1}').ok, false);
  assert.equal(parseImportedKey('has space key').ok, false);
  assert.equal(maskPlayerKey('ldk_abcdef1234567890'), 'ldk_ab••••••7890');
});

test('createSpendController blocks rapid double clicks and keeps requestId on retry', () => {
  let seq = 0;
  const ctrl = createSpendController(() => `req-${++seq}`);
  const first = ctrl.begin('draw');
  assert.equal(first, 'req-1');
  assert.equal(ctrl.isBusy(), true);
  assert.equal(ctrl.begin('draw'), null);
  assert.equal(ctrl.begin('buy', 'ferryman'), null);
  ctrl.finish({keepIntent: true});
  assert.equal(ctrl.isBusy(), false);
  assert.equal(ctrl.begin('draw'), 'req-1');
  ctrl.finish({keepIntent: false});
  assert.equal(ctrl.begin('draw'), 'req-2');
});

test('all 14 role webp portraits exist without real-money phrasing', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const publicDir = path.resolve(here, '../public/lake-deeds');
  const artDir = path.join(publicDir, 'art');
  const appText = fs.readFileSync(path.join(publicDir, 'app.js'), 'utf8');
  for (const id of Object.keys(ROLES)) {
    const file = path.join(artDir, `role-${id}.webp`);
    assert.equal(fs.existsSync(file), true, `Missing portrait asset: role-${id}.webp`);
    assert.match(appText, new RegExp(`['"]${id}['"]`), `SNOW_ROLE_ART missing role id: ${id}`);
  }
  const copy = ['index.html', 'app.js', 'collection.js', 'style.css']
    .map(name => fs.readFileSync(path.join(publicDir, name), 'utf8'))
    .join('\n');
  assert.doesNotMatch(copy, /真钱|充值|氪金|人民币|RMB/);
});

test('sakura players show portraits for all 14 roles, preferring map-specific art', () => {
  const dir = new URL('../public/lake-deeds/', import.meta.url);
  const app = fs.readFileSync(new URL('app.js', dir), 'utf8');
  // Run the actual art helpers without booting the lobby or opening a room.
  const helpers = app.slice(app.indexOf('let curMap ='), app.indexOf('const ROLE_ICON ='));
  const icon = runInNewContext(helpers + "\ncurMap = 'sakura'; roleIconHtml", {
    meta: {roles: ROLES}, roleMarkGlyph, escapeHtml: String,
  });
  assert.equal(Object.keys(ROLES).length, 14);
  for (const id of Object.keys(ROLES)) {
    const file = `role-${id}.webp`;
    const src = fs.existsSync(new URL('art/sakura/' + file, dir)) ? 'art/sakura/' + file : 'art/' + file;
    const html = icon(id);
    assert.match(html, /^<img /, id);
    assert.doesNotMatch(html, /role-mark/, id);
    assert.ok(html.includes(`src="${src}"`), id);
    assert.ok(fs.existsSync(new URL(src, dir)), id);
  }
});

test('carousel helpers handle filtering, bounds, page labels, and swipe decisions', () => {
  const all = ['fisher', 'lamplighter', 'merchant', 'sledder', 'keeper', 'fox'];
  const owned = new Set(['fisher', 'lamplighter', 'merchant', 'sledder']);

  assert.deepEqual(filterRoleIds(all, owned, 'all'), all);
  assert.deepEqual(filterRoleIds(all, owned, 'owned'), ['fisher', 'lamplighter', 'merchant', 'sledder']);
  assert.deepEqual(filterRoleIds(all, owned, 'locked'), ['keeper', 'fox']);

  assert.equal(clampRoleIndex(-3, 14), 0);
  assert.equal(clampRoleIndex(20, 14), 13);
  assert.equal(clampRoleIndex(2, 0), 0);

  assert.equal(stepRoleIndex(0, -1, 14), 0);
  assert.equal(stepRoleIndex(0, 1, 14), 1);
  assert.equal(stepRoleIndex(13, 1, 14), 13);

  assert.equal(formatRolePageLabel(2, 14), '3/14');
  assert.equal(formatRolePageLabel(0, 0), '0/0');

  // 全部页签购买第 5 张后仍停在该角色；未解锁页签下该角色移出后夹紧到合法索引
  assert.equal(resolveCarouselIndex(all, {preferredRoleId: 'keeper', fallbackIndex: 0}), 4);
  assert.equal(resolveCarouselIndex(['fox'], {preferredRoleId: 'keeper', fallbackIndex: 1}), 0);

  // 滑动阈值与快划速度判定，边界不越界
  assert.equal(decideSwipeTarget({index: 2, total: 14, deltaX: -80, width: 320}), 3);
  assert.equal(decideSwipeTarget({index: 2, total: 14, deltaX: 80, width: 320}), 1);
  assert.equal(decideSwipeTarget({index: 2, total: 14, deltaX: -24, velocityX: -0.45, width: 320}), 3);
  assert.equal(decideSwipeTarget({index: 2, total: 14, deltaX: -20, velocityX: 0.1, width: 320}), 2);
  assert.equal(decideSwipeTarget({index: 2, total: 14, deltaX: -24, velocityX: 0.5, width: 320}), 2);
  assert.equal(decideSwipeTarget({index: 0, total: 14, deltaX: 100, width: 320}), 0);
  assert.equal(decideSwipeTarget({index: 13, total: 14, deltaX: -100, width: 320}), 13);
});

test('carousel respects reduced motion and keeps keyboard and arrow controls wired', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const publicDir = path.resolve(here, '../public/lake-deeds');
  const cssText = fs.readFileSync(path.join(publicDir, 'style.css'), 'utf8');
  const appText = fs.readFileSync(path.join(publicDir, 'app.js'), 'utf8');
  assert.match(cssText, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.role-carousel-track/);
  assert.match(appText, /prefers-reduced-motion:\s*reduce/);
  assert.match(appText, /ArrowLeft/);
  assert.match(appText, /ArrowRight/);
});
