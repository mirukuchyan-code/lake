// This database contains entitlements and instructions, never balances.
import {createHash, randomInt, randomUUID, timingSafeEqual} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Store, ProfileError} from './profiles.mjs';
import {ROLE_IDS, STARTER_ROLES} from './engine.mjs';

const digest = s => createHash('sha256').update(s).digest();
const validId = s => typeof s === 'string' && s.length <= 128 && !!s && s.trim() === s && !/[\x00-\x1f]/.test(s);

function reject(status, code, refundRequired = false) {
  const error = new ProfileError(status, code);
  error.extra = {code, refundRequired};
  throw error;
}

export function identity({accountId, ownerId}) {
  if (!validId(accountId) || !validId(ownerId)) reject(400, 'identity_required');
  return {owner: accountId, household: digest(ownerId).toString('hex')};
}

export class AISay extends Store {
  #auth;
  constructor(dir, key, now, config = JSON.parse(readFileSync(new URL('./aisay.json', import.meta.url)))) {
    if (!key || /\s/.test(key)) throw new Error('AISay 模式需要服务端密钥 LAKE_DEEDS_AISAY_KEY');
    const {prices, awards, dailyLimit, orderSeconds} = config;
    const values = [prices.draw, prices.buy, orderSeconds, awards.first, awards.second, awards.other, dailyLimit];
    if (!values.every((n,i) => Number.isSafeInteger(n) && n >= (i<3 ? 1 : 0))) {
      throw new Error('aisay.json 价格、有效期或奖励设置有误');
    }
    super(dir, 'aisay.sqlite', `
      CREATE TABLE orders (
        id TEXT PRIMARY KEY, account TEXT NOT NULL, household TEXT NOT NULL, request TEXT NOT NULL,
        kind TEXT NOT NULL, wanted TEXT, amount INTEGER NOT NULL, expires INTEGER NOT NULL,
        UNIQUE(account, request)
      ) STRICT;
      CREATE TABLE unlocks (
        seq INTEGER PRIMARY KEY, order_id TEXT NOT NULL UNIQUE REFERENCES orders(id),
        account TEXT NOT NULL, role TEXT NOT NULL, UNIQUE(account,role)
      ) STRICT;
      CREATE TABLE payouts (
        game TEXT NOT NULL, player TEXT NOT NULL, account TEXT, day TEXT NOT NULL,
        grant_id TEXT NOT NULL UNIQUE, amount INTEGER NOT NULL, reason TEXT NOT NULL,
        PRIMARY KEY(game,player), UNIQUE(game,account)
      ) STRICT;
      CREATE INDEX daily ON payouts(account,day) WHERE amount>0;
    `);
    this.#auth = digest('Bearer '+key);
    this.now = now;
    this.config = config;
  }

