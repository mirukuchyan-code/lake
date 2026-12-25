// 玩家钥匙只在首次建档的响应中返回。所有余额、购买和结算按同一个哈希归属。
import {createHash, randomBytes, randomInt} from 'node:crypto';
import {existsSync, mkdirSync} from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {ROLE_IDS, STARTER_ROLES} from './engine.mjs';

export const PRICES = {draw: 30, buy: 60};
const digest = text => createHash('sha256').update(text).digest('hex');

export class ProfileError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export class Store {
  constructor(dir, name, schema) {
    const file = dir ? path.join(dir, name) : ':memory:';
    if (dir) mkdirSync(dir, {recursive: true});
    const existing = existsSync(file);
    try {
      this.db = new DatabaseSync(file);
      this.db.exec('PRAGMA busy_timeout = 5000');
      if (!existing) {
        this.db.exec(`
          BEGIN IMMEDIATE;
          ${schema}
          PRAGMA user_version = 1;
          COMMIT;`);
      }
      if (this.db.prepare('PRAGMA user_version').get().user_version !== 1 ||
          this.db.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw new Error();
      this.prepare();
    } catch {
      this.db?.close();
      throw new ProfileError(500, `玩家存档 ${name} 损坏、格式不符或无法打开，未重建`);
    }
  }

  transaction(run) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = run();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
}

export class Profiles extends Store {
  constructor(dir) {
    super(dir, 'profiles.sqlite', `
      CREATE TABLE players (
        owner TEXT PRIMARY KEY, snowflakes INTEGER NOT NULL DEFAULT 0 CHECK(snowflakes >= 0)
      ) STRICT;
      CREATE TABLE purchases (
        owner TEXT REFERENCES players(owner), request TEXT NOT NULL, kind TEXT NOT NULL,
        role TEXT NOT NULL, balance INTEGER NOT NULL,
        PRIMARY KEY(owner,request), UNIQUE(owner,role)
      ) STRICT;
      CREATE TABLE rewards (
        game TEXT NOT NULL, owner TEXT REFERENCES players(owner), amount INTEGER NOT NULL,
        PRIMARY KEY(game,owner)
      ) STRICT;
    `);
  }

  prepare() {
    this.balance = this.db.prepare('SELECT snowflakes FROM players WHERE owner=?');
    this.roles = this.db.prepare('SELECT role FROM purchases WHERE owner=? AND rowid<=? ORDER BY rowid');
    this.receipt = this.db.prepare('SELECT rowid, kind, role, balance FROM purchases WHERE owner=? AND request=?');
    this.credit = this.db.prepare('INSERT INTO rewards VALUES(?,?,?) ON CONFLICT(game,owner) DO NOTHING');
    this.change = this.db.prepare('UPDATE players SET snowflakes=snowflakes+? WHERE owner=?');
  }

  create() {
    const playerKey = 'ldp_' + randomBytes(32).toString('hex');
    this.db.prepare('INSERT INTO players(owner) VALUES(?)').run(digest(playerKey));
    return {playerKey, snowflakes: 0, owned: [...STARTER_ROLES]};
  }

  identify(playerKey) {
    const id = typeof playerKey === 'string' && digest(playerKey);
    if (!id || !this.balance.get(id)) throw new ProfileError(403, '玩家钥匙无效');
    return id;
  }

  owned(id, through = Number.MAX_SAFE_INTEGER) {
    return [...STARTER_ROLES, ...this.roles.all(id, through).map(row => row.role)];
  }

  collection(playerKey) {
    const id = this.identify(playerKey);
    return {snowflakes: this.balance.get(id).snowflakes, owned: this.owned(id)};
  }

  spend(kind, {playerKey, requestId, role}) {
    const id = this.identify(playerKey);
    if (typeof requestId !== 'string' || !requestId.trim() || requestId.length > 100) {
      throw new ProfileError(400, '请提供 1 至 100 字的 requestId');
    }
    if (kind !== 'draw' && (kind !== 'buy' || !ROLE_IDS.includes(role))) throw new ProfileError(400, '请选择有效角色');
    const request = digest(requestId);
    return this.transaction(() => {
      const old = this.receipt.get(id, request);
      if (old) {
        if (old.kind !== kind || (kind === 'buy' && old.role !== role)) throw new ProfileError(409, '请求号已用于其他操作');
        return {role: old.role, snowflakes: old.balance, owned: this.owned(id, old.rowid)};
      }
      const owned = this.owned(id);
      const pool = ROLE_IDS.filter(r => !owned.includes(r));
      if (!pool.length) throw new ProfileError(409, '已集齐所有角色');
      if (kind === 'buy' && owned.includes(role)) throw new ProfileError(409, '已经拥有该角色');
      const snowflakes = this.balance.get(id).snowflakes - PRICES[kind];
      if (snowflakes < 0) throw new ProfileError(409, '雪花不足');
      const selected = kind === 'draw' ? pool[randomInt(pool.length)] : role;
      this.change.run(-PRICES[kind], id);
      this.db.prepare('INSERT INTO purchases VALUES(?,?,?,?,?)').run(id, request, kind, selected, snowflakes);
      return {role: selected, snowflakes, owned: [...owned, selected]};
    });
  }

  reward(game, seats, ranking) {
    const eligible = seats.filter(s => s.owner && !s.afk && s.kind !== 'bot');
    if (!eligible.length) return {};
    const divisor = seats.some(s => s.kind === 'bot') ? 2 : 1;
    return this.transaction(() => {
      const awards = {};
      for (const seat of eligible) {
        const {place} = ranking.find(row => row.id === seat.id);
        const amount = Math.floor((10 + (place === 1 ? 15 : place === 2 ? 5 : 0)) / divisor);
        if (this.credit.run(game, seat.owner, amount).changes) this.change.run(amount, seat.owner);
        awards[seat.id] = amount;
      }
      return awards;
    });
  }
}
