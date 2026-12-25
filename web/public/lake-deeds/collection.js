// 雪湖地契 · 角色图鉴、收藏与钥匙辅助逻辑（纯函数，无 DOM 依赖，便于复用与单测）

export const PROFILE_KEY_STORAGE = 'lake-deeds:profileKey';

function firstNonEmptyStr(...values) {
  for (const v of values) {
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

function firstValidNum(...values) {
  for (const v of values) {
    if (v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0) {
      return Number(v);
    }
  }
  return null;
}

/** 从档案/收藏响应读取数值余额；外部托管且未返回数值时为 null。 */
export function readWalletBalance(payload) {
  if (!payload || typeof payload !== 'object') return null;
  return firstValidNum(payload.balance, payload.snowflakes, payload.coins);
}

/**
 * 从 /board（及可选的档案响应）提取货币名、价格、初始角色及是否由外部管理余额。
 * 不写死货币名称、价格数字或本地钥匙策略。
 */
export function extractEconomyMeta(meta, profile = null) {
  const prices = meta?.prices || {};
  const profilePrices = profile?.prices || {};
  const currency = meta?.currency && typeof meta.currency === 'object' ? meta.currency : {};
  const profileCurrency = profile?.currency && typeof profile.currency === 'object' ? profile.currency : {};
  const currencyName = firstNonEmptyStr(
    profile?.currencyName,
    profileCurrency.name,
    currency.name,
    meta?.currencyName,
    prices.currencyName,
  );
  const currencyIcon = firstNonEmptyStr(
    profile?.currencyIcon,
    profileCurrency.icon,
    currency.icon,
    meta?.currencyIcon,
    prices.currencyIcon,
  );
  const drawCost = firstValidNum(profilePrices.draw, prices.draw, prices.drawCost, prices.gacha);
  const buyCost = firstValidNum(profilePrices.buy, prices.buy, prices.buyCost, prices.direct);
  const externalWallet = Boolean(
    profile?.externalBalance ??
    profile?.externalWallet ??
    profile?.balanceManagedExternally ??
    meta?.externalBalance ??
    meta?.externalWallet ??
    meta?.balanceManagedExternally ??
    currency.external ??
    (meta?.walletMode === 'external') ??
    (profile?.walletMode === 'external'),
  );
  const roleIds = Object.keys(meta?.roles || {});
  const starterRoles = Array.isArray(meta?.starterRoles) && meta.starterRoles.length
    ? meta.starterRoles.filter(id => roleIds.includes(id))
    : roleIds.slice(0, 4);
  return {
    currencyName,
    currencyIcon,
    drawCost,
    buyCost,
    externalWallet,
    starterRoles,
    starterSet: new Set(starterRoles),
  };
}

/** 向后兼容别名 */
export const extractBoardPricing = extractEconomyMeta;

/** 按接口提供的货币名拼接金额文本（如 "30 金币" 或无名时 "30"）。 */
export function formatCurrencyAmount(amount, currencyName = '') {
  const n = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  return currencyName ? `${n} ${currencyName}` : `${n}`;
}

/** 从接口的 role 对象提取名称与技能说明（只显示 name，不保留 title/verse）。 */
export function roleMetaParts(role, id = '') {
  const name = String(role?.name ?? '').trim() || String(id || '');
  return {
    id: String(id || ''),
    name,
    passive: String(role?.passive ?? ''),
    skill: String(role?.skill ?? ''),
    cd: role?.cd ?? null,
  };
}

/** 单行显示名，直接取接口 name。 */
export function roleDisplayLabel(role, id = '') {
  return roleMetaParts(role, id).name;
}

/** 无图时用于印章圆标的单个汉字。 */
export function roleMarkGlyph(role, id = '') {
  const raw = String(role?.name || id || '?').trim();
  return [...raw][0] || '?';
}

/** 计算抽取或直购的花费与剩余余额；externalWallet 且余额由外部托管（balance===null）时允许发起并由后端裁定。 */
export function spendSummary({
  balance = null,
  snowflakes,
  cost = null,
  owned = false,
  unownedCount = 0,
  kind = 'draw',
  currencyName = '',
  externalWallet = false,
}) {
  const rawBal = balance !== undefined ? balance : snowflakes;
  const hasBalance = rawBal !== null && rawBal !== undefined && Number.isFinite(Number(rawBal));
  const current = hasBalance ? Math.max(0, Number(rawBal)) : null;
  const price = cost !== null && cost !== undefined && Number.isFinite(Number(cost)) ? Math.max(0, Number(cost)) : null;

  if (price === null) {
    return {allowed: false, cost: null, balance: current, after: current, reason: '暂未开放'};
  }
  if (kind === 'draw' && unownedCount <= 0) {
    return {allowed: false, cost: price, balance: current, after: current, reason: '已集齐全部角色'};
  }
  if (kind === 'buy' && owned) {
    return {allowed: false, cost: price, balance: current, after: current, reason: '已拥有'};
  }
  if (!hasBalance) {
    if (externalWallet) {
      return {allowed: true, cost: price, balance: null, after: null, reason: `花 ${formatCurrencyAmount(price, currencyName)}`};
    }
    return {allowed: false, cost: price, balance: null, after: null, reason: '余额未知'};
  }
  const after = current - price;
  if (current < price) {
    return {
      allowed: false,
      cost: price,
      balance: current,
      after: 0,
      shortfall: price - current,
      reason: `还差 ${formatCurrencyAmount(price - current, currencyName)}`,
    };
  }
  return {
    allowed: true,
    cost: price,
    balance: current,
    after,
    reason: `花 ${formatCurrencyAmount(price, currencyName)}，剩 ${formatCurrencyAmount(after, currencyName)}`,
  };
}

/** 解析手动粘贴或文件导入的玩家钥匙（支持纯字符串或导出的 JSON）。 */
export function parseImportedKey(rawText) {
  const trimmed = String(rawText ?? '').trim();
  if (!trimmed) return {ok: false, error: '请先输入或选择包含玩家钥匙的文件'};
  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed);
      const candidate = typeof obj?.playerKey === 'string' ? obj.playerKey : (typeof obj?.key === 'string' ? obj.key : '');
      const key = candidate.trim();
      if (!key || /\s/.test(key) || key.length < 8) return {ok: false, error: '备份 JSON 里没有有效的 playerKey'};
      return {ok: true, key};
    } catch {
      return {ok: false, error: 'JSON 格式不对，请粘贴完整备份或直接粘贴钥匙文本'};
    }
  }
  if (/\s/.test(trimmed) || trimmed.length < 8 || trimmed.length > 256) {
    return {ok: false, error: '玩家钥匙格式不对（不能含空格或换行）'};
  }
  return {ok: true, key: trimmed};
}