  authorize(header) {
    if (!header || !timingSafeEqual(this.#auth, digest(header))) reject(401, 'service_auth_required');
  }

  prepare() {
    this.roles = this.db.prepare('SELECT role FROM unlocks WHERE account=? AND seq<=? ORDER BY seq');
    this.byRequest = this.db.prepare('SELECT * FROM orders WHERE account=? AND request=?');
    this.byId = this.db.prepare('SELECT * FROM orders WHERE id=?');
    this.result = this.db.prepare('SELECT seq,role FROM unlocks WHERE order_id=?');
    this.byGame = this.db.prepare(`SELECT player AS playerId,account AS accountId,day,grant_id AS grantId,amount,reason
      FROM payouts WHERE game=? ORDER BY player`);
    this.daily = this.db.prepare('SELECT count(*) AS n FROM payouts WHERE account=? AND day=? AND amount>0');
  }

  owned(account, seq=Number.MAX_SAFE_INTEGER) {
    return [...STARTER_ROLES, ...this.roles.all(account, seq).map(r=>r.role)];
  }

  quote(body) {
    const {owner, household} = identity(body);
    const {requestId, kind, role = null} = body;
    if (!validId(requestId)) reject(400, 'request_id_required');
    if (kind === 'buy' ? !ROLE_IDS.includes(role) : kind !== 'draw' || role !== null) reject(400, 'invalid_product');
    return this.transaction(() => {
      const old = this.byRequest.get(owner, requestId);
      if (old) {
        if (old.household !== household || old.kind !== kind || old.wanted !== role) reject(409, 'request_conflict');
        const status = this.result.get(old.id) ? 'confirmed' : this.now()>=old.expires ? 'expired' : 'pending';
        return {orderId:old.id, amount:old.amount, expiresAt:old.expires, status};
      }
      const roles = this.owned(owner);
      if (roles.includes(role)) reject(409, 'already_owned');
      if (roles.length===ROLE_IDS.length) reject(409, 'complete');
      const orderId = randomUUID();
      const amount = this.config.prices[kind];
      const expiresAt = this.now()+1000*this.config.orderSeconds;
      this.db.prepare('INSERT INTO orders VALUES(?,?,?,?,?,?,?,?)')
        .run(orderId,owner,household,requestId,kind,role,amount,expiresAt);
      return {orderId, amount, expiresAt, status:'pending'};
    });
  }

  confirm(body) {
    const {owner, household} = identity(body);
    const {orderId, amount, paid} = body;
    if (paid !== true || !validId(orderId)) reject(400, 'paid_order_required');
    return this.transaction(() => {
      const order = this.byId.get(orderId);
      if (!order) reject(404,'unknown_order');
      if (owner !== order.account || household !== order.household) reject(403,'identity_mismatch');
      if (amount !== order.amount) reject(409,'amount_mismatch');
      // A lost response may be retried after expiry or other purchases.
      const old = this.result.get(orderId);
      if (old) return {orderId, role:old.role, owned:this.owned(owner, old.seq)};
      if (this.now()>=order.expires) reject(410,'expired',true);
      const owned = this.owned(owner);
      if (owned.includes(order.wanted)) reject(409,'already_owned',true);
      const pool = ROLE_IDS.filter(id=>!owned.includes(id));
      if (!pool.length) reject(409,'complete',true);
      const role = order.wanted ?? pool[randomInt(pool.length)];
      this.db.prepare('INSERT INTO unlocks(order_id,account,role) VALUES(?,?,?)').run(orderId,owner,role);
      return {orderId, role, owned:[...owned,role]};
    });
  }

  settlement(game) {
    const grants = this.byGame.all(game);
    if (!grants.length) reject(404,'settlement_not_found');
    return {batchId:game, grants};
  }

  settle({rewardId, seats, closedAt, game}) {
    const day = new Date(closedAt+8*3600000).toISOString().slice(0,10);
    const mixed = seats.some(s=>s.kind==='bot');
    const households = new Set(seats.filter(s=>s.kind!=='bot').map(s=>s.household));
    const {awards, dailyLimit} = this.config;
    return this.transaction(() => {
      if (this.byGame.get(rewardId)) return this.settlement(rewardId);
      const insert = this.db.prepare('INSERT INTO payouts VALUES(?,?,?,?,?,?,?)');
      for (const seat of seats) {
        let amount = 0, reason;
        if (seat.kind==='bot') reason = 'bot';
        else if (seat.afk) reason = 'afk';
        else if (households.size<2) reason = 'same_owner';
        else if (this.daily.get(seat.owner,day).n>=dailyLimit) reason = 'daily_limit';
        else {
          const {place} = game.ranking.find(r=>r.id===seat.id);
          reason = place===1 ? 'first' : place===2 ? 'second' : 'other';
          amount = awards[reason];
          if (mixed) {
            amount = Math.floor(amount/2);
            reason += '_half';
          }
        }
        insert.run(rewardId,seat.id,seat.owner ?? null,day,randomUUID(),amount,reason);
      }
      return this.settlement(rewardId);
    });
  }
}