/** 页面上遮罩展示钥匙，避免截屏或旁观时完整暴露。 */
export function maskPlayerKey(key) {
  const s = String(key ?? '').trim();
  if (!s) return '';
  if (s.length <= 10) return `${s.slice(0, 2)}••••${s.slice(-2)}`;
  return `${s.slice(0, 6)}••••••${s.slice(-4)}`;
}

/**
 * 抽取 / 直购防连点与同次请求幂等锁：
 * - inFlight 期间重复点击直接忽略（返回 null）
 * - 若网络断开或返回 5xx 未知状态，保留同一个 requestId 供重试，防止重复扣费
 * - 若明确成功或服务端返回 4xx 业务拒绝（如余额不足/已拥有），清除挂起意图
 */
export function createSpendController(makeId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`)) {
  let inFlight = false;
  let pending = null;
  return {
    isBusy: () => inFlight,
    begin(kind, role = '') {
      if (inFlight) return null;
      inFlight = true;
      const sameIntent = pending && pending.kind === kind && pending.role === role;
      const requestId = sameIntent ? pending.requestId : makeId();
      pending = {kind, role, requestId};
      return requestId;
    },
    finish({keepIntent = false} = {}) {
      inFlight = false;
      if (!keepIntent) pending = null;
    },
    reset() {
      inFlight = false;
      pending = null;
    },
  };
}

/** 按图鉴筛选页签过滤角色 ID 列表（all | owned | locked）。 */
export function filterRoleIds(roleIds = [], ownedSet = new Set(), filter = 'all') {
  const ids = Array.isArray(roleIds) ? roleIds : [];
  const owned = ownedSet instanceof Set ? ownedSet : new Set(ownedSet || []);
  if (filter === 'owned') return ids.filter(id => owned.has(id));
  if (filter === 'locked') return ids.filter(id => !owned.has(id));
  return [...ids];
}

/** 把图鉴页码限制在 [0, total - 1] 范围内。 */
export function clampRoleIndex(index, total) {
  const len = Number.isFinite(Number(total)) ? Math.max(0, Math.floor(Number(total))) : 0;
  if (len <= 0) return 0;
  const n = Number.isFinite(Number(index)) ? Math.floor(Number(index)) : 0;
  return Math.max(0, Math.min(len - 1, n));
}

/** 按步进（-1 / +1）切换图鉴页码，到达首尾时停在边界。 */
export function stepRoleIndex(index, delta, total) {
  const len = Number.isFinite(Number(total)) ? Math.max(0, Math.floor(Number(total))) : 0;
  if (len <= 0) return 0;
  const step = Number.isFinite(Number(delta)) ? Math.trunc(Number(delta)) : 0;
  return clampRoleIndex(clampRoleIndex(index, len) + step, len);
}

/** 刷新或购买后定位图鉴卡片：优先保留原角色 ID，若不在当前筛选则夹紧到相邻位置。 */
export function resolveCarouselIndex(visibleIds = [], {preferredRoleId = '', fallbackIndex = 0} = {}) {
  if (!Array.isArray(visibleIds) || !visibleIds.length) return 0;
  if (preferredRoleId) {
    const found = visibleIds.indexOf(preferredRoleId);
    if (found >= 0) return found;
  }
  return clampRoleIndex(fallbackIndex, visibleIds.length);
}

/** 格式化「3/14」页码文本。 */
export function formatRolePageLabel(index, total) {
  const len = Number.isFinite(Number(total)) ? Math.max(0, Math.floor(Number(total))) : 0;
  if (len <= 0) return '0/0';
  return `${clampRoleIndex(index, len) + 1}/${len}`;
}

/** 根据水平滑动距离与速度（px/ms，左滑为负、右滑为正）计算松手后的目标页码。 */
export function decideSwipeTarget({index = 0, total = 0, deltaX = 0, velocityX = 0, width = 300} = {}) {
  const len = Number.isFinite(Number(total)) ? Math.max(0, Math.floor(Number(total))) : 0;
  if (len <= 0) return 0;
  const cur = clampRoleIndex(index, len);
  const w = Number.isFinite(Number(width)) && Number(width) > 0 ? Number(width) : 300;
  const dx = Number.isFinite(Number(deltaX)) ? Number(deltaX) : 0;
  const vx = Number.isFinite(Number(velocityX)) ? Number(velocityX) : 0;
  const threshold = Math.min(72, Math.max(36, w * 0.18));
  if (dx <= -threshold || (dx <= -18 && vx <= -0.32)) return stepRoleIndex(cur, 1, len);
  if (dx >= threshold || (dx >= 18 && vx >= 0.32)) return stepRoleIndex(cur, -1, len);
  return cur;
}
