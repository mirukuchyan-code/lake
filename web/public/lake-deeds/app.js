// 雪湖地契网页：大厅、看桌、人类入座出手。规则全在服务端，这里只画和转发。
import {seating} from './lobby.js';
import {
  PROFILE_KEY_STORAGE,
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
} from './collection.js';

const API = location.pathname.includes('/static/') ? '/api/lake-deeds' : '';
const COLORS = ['#e2725b', '#4a7fd6', '#d9a521', '#8e5cc8', '#2f9e74', '#d4547f'];
const $ = id => document.getElementById(id);

let meta = null; // /board
let roomId = null;
let watchToken = 0;
let lastView = null;
let lastRoom = null;
let lastChat = null;
let replay = null; // 回放中：{total, at, speed}
let profileState = {owned: null, balance: null, raw: null, loaded: false, error: null};
let sheetMode = null; // null | 'roles' | 'profile' | 'guide' | 'rank' | 'cell'
let roleFilter = 'all'; // 'all' | 'owned' | 'locked'
let rolePageIndex = 0;
let roleSelectedId = '';
let roleVisibleIds = [];
let roleDragCleanup = null;
let keyVisible = false;
let revealTimer = null;
let lastFinishedKey = null;
let createProfileBusy = false;
const spendCtrl = createSpendController();
const boardNow = () => lastView?.board ?? meta.board;
// 樱花图上每块空名牌的位置（量自原图，单位是棋盘宽高的百分比：左、上、宽、高）
const SAKURA_PLATES = [[87.66,96.42,8.66,2.49],[73.55,96.42,8.61,2.49],[59.7,96.42,8.45,2.49],[45.64,96.42,8.71,2.9],[31.54,96.42,8.92,2.9],[17.84,96.42,8.56,2.49],[3.58,96.42,8.71,2.49],[3.63,81.96,8.61,2.49],[3.58,68.01,8.66,2.95],[3.68,54.07,8.51,2.54],[3.53,40.12,8.82,2.49],[3.63,26.18,8.61,2.54],[3.63,12.29,8.61,2.49],[17.79,12.29,8.61,2.49],[31.79,12.29,8.56,2.49],[45.7,12.29,8.51,2.49],[59.6,12.29,8.66,2.9],[73.5,12.29,8.61,2.49],[87.71,12.29,8.56,2.49],[87.71,26.18,8.56,2.54],[87.71,40.12,8.56,2.49],[87.71,54.07,8.56,2.54],[87.6,68.01,8.71,2.95],[87.6,81.96,8.71,2.95]];
// 樱花图换了地名：弹出来的说明也跟着换（规则引擎给的词表，长词先换）
function themed(text) {
  const words = curWords;
  if (!words || !roomId) return text;
  let out = String(text);
  for (const k of Object.keys(words).sort((a, b) => b.length - a.length)) out = out.split(k).join(words[k]);
  return out;
}
const rentBase = cell => Math.round(cell.price / 4);
const lightPrice = cell => Math.round(cell.price / 2);

// 图鉴用的小图标和说明，规则数字都从 /board 来。
const CAT_SVG = '<svg class="lake-cat" viewBox="0 0 64 56" aria-hidden="true"><path d="M14 52c-4 0-6-3-5-7 1-6 4-12 9-16l-2-12c0-2 2-3 3-2l8 8c3-1 7-1 10 0l8-8c1-1 3 0 3 2l-2 12c5 4 8 10 9 16 1 4-1 7-5 7z" fill="#2b2f36"/><circle cx="25" cy="36" r="2.6" fill="#f4d27a"/><circle cx="39" cy="36" r="2.6" fill="#f4d27a"/><path d="M55 49c6-2 8-9 4-13" stroke="#2b2f36" stroke-width="4" fill="none" stroke-linecap="round"/></svg>';
// 美术：一整套水彩小图，都在 art/ 下
// 樱花局换樱花那套图（art/sakura/ 里有的才换；角色、骰子、奖章两张图共用）
let curMap = 'fixed';
let curWords = null;
const SAKURA_ART = new Set(['card-back', 'gift', 'lamp', 'stamp', 'item-skate', 'item-sled', 'item-warmer', 'item-pass', 'item-pick', 'item-lantern', 'item-deed',
  'spirit-luck', 'spirit-frost', 'spirit-monster', 'season-snow', 'season-lantern', 'season-blizzard', 'season-thaw', 'token-0', 'token-1', 'token-2', 'token-3', 'token-4', 'token-5',
  'role-fisher', 'role-lamplighter', 'role-merchant', 'role-sledder', 'role-keeper', 'role-fox']);
const img = (name, cls = '') => `<img class="art-ico ${cls}" src="art/${curMap === 'sakura' && SAKURA_ART.has(name) ? 'sakura/' : ''}${name}.webp" alt="" draggable="false">`;
const ITEM_IDS_UI = ['skate', 'sled', 'warmer', 'pass', 'pick', 'lantern', 'deed'];
const ITEM_ICON = new Proxy({}, {get: (_, id) => (ITEM_IDS_UI.includes(id) ? img(`item-${id}`) : undefined)});
const AWARD_ART = {'最大地主': 'award-lands', '灯王': 'award-lamps', '道具达人': 'award-items', '交租王': 'award-rent'};
const SPIRIT_TIP = {luck: '福灵：经过就跟上你，你收的租 ×1.5', frost: '霜灵：经过就跟上你，你交的租 ×1.5', monster: '雪怪：停在这格被抢一成半现金'};
const roamArt = id => `<span class="roam" title="${themed(SPIRIT_TIP[id])}">${img(`spirit-${id}`)}</span>`;
const WHEN_TEXT = {move: '掷完骰子、还没走的时候', roll: '轮到你、掷骰之前', ice: '困在冰窟里的时候', rent: '踩到别人的地、要交租的时候', manage: '回合最后整理的时候'};
const SNOW_ROLE_ART = new Set([
  'fisher', 'lamplighter', 'merchant', 'sledder', 'keeper', 'fox',
  'ferryman', 'courier', 'storyteller', 'builder', 'sculptor', 'drinker', 'catkeeper', 'gambler',
]);
const roleIconHtml = (id, cls = 'avatar') => {
  const role = meta?.roles?.[id];
  if (!role && !SNOW_ROLE_ART.has(id)) return undefined;
  const glyph = escapeHtml(roleMarkGlyph(role, id));
  if (curMap === 'sakura') {
    if (SNOW_ROLE_ART.has(id) || SAKURA_ART.has(`role-${id}`)) return img(`role-${id}`, cls);
    return `<span class="role-mark">${glyph}</span>`;
  }
  if (SNOW_ROLE_ART.has(id)) return img(`role-${id}`, cls);
  return `<span class="role-mark snow-seal">${glyph}</span>`;
};
const ROLE_ICON = new Proxy({}, {get: (_, id) => roleIconHtml(id)});
const SPECIAL = {
  start: {icon: '⚓', short: '经过领钱', text: r => `起点。每次经过或停在这里领 ${r.passBonus}（暴风雪季只领 100）。`},
  shop: {icon: '🛍️', short: '买道具', text: () => '停在这里能挑一件道具买，商人多看一件还打八折。'},
  ice: {icon: '🕳️', short: '困一轮', text: r => `掉进来要停一轮。下回合可以付 ${r.iceFee} 出来，或用暖手宝免费出来，或者等。`},
  star: {icon: '✨', short: '送道具', text: () => '停在这里许个愿，白送一件随机道具。'},
  card: {icon: img('card-back', 'card-ico'), short: '抽卡', text: () => '抽一张潮风卡：可能捡钱、丢钱、被吹走，也可能拿到道具包。'},
};
const itemChip = (id, n = 1) => `<button class="chip" data-item="${id}">${ITEM_ICON[id] ?? '🎁'} ${escapeHtml(themed(meta.items[id]?.name ?? id))}${n > 1 ? `×${n}` : ''}</button>`;
function actionIcon(action) {
  const [verb, arg] = action.split(':');
  if (verb === 'use' || verb === 'shop') return ITEM_ICON[arg] ?? '';
  if (verb.startsWith('skate')) return ITEM_ICON.skate;
  return {sled: ITEM_ICON.sled, lantern: ITEM_ICON.lantern, pick: ITEM_ICON.pick, deed: ITEM_ICON.deed, roll: img('dice'), go: '👣', buy: '🏠', light: img('lamp'), duel: '⚔️', skill: '✨', role: ROLE_ICON[arg] ?? '', pay: '💰', end: '✅', path: img('stamp')}[verb] ?? '';
}

function openSheet(title, html, mode = null) {
  if (roleDragCleanup) { roleDragCleanup(); roleDragCleanup = null; }
  sheetMode = mode;
  $('sheet-title').textContent = themed(title);
  $('sheet-body').innerHTML = themed(html);
  $('sheet').classList.remove('hidden');
  $('sheet-body').scrollTop = 0;
}
function closeSheet() {
  if (roleDragCleanup) { roleDragCleanup(); roleDragCleanup = null; }
  sheetMode = null;
  $('sheet').classList.add('hidden');
}

function itemHtml(id) {
  const it = meta.items[id];
  return `<div class="entry"><div class="big">${ITEM_ICON[id] ?? '🎁'}</div><div><b>${escapeHtml(it.name)}</b> <span class="tag">小铺 ${it.price}</span><br>${escapeHtml(it.text)}<br><span class="when">什么时候用：${WHEN_TEXT[it.when] ?? it.when}</span></div></div>`;
}

function guideHtml() {
  const r = meta.rules || {};
  const items = Object.keys(meta.items).map(itemHtml).join('');
  const specials = Object.entries(SPECIAL).map(([kind, x]) => {
    const name = boardNow().find(c => c.kind === kind)?.name ?? kind;
    return `<div class="entry"><div class="big">${x.icon}</div><div><b>${escapeHtml(name)}</b><br>${escapeHtml(x.text(r))}</div></div>`;
  }).join('');
  const districts = Object.entries(meta.districts).map(([key, d]) => {
    const lots = boardNow().map((c, pos) => ({...c, pos})).filter(c => c.district === key);
    return `<div class="entry"><div class="swatch" style="background:${d.color}"></div><div><b>${escapeHtml(d.name)}</b>（${lots.length} 块）<br><span class="when">${lots.map(c => `${escapeHtml(c.name)} 价 ${c.price} · 租 ${rentBase(c)}`).join('；')}</span></div></div>`;
  }).join('');
  const roles = Object.entries(meta.roles || {}).map(([id, x]) => {
    const p = roleMetaParts(x, id);
    return `<div class="entry"><div class="big">${ROLE_ICON[id] ?? '🙂'}</div><div><b>${escapeHtml(p.name)}</b><br>被动：${escapeHtml(p.passive)}<br>技能：${escapeHtml(p.skill)}（用完等 ${p.cd} 轮）</div></div>`;
  }).join('');
  const seasons = (meta.seasons || []).map(x => `<div class="entry"><div class="big">${img(`season-${x.id}`)}</div><div><b>${escapeHtml(x.name)}</b><br>${escapeHtml(x.text)}</div></div>`).join('');
  const rent = r.lightRent ? `空地租金是地价的四分之一；一个片区的地全是你的，租金翻倍。点一盏灯租金 ×${r.lightRent[1]}，两盏 ×${r.lightRent[2]}，最多 ${r.maxLights} 盏。` : '';
  return `
  <section><h4>三句话学会</h4><ol class="steps">
    <li>轮到你就掷骰子绕湖走。停在没人买的地，可以买下来。</li>
    <li>别人停在你的地上要给你交租。在自己的地上点暖灯，租金涨很多。</li>
    <li>走满回合，比身家（现金 + 地 + 灯），最多的赢。钱交不起就破产出局。</li>
  </ol><p class="when">${rent}每次只要点下面的按钮，按钮上写着这一步会发生什么。</p></section>
  <section><h4>两种玩法</h4>
    <div class="entry"><div class="big">💰</div><div><b>经典：比身家</b><br>走满回合，现金 + 地 + 灯 + 奖章最多的赢。终局发四枚奖章：最大地主 +300，灯王、道具达人、交租王各 +200。<div class="medals">${Object.values(AWARD_ART).map(a => img(a)).join('')}</div></div></div>
    <div class="entry"><div class="big">${img('stamp')}</div><div><b>抢${escapeHtml(meta.centerName ?? '湖心亭')}</b><br>每条边正中间是<b>路口</b>（格子上有 ⤵）。回合开始站在路口，可以花 ${r.laneToll ?? 100} 拐进小路（之后每次多 ${r.laneTollStep ?? 50}）。小路 ${meta.laneLen ?? 2} 格，要<b>正好</b>走到第 ${(meta.laneLen ?? 2) + 1} 步才到亭子，多了往回退。到一次盖一个章，先盖够 1–4 个章（开局选）的人赢。到了亭子坐船回码头，还送一件道具。冰鞋和雪橇在这里特别好用。</div></div>
    <div class="entry"><div class="big">😴</div><div><b>没钱了怎么办</b>（开局选）<br>出局：直接淘汰。歇一歇：地都还给湖，回码头歇 ${r.restRounds ?? 3} 轮，再带着 ${r.startCash ?? 1500} 回来，道具和章都留着。抢湖心亭默认是歇一歇。</div></div>
  </section>
  <section><h4>随机地图</h4><p class="when">开局选「随机地图」，四个角不动，六个片区整块换位置（贵地可能就在码头边上），两张潮风卡也随机放。每局都不一样，点格子看就行。</p></section>
  <section><h4>道具（最多带 ${r.maxItems ?? 5} 件）</h4><p class="when gift-line">${img('gift')}道具从观星台、潮风卡、暖屋小铺拿，每 ${r.giftEvery ?? 5} 轮人人还送一件。能用的时候，按钮里会自己出现。</p>${items}</section>
  <section><h4>四个角和潮风</h4>${specials}</section>
  <section><h4>地图：六个片区</h4><p class="when">格子顶上的色条就是片区颜色。格子里 ● 是暖灯，❄ 是被冰镐冻住（冻住收不到租），描边颜色是地主。</p>${districts}</section>
  <section><h4>角色（开局二选一）</h4><p class="when">默认从自己拥有的角色里给 2 个挑（访客与机器人用初始 4 位），建房也可设为全角色开放。<button type="button" class="ghost" data-open-roles="1" style="margin-left:6px">打开角色图鉴</button></p>${roles}</section>
  <section><h4>湖上会动的东西</h4>
    <div class="entry"><div class="big">${img('spirit-luck')}</div><div><b>福灵</b>：${escapeHtml(meta.spirits?.luck?.text ?? '')}。好东西，经过就跟上你。</div></div>
    <div class="entry"><div class="big">${img('spirit-frost')}</div><div><b>霜灵</b>：${escapeHtml(meta.spirits?.frost?.text ?? '')}。坏东西，能躲就躲。</div></div>
    <div class="entry"><div class="big">${img('spirit-monster')}</div><div><b>雪怪</b>：暴风雪季从冰窟爬出来乱走。跟它停在一格，被抢走现金的 ${Math.round((r.monsterTake ?? 0.15) * 100)}%。有冰镐可以把它赶走，还能领 ${r.monsterBounty ?? 150} 赏金。</div></div>
    <div class="entry"><div class="big">⚔️</div><div><b>对决</b>：停在有别人的格子，可以找他掷骰比大小，赢的拿 ${r.duelStake ?? 100}。</div></div>
  </section>
  <section><h4>四个季节</h4>${seasons}</section>`;
}

function laneHtml(fork, step) {
  const lane = meta.lanes[fork];
  const view = lastView;
  const here = (view?.players || []).filter(p => p.lane && p.lane.fork === fork && p.lane.step === step).map(p => escapeHtml(p.name));
  const left = meta.laneLen + 1 - step;
  return `<p>🏯 ${escapeHtml(lane.name)}第 ${step} 格。离${escapeHtml(meta.centerName)}还差 ${left} 步，要正好掷到 ${left}，多了往回退。</p><p class="when">小路上不交租，雪怪和湖灵也进不来。</p>${here.length ? `<p class="when">站在这里：${here.join('、')}</p>` : ''}`;
}
function centerHtml() {
  const view = lastView;
  const stamps = (view?.players || []).map(p => `${escapeHtml(p.name)} ${p.hearts ?? 0}/${view.goal} 个章`).join('，');
  return `<p>🏯 ${escapeHtml(meta.centerName)}。从四个路口拐进小路，正好走到这里就盖一个章，先盖够的人赢。</p>${stamps ? `<p class="when">现在：${stamps}</p>` : ''}`;
}

function cellHtml(pos) {
  const cell = boardNow()[pos];
  const view = lastView;
  const r = meta.rules || {};
  const nameOf = id => view?.players?.find(p => p.id === id)?.name ?? id;
  const here = (view?.players || []).filter(p => !p.out && p.pos === pos).map(p => escapeHtml(p.name));
  const extra = [];
  if (view?.spirits?.luck === pos) extra.push('福灵在这里：经过就跟上你，你收的租 ×1.5');
  if (view?.spirits?.frost === pos) extra.push('霜灵在这里：经过会缠上你，你交的租 ×1.5');
  if (view?.monster === pos) extra.push('雪怪在这里：停在这格会被抢钱');
  let body;
  if (cell.kind === 'lot') {
    const d = meta.districts[cell.district];
    const owner = view?.owners?.[pos];
    const lights = view?.lights?.[pos] || 0;
    const lines = [
      `<span class="swatch inline" style="background:${d.color}"></span>${escapeHtml(d.name)}片区`,
      `地价 ${cell.price}，空地租金 ${rentBase(cell)}，点一盏灯要 ${lightPrice(cell)}`,
      owner ? `地主：${escapeHtml(nameOf(owner))}，${lights ? `点了 ${lights} 盏灯，` : ''}现在踩上去交 <b>${view.rents?.[pos] ?? '?'}</b>` : '还没人买，停上来就能买',
    ];
    if (view?.frozen?.[pos]) lines.push(`❄ 被冻住了，第 ${view.frozen[pos]} 轮才化开，这之前收不到租`);
    body = lines.map(l => `<p>${l}</p>`).join('');
  } else {
    const x = SPECIAL[cell.kind];
    body = `<p>${x.icon} ${escapeHtml(x.text(r))}</p>`;
  }
  if (view?.mode === 'race' && meta.forks?.includes(pos)) {
    const toll = r.laneToll ?? 100;
    body += `<p>⤵ 这里是路口：回合开始站在这里，可以花 ${toll} 起拐进${escapeHtml(meta.lanes[pos].name)}，往${escapeHtml(meta.centerName)}走。</p>`;
  }
  return `${body}${extra.map(t => `<p>${escapeHtml(t)}</p>`).join('')}${here.length ? `<p class="when">站在这里：${here.join('、')}</p>` : ''}`;
}

async function api(path, body) {
  const options = body === undefined ? {} : {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)};
  const seat = roomId && seatOf(roomId);
  if (seat && body === undefined) options.headers = {'x-seat-token': seat.token};
  const response = await fetch(API + path, options);
  const data = await response.json().catch(() => ({error: `服务返回 ${response.status}`}));
  if (!response.ok) throw Object.assign(new Error(data.error || '出错了'), {data, status: response.status});
  return data;
}

const seatKey = id => `lake-deeds:seat:${id}`;
const seatOf = id => { try { return JSON.parse(localStorage.getItem(seatKey(id))); } catch { return null; } };
const saveSeat = (id, seat) => localStorage.setItem(seatKey(id), JSON.stringify(seat));
const getProfileKey = () => { if (meta?.externalWallet) return ''; try { return localStorage.getItem(PROFILE_KEY_STORAGE) || ''; } catch { return ''; } };
const setProfileKey = key => {
  if (key) localStorage.setItem(PROFILE_KEY_STORAGE, key);
  else localStorage.removeItem(PROFILE_KEY_STORAGE);
};
const ownedSetNow = () => {
  if (profileState.loaded && Array.isArray(profileState.owned)) return new Set(profileState.owned);
  return extractEconomyMeta(meta, profileState.raw).starterSet;
};
const economyNow = () => extractEconomyMeta(meta, profileState.raw);

function formatBalanceBadge(amount, econ) {
  const txt = formatCurrencyAmount(amount, econ.currencyName);
  return econ.currencyIcon ? `${econ.currencyIcon} ${txt}` : txt;
}

function renderProfileBar() {
  if (!meta) return;
  const econ = economyNow();
  const total = Object.keys(meta.roles || {}).length;
  const key = getProfileKey();
  const snowEl = $('profile-snow');
  const ownedEl = $('profile-owned');
  const keyBtn = $('open-profile');

  if (econ.externalWallet) {
    snowEl.classList.add('hidden');
    keyBtn.classList.add('hidden');
    ownedEl.textContent = `已拥有 ${ownedSetNow().size}/${total} 角色`;
    return;
  }

  keyBtn.classList.remove('hidden');
  snowEl.classList.remove('hidden');
  if (!key) {
    snowEl.textContent = formatBalanceBadge(0, econ);
    snowEl.classList.remove('warn');
    ownedEl.textContent = `未建档 · 初始 ${econ.starterRoles.length}/${total}`;
  } else if (profileState.error && !profileState.loaded) {
    snowEl.textContent = '⚠️ 档案待核';
    snowEl.classList.add('warn');
    ownedEl.textContent = '点「档案钥匙」检查';
  } else {
    snowEl.textContent = formatBalanceBadge(profileState.balance ?? 0, econ);
    snowEl.classList.remove('warn');
    ownedEl.textContent = `已拥有 ${ownedSetNow().size}/${total} 角色`;
  }
}

async function refreshCollection({silent = false} = {}) {
  const econ = economyNow();
  const key = getProfileKey();
  if (!key && !econ.externalWallet) {
    profileState = {owned: null, balance: null, raw: null, loaded: false, error: null};
    renderProfileBar();
    return null;
  }
  try {
    const res = await api('/collection', key ? {playerKey: key} : {});
    profileState = {owned: res.owned || [], balance: readWalletBalance(res), raw: res, loaded: true, error: null};
  } catch (error) {
    profileState = {...profileState, error: error.message};
    if (!silent && sheetMode === 'roles') showRolesMessage(error.message, false);
  }
  renderProfileBar();
  if (sheetMode === 'roles') renderRolesSheetBody();
  if (sheetMode === 'profile') renderProfileSheetBody();
  return profileState;
}

async function createNewProfile({stayOnSheet = true} = {}) {
  if (createProfileBusy) return null;
  createProfileBusy = true;
  for (const id of ['roles-create-btn', 'key-create-btn']) {
    const btn = $(id);
    if (btn) btn.disabled = true;
  }
  try {
    const res = await api('/profile', {});
    if (res.playerKey) setProfileKey(res.playerKey);
    profileState = {owned: res.owned || [], balance: readWalletBalance(res), raw: res, loaded: true, error: null};
    renderProfileBar();
    if (stayOnSheet && sheetMode === 'roles') renderRolesSheetBody('已新建玩家档案，请记得导出备份玩家钥匙');
    else if (stayOnSheet && sheetMode === 'profile') renderProfileSheetBody('已新建玩家档案，请立即复制或导出钥匙备份');
    return res;
  } catch (error) {
    if (sheetMode === 'roles') showRolesMessage(error.message, false);
    else if (sheetMode === 'profile') showProfileMessage(error.message, false);
    else alertBox(error.message);
    return null;
  } finally {
    createProfileBusy = false;
    for (const id of ['roles-create-btn', 'key-create-btn']) {
      const btn = $(id);
      if (btn) btn.disabled = false;
    }
  }
}

function showRolesMessage(msg, ok = false) {
  const box = $('roles-alert');
  if (!box) return;
  box.textContent = msg;
  box.className = `roles-alert${ok ? ' ok' : ''}`;
  box.classList.remove('hidden');
}

function showProfileMessage(msg, ok = false) {
  const box = $('profile-alert');
  if (!box) return;
  box.textContent = msg;
  box.className = `roles-alert${ok ? ' ok' : ''}`;
  box.classList.remove('hidden');
}

const prefersReducedMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

function renderRoleCardHtml(id, role, {owned, isStarter, canSpend, econ, balance}) {
  const parts = roleMetaParts(role, id);
  const badge = isStarter ? '<span class="role-badge starter">初始赠送</span>'
    : owned ? '<span class="role-badge owned">已拥有</span>'
    : '<span class="role-badge">未解锁</span>';
  const buyInfo = spendSummary({
    balance,
    cost: econ.buyCost,
    owned,
    kind: 'buy',
    currencyName: econ.currencyName,
    externalWallet: econ.externalWallet,
  });
  let footer = '';
  if (canSpend && !owned && econ.buyCost !== null) {
    if (buyInfo.allowed) {
      const remainTxt = buyInfo.after !== null ? ` · 剩 ${formatCurrencyAmount(buyInfo.after, econ.currencyName)}` : '';
      footer = `<button type="button" class="role-buy-btn primary" data-buy-role="${escapeHtml(id)}">直购（花 ${escapeHtml(formatCurrencyAmount(buyInfo.cost, econ.currencyName))}${escapeHtml(remainTxt)}）</button>`;
    } else {
      footer = `<button type="button" class="role-buy-btn" disabled>直购需 ${escapeHtml(formatCurrencyAmount(buyInfo.cost, econ.currencyName))}（${escapeHtml(buyInfo.reason)}）</button>`;
    }
  }
  return `<article class="role-card role-card-big${owned ? ' owned' : ''}">
    <div class="role-card-banner">${badge}</div>
    <div class="role-portrait-wrap">
      <span class="role-ava role-ava-big">${roleIconHtml(id, 'avatar') ?? '🙂'}</span>
    </div>
    <div class="role-name role-name-big">${escapeHtml(parts.name)}</div>
    <div class="role-traits">
      <div class="role-trait"><span class="role-trait-tag">被动</span><span class="role-trait-text">${escapeHtml(parts.passive)}</span></div>
      <div class="role-trait"><span class="role-trait-tag">技能</span><span class="role-trait-text">${escapeHtml(parts.skill)}${parts.cd ? `（冷却 ${parts.cd} 轮）` : ''}</span></div>
    </div>
    ${footer ? `<div class="role-card-foot">${footer}</div>` : ''}
  </article>`;
}

function syncRoleCarousel({animate = true} = {}) {
  const track = $('role-carousel-track');
  const total = roleVisibleIds.length;
  if (!track || !total) return;
  rolePageIndex = clampRoleIndex(rolePageIndex, total);
  roleSelectedId = roleVisibleIds[rolePageIndex] || '';
  const useAnim = animate && !prefersReducedMotion();
  if (!useAnim) {
    track.classList.add('no-anim');
  } else if (track.classList.contains('no-anim')) {
    track.classList.remove('no-anim');
    // 先提交一次样式再改 transform，确保拖放松手后能顺滑滑到目标卡片
    void track.offsetWidth;
  }
  track.style.transform = `translate3d(${-rolePageIndex * 100}%, 0, 0)`;

  const prevBtn = $('role-prev');
  const nextBtn = $('role-next');
  if (prevBtn) prevBtn.disabled = rolePageIndex <= 0;
  if (nextBtn) nextBtn.disabled = rolePageIndex >= total - 1;

  const numEl = $('role-page-num');
  if (numEl) numEl.textContent = formatRolePageLabel(rolePageIndex, total);

  for (const dot of $('sheet-body').querySelectorAll('[data-role-dot]')) {
    const active = Number(dot.dataset.roleDot) === rolePageIndex;
    dot.classList.toggle('on', active);
    dot.setAttribute('aria-selected', active ? 'true' : 'false');
  }
  for (const slide of track.querySelectorAll('.role-slide')) {
    const active = Number(slide.dataset.roleSlide) === rolePageIndex;
    slide.setAttribute('aria-hidden', active ? 'false' : 'true');
    slide.inert = !active;
  }
}

function goToRolePage(nextIndex, {animate = true} = {}) {
  if (!roleVisibleIds.length) return;
  rolePageIndex = clampRoleIndex(nextIndex, roleVisibleIds.length);
  syncRoleCarousel({animate});
}

function bindRolesCarouselSwipe(viewport, track) {
  if (!viewport || !track) return () => {};
  let gesture = null;
  let suppressClickUntil = 0;

  const cleanupListeners = () => {
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
    window.removeEventListener('touchmove', onTouchMove);
    window.removeEventListener('touchend', onTouchEnd);
    window.removeEventListener('touchcancel', onTouchCancel);
  };

  const finishDrag = (commit, clientX = null) => {
    if (!gesture) return;
    const g = gesture;
    gesture = null;
    cleanupListeners();
    if (g.axis !== 'x') return;
    const width = viewport.clientWidth || 300;
    const finalDx = clientX !== null ? clientX - g.startX : g.lastDx;
    const dt = Math.max(16, performance.now() - g.prevTime);
    const vx = (finalDx - g.prevDx) / dt;
    if (g.moved) suppressClickUntil = performance.now() + 260;
    const nextIdx = commit
      ? decideSwipeTarget({index: rolePageIndex, total: roleVisibleIds.length, deltaX: finalDx, velocityX: vx, width})
      : rolePageIndex;
    goToRolePage(nextIdx, {animate: true});
  };

  const updateDrag = (clientX, clientY, preventDefault) => {
    if (!gesture) return;
    const dx = clientX - gesture.startX;
    const dy = clientY - gesture.startY;
    if (gesture.axis === null) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dy) > Math.abs(dx)) {
        gesture.axis = 'y';
        return;
      }
      gesture.axis = 'x';
      gesture.moved = true;
      track.classList.add('no-anim');
    }
    if (gesture.axis !== 'x') return;
    preventDefault?.();
    const now = performance.now();
    if (now - gesture.prevTime >= 50) {
      gesture.prevDx = gesture.lastDx;
      gesture.prevTime = gesture.lastTime;
    }
    gesture.lastDx = dx;
    gesture.lastTime = now;
    const total = roleVisibleIds.length;
    const atEdge = (rolePageIndex === 0 && dx > 0) || (rolePageIndex >= total - 1 && dx < 0);
    const shownDx = atEdge ? dx * 0.28 : dx;
    track.style.transform = `translate3d(calc(${-rolePageIndex * 100}% + ${shownDx.toFixed(1)}px), 0, 0)`;
  };

  const startGesture = (source, id, x, y) => {
    const now = performance.now();
    gesture = {source, id, startX: x, startY: y, lastDx: 0, lastTime: now, prevDx: 0, prevTime: now, axis: null, moved: false};
  };

  const onPointerDown = event => {
    if (gesture || roleVisibleIds.length <= 1) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    startGesture('pointer', event.pointerId, event.clientX, event.clientY);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
  };
  const onPointerMove = event => {
    if (!gesture || gesture.source !== 'pointer' || event.pointerId !== gesture.id) return;
    updateDrag(event.clientX, event.clientY, () => event.preventDefault());
  };
  const onPointerUp = event => {
    if (!gesture || gesture.source !== 'pointer' || event.pointerId !== gesture.id) return;
    finishDrag(true, event.clientX);
  };
  const onPointerCancel = event => {
    if (!gesture || gesture.source !== 'pointer' || event.pointerId !== gesture.id) return;
    finishDrag(false);
  };

  // 兜底不支持 PointerEvent 或测试直接派发 TouchEvent 的场景
  const findTouch = list => Array.from(list || []).find(t => t.identifier === gesture?.id);
  const onTouchStart = event => {
    if (gesture || roleVisibleIds.length <= 1 || !event.changedTouches?.length) return;
    const t = event.changedTouches[0];
    startGesture('touch', t.identifier, t.clientX, t.clientY);
    window.addEventListener('touchmove', onTouchMove, {passive: false});
    window.addEventListener('touchend', onTouchEnd);
    window.addEventListener('touchcancel', onTouchCancel);
  };
  const onTouchMove = event => {
    if (!gesture || gesture.source !== 'touch') return;
    const t = findTouch(event.touches) || findTouch(event.changedTouches);
    if (t) updateDrag(t.clientX, t.clientY, () => event.preventDefault());
  };
  const onTouchEnd = event => {
    if (!gesture || gesture.source !== 'touch') return;
    const t = findTouch(event.changedTouches);
    finishDrag(true, t ? t.clientX : null);
  };
  const onTouchCancel = () => {
    if (!gesture || gesture.source !== 'touch') return;
    finishDrag(false);
  };

  const onClickCapture = event => {
    if (performance.now() < suppressClickUntil) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  viewport.addEventListener('pointerdown', onPointerDown);
  viewport.addEventListener('touchstart', onTouchStart, {passive: true});
  viewport.addEventListener('click', onClickCapture, true);

  return () => {
    gesture = null;
    cleanupListeners();
    viewport.removeEventListener('pointerdown', onPointerDown);
    viewport.removeEventListener('touchstart', onTouchStart);
    viewport.removeEventListener('click', onClickCapture, true);
  };
}

function renderRolesSheetBody(notice = '') {
  if (roleDragCleanup) { roleDragCleanup(); roleDragCleanup = null; }
  const key = getProfileKey();
  const econ = economyNow();
  const external = econ.externalWallet;
  const hasProfile = external ? (profileState.loaded || !profileState.error) : Boolean(key && profileState.loaded);
  const allIds = Object.keys(meta?.roles || {});
  const ownedSet = ownedSetNow();
  const unownedIds = filterRoleIds(allIds, ownedSet, 'locked');
  const balance = external ? profileState.balance : (profileState.balance ?? 0);
  const drawInfo = spendSummary({
    balance,
    cost: econ.drawCost,
    unownedCount: unownedIds.length,
    kind: 'draw',
    currencyName: econ.currencyName,
    externalWallet: external,
  });

  const drawLabel = econ.drawCost !== null ? formatCurrencyAmount(econ.drawCost, econ.currencyName) : '暂未开放';
  const buyLabel = econ.buyCost !== null ? formatCurrencyAmount(econ.buyCost, econ.currencyName) : '暂未开放';

  let heroInner = '';
  if (!external && !key) {
    const startIcon = econ.currencyIcon ? `${econ.currencyIcon} ` : '';
    heroInner = `<div class="roles-hero-top">
        <div class="roles-hero-meta"><span class="snow-pill">${escapeHtml(startIcon)}尚未建档</span><span class="owned-pill">访客仅用初始 ${econ.starterSet.size} 位</span></div>
        <div class="roles-hero-btns"><button type="button" id="roles-import-btn" class="ghost">导入钥匙</button></div>
      </div>
      <div class="draw-box">
        <div class="draw-info"><b>新建档案后即可解锁全部角色</b><br>打局即可赚取奖励，抽 1 次 ${escapeHtml(drawLabel)}、直购 ${escapeHtml(buyLabel)}。</div>
        <button type="button" id="roles-create-btn" class="primary draw-btn">新建玩家档案</button>
      </div>`;
  } else if (!hasProfile) {
    heroInner = `<div class="roles-hero-top">
        <div class="roles-hero-meta"><span class="snow-pill warn">⚠️ 档案未读取</span></div>
        <div class="roles-hero-btns"><button type="button" id="roles-refresh-btn" class="ghost">重试</button>${external ? '' : '<button type="button" id="roles-key-btn" class="ghost">钥匙管理</button>'}</div>
      </div>
      <p class="when" style="margin-top:8px">${escapeHtml(profileState.error || '暂时读不到玩家收藏，请重试或检查档案')}</p>`;
  } else {
    let drawBtn = '';
    if (econ.drawCost === null) {
      drawBtn = '<button type="button" id="roles-draw-btn" class="draw-btn" disabled>抽取暂未开放</button>';
    } else if (drawInfo.allowed) {
      const remainTxt = drawInfo.after !== null ? ` 剩 ${formatCurrencyAmount(drawInfo.after, econ.currencyName)}` : '';
      drawBtn = `<button type="button" id="roles-draw-btn" class="primary draw-btn">抽取 1 次（花 ${escapeHtml(formatCurrencyAmount(drawInfo.cost, econ.currencyName))}${escapeHtml(remainTxt)}）</button>`;
    } else {
      drawBtn = `<button type="button" id="roles-draw-btn" class="draw-btn" disabled>${unownedIds.length ? `抽取需 ${escapeHtml(formatCurrencyAmount(drawInfo.cost, econ.currencyName))}（${escapeHtml(drawInfo.reason)}）` : '已集齐全部角色'}</button>`;
    }
    const balPill = external ? '' : `<span class="snow-pill">${escapeHtml(formatBalanceBadge(balance ?? 0, econ))}</span>`;
    const keyBtnHtml = external ? '' : '<button type="button" id="roles-key-btn" class="ghost">钥匙</button>';
    const remainDesc = drawInfo.allowed && drawInfo.after !== null ? `（抽完剩 <b>${escapeHtml(formatCurrencyAmount(drawInfo.after, econ.currencyName))}</b>）` : '';
    const buyDesc = econ.buyCost !== null ? `；也可下方直购（${escapeHtml(buyLabel)}）` : '';
    heroInner = `<div class="roles-hero-top">
        <div class="roles-hero-meta">${balPill}<span class="owned-pill">已拥有 ${ownedSet.size}/${allIds.length}</span></div>
        <div class="roles-hero-btns"><button type="button" id="roles-refresh-btn" class="ghost">刷新</button>${keyBtnHtml}</div>
      </div>
      <div class="draw-box">
        <div class="draw-info"><b>随机抽取</b>：花 <b>${escapeHtml(drawLabel)}</b> 从未拥有的 ${unownedIds.length} 位里等概率抽 1 位${remainDesc}${buyDesc}。</div>
        ${drawBtn}
      </div>`;
  }

  roleVisibleIds = filterRoleIds(allIds, ownedSet, roleFilter);
  rolePageIndex = resolveCarouselIndex(roleVisibleIds, {preferredRoleId: roleSelectedId, fallbackIndex: rolePageIndex});
  roleSelectedId = roleVisibleIds[rolePageIndex] || '';

  let carouselHtml = '<div class="roles-empty"><p class="when">这一类里暂时没有角色。</p></div>';
  if (roleVisibleIds.length) {
    const slidesHtml = roleVisibleIds.map((id, idx) => {
      const cardHtml = renderRoleCardHtml(id, meta.roles[id], {
        owned: ownedSet.has(id),
        isStarter: econ.starterSet.has(id),
        canSpend: hasProfile,
        econ,
        balance,
      });
      return `<div class="role-slide" data-role-slide="${idx}" data-role-id="${escapeHtml(id)}" aria-hidden="${idx === rolePageIndex ? 'false' : 'true'}">${cardHtml}</div>`;
    }).join('');
    const dotsHtml = roleVisibleIds.map((id, idx) => {
      const label = roleDisplayLabel(meta.roles[id], id);
      const active = idx === rolePageIndex;
      return `<button type="button" class="role-dot${active ? ' on' : ''}" data-role-dot="${idx}" role="tab" aria-selected="${active ? 'true' : 'false'}" aria-label="第 ${idx + 1} 位：${escapeHtml(label)}"></button>`;
    }).join('');
    const trackClass = `role-carousel-track${prefersReducedMotion() ? ' no-anim' : ''}`;
    carouselHtml = `<div class="role-carousel" data-role-carousel>
      <button type="button" id="role-prev" class="role-nav role-nav-prev" data-role-nav="prev" aria-label="上一张角色卡"${rolePageIndex <= 0 ? ' disabled' : ''}>‹</button>
      <div class="role-carousel-viewport" id="role-carousel-viewport">
        <div class="${trackClass}" id="role-carousel-track" style="transform: translate3d(${-rolePageIndex * 100}%, 0, 0)">${slidesHtml}</div>
      </div>
      <button type="button" id="role-next" class="role-nav role-nav-next" data-role-nav="next" aria-label="下一张角色卡"${rolePageIndex >= roleVisibleIds.length - 1 ? ' disabled' : ''}>›</button>
      <div class="role-pager-dots" role="tablist" aria-label="选择角色卡片">${dotsHtml}</div>
      <div class="role-pager-status"><span id="role-page-num" class="role-page-num" aria-live="polite">${formatRolePageLabel(rolePageIndex, roleVisibleIds.length)}</span></div>
    </div>`;
  }

  const bodyHtml = `<div class="roles-hero">${heroInner}<div id="roles-alert" class="roles-alert ${notice ? 'ok' : 'hidden'}">${escapeHtml(notice)}</div></div>
    <div class="roles-filter" role="tablist">
      <button type="button" data-rfilter="all" class="${roleFilter === 'all' ? 'on' : ''}">全部 (${allIds.length})</button>
      <button type="button" data-rfilter="owned" class="${roleFilter === 'owned' ? 'on' : ''}">已拥有 (${ownedSet.size})</button>
      <button type="button" data-rfilter="locked" class="${roleFilter === 'locked' ? 'on' : ''}">未解锁 (${unownedIds.length})</button>
    </div>
    ${carouselHtml}`;

  $('sheet-title').textContent = '角色图鉴与收藏';
  $('sheet-body').innerHTML = bodyHtml;
  bindRolesSheetEvents();
}

function bindRolesSheetEvents() {
  const createBtn = $('roles-create-btn');
  if (createBtn) createBtn.onclick = () => createNewProfile({stayOnSheet: true});
  const importBtn = $('roles-import-btn');
  if (importBtn) importBtn.onclick = () => openProfileSheet();
  const keyBtn = $('roles-key-btn');
  if (keyBtn) keyBtn.onclick = () => openProfileSheet();
  const refreshBtn = $('roles-refresh-btn');
  if (refreshBtn) refreshBtn.onclick = () => refreshCollection();
  const drawBtn = $('roles-draw-btn');
  if (drawBtn) drawBtn.onclick = () => performSpend('draw');
  for (const b of $('sheet-body').querySelectorAll('[data-rfilter]')) {
    b.onclick = () => {
      roleFilter = b.dataset.rfilter;
      rolePageIndex = 0;
      roleSelectedId = '';
      renderRolesSheetBody();
    };
  }
  for (const b of $('sheet-body').querySelectorAll('[data-buy-role]')) {
    b.onclick = () => performSpend('buy', b.dataset.buyRole);
  }
  const prevBtn = $('role-prev');
  if (prevBtn) prevBtn.onclick = () => goToRolePage(stepRoleIndex(rolePageIndex, -1, roleVisibleIds.length), {animate: true});
  const nextBtn = $('role-next');
  if (nextBtn) nextBtn.onclick = () => goToRolePage(stepRoleIndex(rolePageIndex, 1, roleVisibleIds.length), {animate: true});
  for (const dot of $('sheet-body').querySelectorAll('[data-role-dot]')) {
    dot.onclick = () => goToRolePage(Number(dot.dataset.roleDot), {animate: true});
  }
  const track = $('role-carousel-track');
  if (track) {
    for (const slide of track.querySelectorAll('.role-slide')) {
      slide.inert = Number(slide.dataset.roleSlide) !== rolePageIndex;
    }
    roleDragCleanup = bindRolesCarouselSwipe($('role-carousel-viewport'), track);
  }
}

async function openRolesSheet() {
  if (roleDragCleanup) { roleDragCleanup(); roleDragCleanup = null; }
  sheetMode = 'roles';
  roleFilter = 'all';
  rolePageIndex = 0;
  roleSelectedId = '';
  $('sheet').classList.remove('hidden');
  renderRolesSheetBody();
  $('sheet-body').scrollTop = 0;
  if (getProfileKey() || economyNow().externalWallet) await refreshCollection({silent: true});
}

function syncSpendButtonsDisabled(disabled) {
  const drawBtn = $('roles-draw-btn');
  if (drawBtn && disabled) drawBtn.disabled = true;
  for (const b of document.querySelectorAll('[data-buy-role]')) {
    if (disabled) b.disabled = true;
  }
}

async function performSpend(kind, roleId = '') {
  const econ = economyNow();
  const key = getProfileKey();
  if (!key && !econ.externalWallet) { showRolesMessage('请先新建玩家档案或导入钥匙', false); return; }
  const requestId = spendCtrl.begin(kind, roleId);
  if (!requestId) return; // 防连点：正在请求中直接忽略
  syncSpendButtonsDisabled(true);
  let keepIntent = false;
  try {
    const endpoint = kind === 'draw' ? '/draw' : '/buy';
    const body = kind === 'draw' ? {requestId} : {role: roleId, requestId};
    if (key) body.playerKey = key;
    const res = await api(endpoint, body);
    const nextBalance = readWalletBalance(res);
    profileState = {owned: res.owned || [], balance: nextBalance, raw: res, loaded: true, error: null};
    renderProfileBar();
    const unlockedId = res.role || roleId;
    if (sheetMode === 'roles') renderRolesSheetBody();
    const afterEcon = economyNow();
    if (kind === 'draw' && unlockedId && meta?.roles?.[unlockedId]) {
      openRevealModal(unlockedId, nextBalance, afterEcon);
    } else if (unlockedId) {
      const label = roleDisplayLabel(meta?.roles?.[unlockedId], unlockedId);
      const remainTxt = !afterEcon.externalWallet && nextBalance !== null
        ? `，剩余 ${formatCurrencyAmount(nextBalance, afterEcon.currencyName)}`
        : '';
      showRolesMessage(`已解锁「${label}」${remainTxt}`, true);
    }
  } catch (error) {
    // 若非明确 4xx 业务拒绝（如断网或 5xx），保留同一次 requestId 防止重发多扣
    keepIntent = !error.status || error.status >= 500;
    if (sheetMode === 'roles') renderRolesSheetBody();
    showRolesMessage(`${error.message || '请求失败'}（如不确定状态，可点刷新核对）`, false);
  } finally {
    spendCtrl.finish({keepIntent});
  }
}

function closeRevealModal() {
  if (revealTimer) { clearTimeout(revealTimer); revealTimer = null; }
  $('reveal-modal').classList.add('hidden');
}

function openRevealModal(roleId, balance, econ = economyNow()) {
  if (revealTimer) { clearTimeout(revealTimer); revealTimer = null; }
  const role = meta?.roles?.[roleId] || {};
  const parts = roleMetaParts(role, roleId);
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  const pillText = !econ.externalWallet && balance !== null
    ? `✨ 欢迎新伙伴 · 剩 ${formatCurrencyAmount(balance, econ.currencyName)}`
    : '✨ 欢迎新伙伴';
  const showDone = () => {
    if (revealTimer) { clearTimeout(revealTimer); revealTimer = null; }
    $('reveal-stage').classList.add('hidden');
    $('reveal-result').classList.remove('hidden');
    $('reveal-result').innerHTML = `<div class="reveal-avatar">${roleIconHtml(roleId, 'avatar') ?? '🙂'}</div>
      <div class="snow-pill">${escapeHtml(pillText)}</div>
      <div class="reveal-card-info">
        <div class="role-name">${escapeHtml(parts.name)}</div>
        <div><b>被动</b>：${escapeHtml(parts.passive)}</div>
        <div><b>技能</b>：${escapeHtml(parts.skill)}${parts.cd ? `（冷却 ${parts.cd} 轮）` : ''}</div>
      </div>
      <button type="button" id="reveal-done" class="primary">收入图鉴</button>`;
    $('reveal-done').onclick = closeRevealModal;
  };
  $('reveal-modal').classList.remove('hidden');
  if (reduced) {
    showDone();
    return;
  }
  $('reveal-result').classList.add('hidden');
  $('reveal-stage').classList.remove('hidden');
  $('reveal-skip').onclick = showDone;
  revealTimer = setTimeout(showDone, 1300);
}

function renderProfileSheetBody(notice = '') {
  const econ = economyNow();
  if (econ.externalWallet) {
    $('sheet-title').textContent = '收藏档案';
    $('sheet-body').innerHTML = '<section class="key-card"><p class="when">当前模式的角色收藏与余额由外部平台管理，不需要本地保存或导出玩家钥匙。</p></section>';
    return;
  }
  const key = getProfileKey();
  const unit = econ.currencyName || '奖励';
  const keyCard = key
    ? `<section class="key-card"><h4>当前玩家钥匙</h4>
        <div class="key-value" id="profile-key-display">${escapeHtml(keyVisible ? key : maskPlayerKey(key))}</div>
        <div class="key-btns">
          <button type="button" id="key-toggle-btn" class="ghost">${keyVisible ? '隐藏' : '显示'}</button>
          <button type="button" id="key-copy-btn" class="primary">复制钥匙</button>
          <button type="button" id="key-export-btn" class="ghost">导出备份文件</button>
          <button type="button" id="key-clear-btn" class="ghost">清除本地钥匙</button>
        </div>
        <p class="when">这把钥匙就是你在本服务器的全部角色收藏与${escapeHtml(unit)}凭证，只存在当前浏览器里，不含任何真实姓名或私密信息。</p>
      </section>`
    : `<section class="key-card"><h4>还没有玩家档案</h4>
        <p class="when">新建后浏览器会保存一把随机钥匙，打局赚的${escapeHtml(unit)}和解锁的角色跟着钥匙走（不跟游戏名字走）。</p>
        <div class="key-btns"><button type="button" id="key-create-btn" class="primary">新建玩家档案</button></div>
      </section>`;

  const importCard = `<section class="key-card"><h4>换手机 / 导入已有钥匙</h4>
      <textarea id="import-key-input" placeholder="把旧手机复制的玩家钥匙或备份 JSON 粘在这里"></textarea>
      <div class="key-btns">
        <label class="file-label">从文件读取<input type="file" id="import-key-file" accept=".json,.txt,application/json,text/plain"></label>
        <button type="button" id="key-import-btn" class="primary">验证并导入</button>
      </div>
    </section>`;

  $('sheet-title').textContent = '玩家钥匙与备份';
  $('sheet-body').innerHTML = `<div id="profile-alert" class="roles-alert ${notice ? 'ok' : 'hidden'}">${escapeHtml(notice)}</div>${keyCard}${importCard}`;
  bindProfileSheetEvents();
}

function bindProfileSheetEvents() {
  const createBtn = $('key-create-btn');
  if (createBtn) createBtn.onclick = () => createNewProfile({stayOnSheet: true});
  const toggleBtn = $('key-toggle-btn');
  if (toggleBtn) toggleBtn.onclick = () => { keyVisible = !keyVisible; renderProfileSheetBody(); };
  const copyBtn = $('key-copy-btn');
  if (copyBtn) copyBtn.onclick = async () => {
    const key = getProfileKey();
    try {
      await navigator.clipboard.writeText(key);
      showProfileMessage('已复制玩家钥匙到剪贴板', true);
    } catch {
      keyVisible = true;
      renderProfileSheetBody('浏览器拦截了剪贴板权限，已显示钥匙，请长按手动复制');
    }
  };
  const exportBtn = $('key-export-btn');
  if (exportBtn) exportBtn.onclick = () => {
    const key = getProfileKey();
    const blob = new Blob([JSON.stringify({app: 'lake-deeds', playerKey: key, exportedAt: new Date().toISOString()}, null, 2)], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'lake-deeds-key.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showProfileMessage('已开始下载钥匙备份文件', true);
  };
  let clearArmed = false;
  const clearBtn = $('key-clear-btn');
  if (clearBtn) clearBtn.onclick = () => {
    if (!clearArmed) {
      clearArmed = true;
      clearBtn.textContent = '再点一次确认清除';
      showProfileMessage('清除前请确认你已经复制或导出钥匙，否则无法找回原收藏', false);
      return;
    }
    setProfileKey('');
    keyVisible = false;
    profileState = {owned: null, balance: null, raw: null, loaded: false, error: null};
    renderProfileBar();
    renderProfileSheetBody('已清除本地保存的钥匙');
  };
  const fileInput = $('import-key-file');
  if (fileInput) fileInput.onchange = async () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    $('import-key-input').value = await f.text();
  };
  const importBtn = $('key-import-btn');
  if (importBtn) importBtn.onclick = async () => {
    const parsed = parseImportedKey($('import-key-input')?.value);
    if (!parsed.ok) { showProfileMessage(parsed.error, false); return; }
    importBtn.disabled = true;
    try {
      const res = await api('/collection', {playerKey: parsed.key});
      setProfileKey(parsed.key);
      keyVisible = false;
      profileState = {owned: res.owned || [], balance: readWalletBalance(res), raw: res, loaded: true, error: null};
      renderProfileBar();
      const econ = economyNow();
      const balStr = !econ.externalWallet && profileState.balance !== null ? `${formatBalanceBadge(profileState.balance, econ)} · ` : '';
      renderProfileSheetBody(`导入成功：${balStr}已拥有 ${profileState.owned.length} 位角色`);
    } catch (error) {
      showProfileMessage(`导入失败（原本地钥匙未改动）：${error.message}`, false);
    } finally {
      importBtn.disabled = false;
    }
  };
}

function openProfileSheet() {
  if (roleDragCleanup) { roleDragCleanup(); roleDragCleanup = null; }
  sheetMode = 'profile';
  keyVisible = false;
  $('sheet').classList.remove('hidden');
  renderProfileSheetBody();
  $('sheet-body').scrollTop = 0;
}

// ---- 大厅 ----
async function loadRooms() {
  const list = $('room-list');
  try {
    const {rooms} = await api('/rooms');
    list.innerHTML = '';
    if (!rooms.length) list.innerHTML = '<li>还没有房间，开一桌吧</li>';
    const live = rooms.filter(r => r.status === 'lobby' || r.status === 'running').length;
    $('room-count').textContent = live;
    $('room-count').classList.toggle('hidden', !live);
    const order = {lobby: 0, running: 1, finished: 2, cancelled: 3};
    for (const room of rooms.sort((a, b) => order[a.status] - order[b.status])) {
      const li = document.createElement('li');
      const label = ({random: '随机图 · ', sakura: '樱花 · '}[room.map] ?? '') + (room.allRoles ? '全角色 · ' : '') + (room.mode === 'race' ? `抢亭 ${room.goal} 章 · ` : '') + {lobby: '等人', running: `第 ${room.round} 轮`, finished: '结束', cancelled: '解散'}[room.status];
      const names = room.seats.map(s => s.name ?? '空座').join('、');
      li.innerHTML = `<span><span class="tag">${label}</span><b>${room.id}</b> ${escapeHtml(names)}</span>`;
      const row = document.createElement('span');
      if (room.status === 'lobby' && room.openSeats.length && !seatOf(room.id)) row.append(button('入座', () => joinRoom(room.id)));
      row.append(button(seatOf(room.id) ? '回到桌上' : '看', () => openRoom(room.id)));
      li.append(row);
      list.append(li);
    }
  } catch (error) {
    list.innerHTML = `<li class="error">${escapeHtml(error.message)}</li>`;
  }
}

function button(text, onClick, primary = false, iconHtml = '') {
  const b = document.createElement('button');
  b.textContent = text;
  if (iconHtml) { b.insertAdjacentHTML('afterbegin', `<span class="btn-ico">${iconHtml}</span>`); b.classList.add('with-ico'); }
  if (primary) b.classList.add('primary');
  b.onclick = onClick;
  return b;
}

const botPicks = [...document.querySelectorAll('#bot-picks .pick')];
const chosenBots = () => botPicks.filter(b => b.classList.contains('on')).map(b => b.dataset.bot);

function updateSetup() {
  const kind = $('kind').value;
  const count = chosenBots().length;
  $('seats-row').classList.toggle('hidden', kind === 'solo');
  $('name-row').classList.toggle('hidden', kind === 'watch');
  $('lobby-error').classList.add('hidden');
  $('bot-tip').textContent = {
    solo: '选 1–3 位对手。稳稳留钱再买，贪贪见地就买，骰骰随机出手。',
    watch: '按选中的策略轮流坐满，不选就混搭。开局后可切换 6 倍速。',
    friends: '留空座给好友或外部 AI。对方从「房间」入座，坐满自动开局。',
  }[kind];
  $('create').textContent = {
    solo: count ? `开始对局 · 我与 ${count} 位机器人` : '请选择对手',
    watch: `开始观战 · ${$('seats').value} 位机器人`,
    friends: '开桌并入座',
  }[kind];
  $('create').disabled = kind === 'solo' && !count;
  for (const b of botPicks) b.setAttribute('aria-pressed', b.classList.contains('on'));
}

async function createRoom() {
  const kind = $('kind').value;
  if (kind !== 'watch' && !$('myname').value.trim()) {
    $('myname').focus();
    return alertBox('请输入名字');
  }
  $('create').disabled = true;
  $('lobby-error').classList.add('hidden');
  try {
    const body = seating(kind, Number($('seats').value), chosenBots());
    Object.assign(body, {maxRounds: Number($('rounds').value), mode: $('mode').value,
      broke: $('broke').value, map: $('map').value, allRoles: $('allRoles').value === '1'});
    if (body.mode === 'race') body.goal = Number($('goal').value);
    const created = await api('/rooms', body);
    localStorage.setItem(`lake-deeds:host:${created.room.id}`, created.hostToken);
    if (kind === 'watch') openRoom(created.room.id);
    else await joinRoom(created.room.id);
  } catch (error) {
    alertBox(error.message);
  } finally {
    $('create').disabled = false;
  }
}

async function joinRoom(id) {
  try {
    const name = $('myname').value.trim();
    if (!name) {
      if (roomId) closeRoom();
      setSeg('kind', 'friends');
      defaultBots('friends');
      alertBox('先填写名字，再从「房间」里入座');
      $('myname').focus();
      return;
    }
    const body = {name, kind: 'human'};
    const playerKey = getProfileKey();
    if (playerKey) body.playerKey = playerKey;
    const joined = await api(`/rooms/${id}/join`, body);
    saveSeat(id, {playerId: joined.playerId, token: joined.token, name});
    openRoom(id);
  } catch (error) {
    alertBox(error.message);
  }
}

function alertBox(message) {
  closeRooms();
  $('lobby-error').textContent = message;
  $('lobby-error').classList.remove('hidden');
}

// ---- 桌面 ----
function openRoom(id) {
  roomId = id;
  $('speed').classList.add('hidden');
  closeRooms();
  history.replaceState(null, '', `#${id}`);
  $('lobby').classList.add('hidden');
  $('table').classList.remove('hidden');
  $('say-form').classList.toggle('hidden', !seatOf(id));
  lastView = null;
  watchLoop(++watchToken);
}

// 回放：服务器按同一个种子把前 N 步重新走一遍，网页一格一格放，特效照常。
async function startReplay(room) {
  const token = ++watchToken;
  try {
    const head = await api(`/rooms/${room.id}/replay`);
    replay = {total: head.total, at: 0, speed: 1};
    fxSeen = null;
    fxQueue = [];
    lastView = null;
    while (token === watchToken && replay.at <= replay.total) {
      const frame = await api(`/rooms/${room.id}/replay?at=${replay.at}`);
      if (token !== watchToken) return;
      const view = frame.view;
      const shown = {...room, status: 'running', round: view.round, step: view.step, phase: view.phase, waitingFor: view.turn, deadlineAt: null};
      // 桌边话按步数放出来，跟当时说的时候对上
      const chat = (lastChat || []).filter(c => c.step === undefined || c.step <= view.step);
      await render({room: shown, view, chat});
      if (replay.at === replay.total) break;
      await new Promise(r => setTimeout(r, replay.speed > 1 ? 120 : 650));
      replay.at = Math.min(replay.total, replay.at + replay.speed);
    }
  } catch (error) {
    $('turn-box').insertAdjacentHTML('beforeend', `<div class="error">${escapeHtml(error.message)}</div>`);
  }
  if (token === watchToken) stopReplay();
}
function stopReplay() {
  replay = null;
  fxQueue = [];
  fxSeen = null; // 回到终局只摆好棋盘，不再补放回放里的特效
  watchLoop(++watchToken);
}

async function openLeaderboard() {
  openSheet('排行榜', '<p class="when">在算……</p>', 'rank');
  try {
    const {players, matches} = await api('/leaderboard');
    const kind = k => ({bot: '机器人', human: '人', ai: 'AI'}[k] ?? k);
    const rows = players.map((p, i) => `<li><span class="rank">${i + 1}</span><b>${escapeHtml(p.name)}</b><span class="tag">${kind(p.kind)}</span><span class="when">赢 ${p.wins}/${p.games} 局 · 最高身家 ${p.bestWorth}${p.stamps ? ` · ${p.stamps} 个章` : ''}</span></li>`).join('');
    const recent = matches.slice(0, 8).map(m => `<li><span class="when">${m.mode === 'race' ? '抢亭' : '经典'} · ${m.rounds} 轮</span> ${m.players.slice().sort((a, b) => a.place - b.place).map(p => escapeHtml(p.name)).join(' › ')}</li>`).join('');
    $('sheet-body').innerHTML = players.length
      ? `<ol class="board-rank">${rows}</ol>${recent ? `<h3>最近几局</h3><ul class="recent">${recent}</ul>` : ''}`
      : '<p>还没有打完的局。开一桌，打完就上榜。</p>';
  } catch (error) {
    $('sheet-body').innerHTML = `<div class="error">${escapeHtml(error.message)}</div>`;
  }
}

function closeRoom() {
  roomId = null;
  replay = null;
  watchToken++;
  curMap = 'fixed';
  curWords = null;
  fxSeen = null;
  fxQueue = [];
  for (const el of $('fx').querySelectorAll('.dm, .roll-fx, .season-fx')) el.remove();
  history.replaceState(null, '', location.pathname + location.search);
  $('table').classList.add('hidden');
  $('lobby').classList.remove('hidden');
  loadRooms();
  refreshCollection({silent: true});
}

async function watchLoop(token) {
  let after = null;
  while (token === watchToken) {
    try {
      const q = after === null ? '' : `?after=${after}&timeoutMs=25000`;
      const data = await api(`/rooms/${roomId}/watch${q}`);
      if (token !== watchToken) return;
      lastChat = data.chat;
      await render(data);
      after = data.room.step ?? -1;
      if (data.room.status === 'finished' || data.room.status === 'cancelled') return;
    } catch (error) {
      if (token !== watchToken) return;
      $('turn-box').innerHTML = `<div class="error">${escapeHtml(error.message)}，过一会儿重试</div>`;
      await new Promise(r => setTimeout(r, 3000));
    }
  }
}

function cellPosition(pos) {
  if (pos === 0) return [7, 7];
  if (pos < 6) return [7, 7 - pos];
  if (pos === 6) return [7, 1];
  if (pos < 12) return [7 - (pos - 6), 1];
  if (pos === 12) return [1, 1];
  if (pos < 18) return [1, 1 + (pos - 12)];
  if (pos === 18) return [1, 7];
  return [1 + (pos - 18), 7];
}

async function render(data) {
  const {room, view, chat} = data;
  const seat = replay ? null : seatOf(room.id);
  curMap = view?.map ?? room.map ?? 'fixed';
  curWords = view?.places?.words ?? null;
  const colorOf = id => COLORS[room.seats.findIndex(s => s.id === id) % COLORS.length];
  // 棋子：和玩家列表同一张头像、同一种颜色的圈；自己的更大，顶着「我」，轮到谁谁会跳
  const snowman = (p, extra = '') => {
    const mineClass = seat?.playerId === p.id ? ' mine' : '';
    const turnClass = view?.turn === p.id && room.status === 'running' ? ' turn' : '';
    const face = p.role && ROLE_ICON[p.role] ? ROLE_ICON[p.role] : img(`token-${room.seats.findIndex(s => s.id === p.id) % 6}`);
    return `<span class="piece${mineClass}${turnClass}${extra}" style="--c:${colorOf(p.id)}" title="${escapeHtml(p.name)}${p.rest ? '（歇着）' : ''}">${face}${mineClass ? '<b class="me-tag">我</b>' : ''}</span>`;
  };
  const boardCells = view?.board ?? meta.board;
  const whereIs = p => p.lane ? `${meta.lanes?.[p.lane.fork]?.cells?.[p.lane.step - 1] ?? '小路'}（小路）` : boardCells[p.pos]?.name ?? '';
  $('room-title').textContent = `房间 ${room.id}`;
  $('room-status').textContent = {lobby: `等人入座（空 ${room.openSeats.length}）`, running: `第 ${room.round}/${room.maxRounds} 轮`, finished: '已结束', cancelled: '已解散'}[room.status];

  const speed = $('speed');
  const host = localStorage.getItem(`lake-deeds:host:${room.id}`);
  const botTable = !replay && room.status === 'running' && room.seats.every(s => s.kind === 'bot');
  speed.classList.toggle('hidden', !botTable || !host);
  if (botTable) {
    $('room-status').textContent += ` · ${room.botSpeed}×`;
    speed.textContent = room.botSpeed === 6 ? '恢复 1×' : '快进 ×6';
    speed.onclick = async () => {
      speed.disabled = true;
      try {
        await api(`/rooms/${room.id}/speed`, {hostToken: host, speed: room.botSpeed === 6 ? 1 : 6});
      } catch (error) {
        if (roomId === room.id) $('turn-box').append(Object.assign(document.createElement('div'), {className:'error', textContent:error.message}));
      } finally {
        speed.disabled = false;
      }
    };
  }

  // 棋盘
  const board = $('board');
  board.innerHTML = '';
  // 固定地图用水彩棋盘当底图，格子只叠棋子、地主、灯和租金；随机地图格子顺序对不上，退回画出来的格子
  const mapId = view?.map ?? room.map ?? 'fixed';
  const art = mapId !== 'random';
  board.classList.toggle('art', art);
  board.classList.toggle('sakura', mapId === 'sakura');
  (view?.board ?? meta.board).forEach((cell, pos) => {
    const div = document.createElement('div');
    const [r, c] = cellPosition(pos);
    div.style.gridRow = r;
    div.style.gridColumn = c;
    const corner = ['start', 'shop', 'ice', 'star'].includes(cell.kind);
    div.className = `cell${corner ? ' corner' : ''}${cell.kind === 'card' ? ' card' : ''}`;
    const owner = view?.owners?.[pos];
    if (owner) { div.classList.add('owned'); div.style.setProperty('--owner', colorOf(owner)); }
    const moved = view?.log?.at(-1)?.to === pos;
    if (moved) div.classList.add('active');
    const band = cell.kind === 'lot' ? `<div class="band" style="background:${meta.districts[cell.district].color}"></div>` : '';
    const price = cell.kind === 'lot' ? `<span class="price">${view?.owners?.[pos] ? `租${view.rents?.[pos] ?? ''}` : `${cell.price}`}</span>` : '';
    const icon = cell.kind === 'lot' ? '' : `<span class="icon">${SPECIAL[cell.kind]?.icon ?? ''}</span>`;
    div.dataset.pos = pos;
    const lights = view?.lights?.[pos] ? `<span class="lights">${(art ? img('lamp') : '<i></i>').repeat(view.lights[pos])}</span>` : '';
    if (view?.frozen?.[pos]) div.classList.add('frozen');
    const frozen = view?.frozen?.[pos] ? '<span class="ice">❄</span>' : '';
    const roam = [];
    if (view?.spirits?.luck === pos) roam.push(roamArt('luck'));
    if (view?.spirits?.frost === pos) roam.push(roamArt('frost'));
    if (view?.monster === pos) roam.push(roamArt('monster'));
    const tokens = roam.join('') + (view?.players || []).filter(p => !p.out && !p.lane && p.pos === pos)
      .map(p => snowman(p, p.rest ? ' resting' : '')).join('');
    const race = (view?.mode ?? room.mode) === 'race';
    if (race && meta.forks?.includes(pos)) div.classList.add('fork');
    // 棋子站在格子靠湖的那一边，尖角指着自己那格，不挡租金和地名；四角和岔路口留在格子里
    const side = corner || (race && meta.forks?.includes(pos)) ? '' : c === 1 ? ' from-left' : c === 7 ? ' from-right' : r === 1 ? ' from-top' : ' from-bottom';
    const forkMark = race && meta.forks?.includes(pos) ? '<span class="fork-mark">⤵</span>' : '';
    div.innerHTML = art
      ? `${cell.kind === 'lot' ? `<span class="pill">${view?.owners?.[pos] ? `租${view.rents?.[pos] ?? ''}` : cell.price}</span>` : ''}${lights}${frozen}<span class="tokens${side}">${tokens}</span>`
      : cell.kind === 'lot'
      ? `${band}<span class="name">${cell.name}</span><span class="foot">${price}${lights}${frozen}${forkMark}</span><span class="tokens${side}">${tokens}</span>`
      : `${icon}<span class="name">${cell.name}</span>${forkMark}<span class="tokens${side}">${tokens}</span>`;
    board.append(div);
  });
  // 樱花图的名牌是空的：按量好的位置把名字叠上去，正好盖住画里的名牌
  if (mapId === 'sakura') {
    (view?.board ?? meta.board).forEach((cell, pos) => {
      // 以画里名牌的中心为准，放大一点到手机上看得清，四边都比画里的大，正好整个盖住
      const [l0, t0, w0, h0] = SAKURA_PLATES[pos];
      const w = Math.max(w0, 12.4), h = Math.max(h0, 4.3);
      const l = l0 + w0 / 2 - w / 2, t = Math.min(t0 + h0 / 2 - h / 2, 99.6 - h);
      board.insertAdjacentHTML('beforeend', `<span class="plate" style="left:${l.toFixed(2)}%;top:${t.toFixed(2)}%;width:${w}%;height:${h}%;--n:${[...cell.name].length}"><span>${escapeHtml(cell.name)}</span></span>`);
    });
  }
  const race = (view?.mode ?? room.mode) === 'race';
  const goal = view?.goal ?? room.goal;
  if (race) {
    // 四条小路从每边正中间伸进湖心，正中间是湖心亭
    const toward = {3: [-1, 0], 9: [0, 1], 15: [1, 0], 21: [0, -1]};
    for (const fork of meta.forks) {
      const [r0, c0] = cellPosition(fork);
      const [dr, dc] = toward[fork];
      meta.lanes[fork].cells.forEach((laneName, i) => {
        const step = i + 1;
        const div = document.createElement('div');
        div.className = 'cell lane';
        div.style.gridRow = r0 + dr * step;
        div.style.gridColumn = c0 + dc * step;
        div.dataset.lane = `${fork}:${step}`;
        const tokens = (view?.players || []).filter(p => p.lane && p.lane.fork === fork && p.lane.step === step)
          .map(p => snowman(p)).join('');
        div.innerHTML = art ? `<span class="tokens">${tokens}</span>` : `<span class="name">${escapeHtml(laneName)}</span><span class="price">还差 ${meta.laneLen + 1 - step} 步</span><span class="tokens">${tokens}</span>`;
        board.append(div);
      });
    }
    const center = document.createElement('div');
    center.className = 'cell center';
    center.style.gridRow = 4;
    center.style.gridColumn = 4;
    center.dataset.center = '1';
    center.innerHTML = art ? `<span class="pill">${goal} 个章赢</span>` : `<span class="icon">🏯</span><span class="name">${escapeHtml(meta.centerName)}</span><span class="price">${goal} 个章赢</span>`;
    board.append(center);
  }
  const lake = document.createElement('div');
  lake.className = race ? 'lake race' : 'lake';
  const lastRoll = [...(view?.log || [])].reverse().find(e => e.type === 'roll');
  const caption = view ? (view.log.at(-1)?.text ?? '') : '等人入座，坐满自动开局';
  const season = view?.season ? `<div class="season" title="${escapeHtml(view.season.text)}">${img(`season-${view.season.id}`)}<span>${escapeHtml(view.season.name)}</span></div>` : '';
  const dice = lastRoll ? `<div class="dice">${dieFace(lastRoll.roll, 'mini')}</div>` : '';
  if (race || art) {
    lake.innerHTML = '';
    $('race-strip').innerHTML = `${season}<div class="strip-row">${dice}<div class="caption">${escapeHtml(caption)}</div></div>`;
  } else {
    lake.innerHTML = `${season}<div class="house"><span class="glow"></span>${CAT_SVG}</div>${dice}<div class="caption">${escapeHtml(caption)}</div>`;
  }
  $('race-strip').classList.toggle('hidden', !(race || art));
  board.prepend(lake);

  // 玩家
  const players = $('players');
  players.innerHTML = '';
  const list = view?.players || room.seats.map(s => ({id: s.id, name: s.name ?? '空座', cash: null}));
  for (const p of list) {
    const li = document.createElement('li');
    const s = room.seats.find(x => x.id === p.id);
    if (p.out) li.classList.add('out');
    if (view && view.turn === p.id) li.classList.add('now');
    const kind = s?.kind === 'bot' ? '机器人' : s?.kind === 'human' ? '真人' : s?.kind === 'ai' ? 'AI' : '';
    const sub = [kind, p.role && meta.roles?.[p.role] ? roleDisplayLabel(meta.roles[p.role], p.role) : '',
      p.buff && view && p.buff.until > view.round ? (p.buff.id === 'luck' ? '福灵跟着' : '霜灵跟着') : '',
      p.rest ? `歇到第 ${p.rest} 轮` : '', s?.afk ? '托管' : ''].filter(Boolean).join(' · ');
    const stamps = view?.mode === 'race' ? ` <span class="stamps">${img('stamp').repeat(p.hearts || 0)}${img('stamp', 'dim').repeat(Math.max(0, view.goal - (p.hearts || 0)))}</span>` : '';
    const items = Object.entries(p.items || {}).filter(([, n]) => n > 0).map(([id, n]) => itemChip(id, n)).join('');
    const money = p.cash === null || p.cash === undefined ? '' : `<b>${p.cash}</b><small>身家 ${p.worth}</small>`;
    li.innerHTML = `<span class="pavatar" style="--c:${colorOf(p.id)}">${p.role ? ROLE_ICON[p.role] : img(`token-${room.seats.findIndex(x => x.id === p.id) % 6}`)}${p.role ? `<span class="mini">${img(`token-${room.seats.findIndex(x => x.id === p.id) % 6}`)}</span>` : ''}</span>`
      + `<span class="who"><span class="pname">${escapeHtml(p.name)}${seat?.playerId === p.id ? '（我）' : ''}${stamps}</span><span class="sub">${escapeHtml(themed(sub))}</span>${view && !p.out ? `<span class="at">📍${escapeHtml(whereIs(p))}</span>` : ''}</span>`
      + `<span class="meta">${money}</span>${items ? `<span class="chips">${items}</span>` : ''}`;
    if (view && !p.out) {
      // 点一下玩家，棋盘上那一格闪几下
      li.classList.add('locate');
      li.style.setProperty('--c', colorOf(p.id));
      li.onclick = event => {
        if (event.target.closest('button, a')) return;
        const cell = board.querySelector(p.lane ? `[data-lane="${p.lane.fork}:${p.lane.step}"]` : `[data-pos="${p.pos}"]`);
        if (!cell) return;
        cell.style.setProperty('--ping', colorOf(p.id));
        cell.classList.remove('ping');
        void cell.offsetWidth;
        cell.classList.add('ping');
        board.scrollIntoView({block: 'nearest', behavior: 'smooth'});
        setTimeout(() => cell.classList.remove('ping'), 2400);
      };
    }
    players.append(li);
  }

  // 我的道具：写全说明，不用去翻图鉴
  const me = seat && view?.players?.find(p => p.id === seat.playerId);
  const mine = Object.entries(me?.items || {}).filter(([, n]) => n > 0);
  $('tab-me').classList.toggle('hidden', !me);
  if (!me && $('tab-me').classList.contains('on')) showTab('players');
  if (me) {
    const role = me.role && meta.roles?.[me.role];
    const parts = role ? roleMetaParts(role, me.role) : null;
    const ready = me.role && view.round >= me.skillReady;
    const roleLine = parts ? `<div class="me-role"><span class="big">${ROLE_ICON[me.role] ?? '🙂'}</span><span><b>${escapeHtml(parts.name)}</b>${ready ? '<span class="ready">技能好了</span>' : ''}<br><span class="when">${escapeHtml(parts.passive)}；技能：${escapeHtml(parts.skill)}</span></span></div>` : '';
    $('my-items-body').innerHTML = themed(roleLine) + `<div class="me-items">${mine.length ? mine.map(([id, n]) => itemChip(id, n)).join('') : '<span class="when">还没有道具</span>'}<span class="when tip">点道具看用法</span></div>`;
  }

  // 桌边话和经过
  $('chat').innerHTML = (chat || []).slice(-12).map(c => `<li><b>${escapeHtml(c.name)}</b>：${escapeHtml(themed(c.text))}</li>`).join('') || '<li>还没人说话</li>';
  $('log').innerHTML = (view?.log || []).slice().reverse().map(e => `<li>${escapeHtml(e.text)}</li>`).join('');

  // 轮到谁
  const box = $('turn-box');
  box.classList.remove('role-pick');
  if (replay) {
    const who = view.players.find(p => p.id === view.turn);
    box.innerHTML = `<div class="hint">回放 · 第 ${replay.at}/${replay.total} 步${who && replay.at < replay.total ? ` · ${escapeHtml(who.name)}` : ''}</div>`;
    const bar = document.createElement('div');
    bar.className = 'actions-2';
    bar.append(button(replay.speed > 1 ? '正常速度' : '快进 ×3', () => { replay.speed = replay.speed > 1 ? 1 : 3; }), button('不看了', () => stopReplay(), true));
    box.append(bar);
  } else if (room.status === 'finished') {
    const awards = (view.awards || []).map(a => `<li>${AWARD_ART[a.title] ? img(AWARD_ART[a.title]) : ''}<span>「${escapeHtml(a.title)}」${escapeHtml(a.name)} +${a.bonus}</span></li>`).join('');
    box.innerHTML = `<div class="hint">终局</div><ol>${view.ranking.map(r => `<li>${r.place}. ${escapeHtml(r.name)} ${r.out ? '（破产）' : `${r.hearts !== undefined ? `${r.hearts} 个章 · ` : ''}身家 ${r.worth}`}</li>`).join('')}</ol>${awards ? `<ul class="awards">${awards}</ul>` : ''}<div id="finish-snow"></div>`;
    const finKey = `${room.id}:${room.step ?? ''}`;
    const showFinishBalance = () => {
      const el = $('finish-snow');
      const econ = economyNow();
      if (!el || econ.externalWallet || !profileState.loaded || profileState.balance === null) return;
      el.innerHTML = `<p class="when">${escapeHtml(econ.currencyIcon ? `${econ.currencyIcon} ` : '')}当前${escapeHtml(econ.currencyName || '余额')}：<b>${escapeHtml(formatCurrencyAmount(profileState.balance, econ.currencyName))}</b>（回大厅可到角色图鉴抽取或直购）</p>`;
    };
    if ((getProfileKey() || economyNow().externalWallet) && lastFinishedKey !== finKey) {
      lastFinishedKey = finKey;
      refreshCollection({silent: true}).then(showFinishBalance);
    } else {
      showFinishBalance();
    }
    const bar = document.createElement('div');
    bar.className = 'actions-2';
    bar.append(button('从头回放', () => startReplay(room)), button('排行榜', () => openLeaderboard()));
    box.append(bar);
  } else if (room.status === 'cancelled') {
    box.innerHTML = '<div class="hint">房间解散了</div>';
  } else if (room.status === 'lobby') {
    box.innerHTML = `<div class="hint">等人入座。房间号 <b>${room.id}</b>，跟 AI 说「来雪湖地契 ${room.id} 入座」。</div>`;
    if (host && room.seats.filter(s => s.kind !== 'open').length >= 2) {
      box.append(button('不等了，现在开', async () => {
        try { await api(`/rooms/${room.id}/start`, {hostToken: host, dropEmpty: true}); } catch (e) { box.append(Object.assign(document.createElement('div'), {className: 'error', textContent: e.message})); }
      }));
    }
    if (!seat && room.openSeats.length) box.append(button('我也坐下', () => joinRoom(room.id), true));
  } else if (seat && view.turn === seat.playerId) {
    const look = await api(`/rooms/${room.id}/look?as=${seat.playerId}`);
    const isRolePick = look.legal.length > 0 && look.legal.every(o => o.action.startsWith('role:'));
    const prompt = isRolePick ? '选一位角色，陪你走完这局' : '轮到你了，点选下一步';
    box.innerHTML = `<div class="hint">${prompt}</div>`;
    if (isRolePick) box.classList.add('role-pick');
    const actions = document.createElement('div');
    actions.className = 'actions';
    look.legal.forEach((option, i) => {
      const icon = actionIcon(option.action);
      if (isRolePick) {
        const rid = option.action.slice(5);
        const parts = roleMetaParts(meta?.roles?.[rid], rid);
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.role = rid;
        b.className = `with-ico role-pick-btn${i === 0 ? ' primary' : ''}`;
        b.innerHTML = `${icon ? `<span class="btn-ico">${icon}</span>` : ''}<span class="role-pick-label"><span><b>${escapeHtml(parts.name)}</b></span><span class="role-pick-sub">${escapeHtml(option.text)}</span></span>`;
        b.onclick = () => act(option.action, look.step);
        actions.append(b);
      } else {
        actions.append(button(option.text, () => act(option.action, look.step), i === 0, icon));
      }
    });
    box.append(actions);
  } else {
    const who = view.players.find(p => p.id === view.turn);
    const deadline = room.deadlineAt ? `，最多等到 ${new Date(room.deadlineAt).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}` : '';
    const hint = botTable ? `观战中 · 轮到 ${escapeHtml(who?.name)}` : `现在是 ${escapeHtml(who?.name ?? '')} 在想${deadline}`;
    box.innerHTML = `<div class="hint">${hint}</div>`;
    if (botTable) {
      const recent = view.log.slice(-2).reverse().map(e => escapeHtml(e.text));
      box.insertAdjacentHTML('beforeend', `<div class="bot-recent">${recent.join('<br>')}</div>`);
    }
  }
  if (room.status === 'finished') {
    fxQueue = [];
    for (const el of $('fx').querySelectorAll('.dm, .roll-fx, .season-fx')) el.remove();
  } else {
    fxUpdate(room, view, chat);
  }
  lastView = view;
  lastRoom = room;
}

// ---- 特效：发言弹幕、掷骰、换季 ----
// 只放新出现的东西：第一次打开房间只记下已有的，不重播。
// 同一时间只放一个主特效，排队一个个来：换季 > 掷骰 > 弹幕。
let fxSeen = null;
let fxQueue = [];
let fxBusy = false;
const PIPS = {1: [5], 2: [3, 7], 3: [3, 5, 7], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9]};
// 骰面：1~6 画点，超过 6（冲刺 +2 之类）直接写数字
function dieFace(n, cls = '') {
  if (!PIPS[n]) return `<span class="die ${cls}"><b>${n}</b></span>`;
  return `<span class="die ${cls}">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => `<i${PIPS[n].includes(i) ? ' class="on"' : ''}></i>`).join('')}</span>`;
}
function fxPush(kind, data) {
  const rank = {season: 0, roll: 1, dm: 2};
  if (kind === 'roll') fxQueue = fxQueue.filter(f => f.kind !== 'roll');
  if (kind === 'dm') { if (fxQueue.filter(f => f.kind === 'dm').length >= 1) return; }
  fxQueue.push({kind, data});
  fxQueue.sort((x, y) => rank[x.kind] - rank[y.kind]);
  fxNext();
}
function fxNext() {
  if (fxBusy || !fxQueue.length) return;
  const {kind, data} = fxQueue.shift();
  fxBusy = true;
  const ms = {season: 2200, roll: 1500, dm: 2600}[kind];
  const el = document.createElement('div');
  if (kind === 'season') {
    el.className = 'season-fx';
    el.innerHTML = `<span class="season-logo">${img(`season-${data.id}`)}</span><b>${escapeHtml(data.name)}</b><small>${escapeHtml(data.text)}</small>`;
  } else if (kind === 'roll') {
    el.className = 'roll-fx';
    el.innerHTML = `<span class="roll-die">${dieFace(1 + Math.floor(Math.random() * 6))}</span><span class="roll-who">${escapeHtml(data.name)} 掷出 ${data.roll}</span>`;
    // 翻滚的前 0.6 秒骰面乱跳，落地那一刻换成真点数
    const die = el.querySelector('.roll-die');
    const spin = setInterval(() => { die.innerHTML = dieFace(1 + Math.floor(Math.random() * 6)); }, 90);
    setTimeout(() => { clearInterval(spin); die.innerHTML = dieFace(data.roll); }, 600);
  } else {
    el.className = 'dm';
    el.innerHTML = `<b>${escapeHtml(data.name)}</b><span>${escapeHtml(themed(data.text))}</span>`;
  }
  $('fx').append(el);
  setTimeout(() => { el.remove(); fxBusy = false; fxNext(); }, ms);
}
function fxUpdate(room, view, chat) {
  const chatKeys = (chat || []).map(c => `${c.at ?? ''}|${c.player ?? c.name}|${c.text}`);
  const lastRoll = [...(view?.log || [])].reverse().find(e => e.type === 'roll');
  const rollKey = lastRoll ? `${lastRoll.step}:${lastRoll.round}:${lastRoll.player}` : '';
  const season = view?.season ?? null;
  $('fx').dataset.season = season?.id ?? '';
  if (!fxSeen || fxSeen.room !== room.id) {
    fxSeen = {room: room.id, chat: new Set(chatKeys), roll: rollKey, season: season?.id ?? null};
    if (season && view.round <= 1) fxPush('season', season);
    return;
  }
  if (season && season.id !== fxSeen.season && (replay || room.botSpeed === 1)) fxPush('season', season);
  fxSeen.season = season?.id ?? null;
  if (rollKey && rollKey !== fxSeen.roll && (replay || room.botSpeed === 1)) {
    const who = view.players.find(p => p.id === lastRoll.player);
    fxPush('roll', {roll: lastRoll.roll, name: who?.name ?? ''});
  }
  fxSeen.roll = rollKey;
  const fresh = (chat || []).filter((c, i) => !fxSeen.chat.has(chatKeys[i]));
  chatKeys.forEach(k => fxSeen.chat.add(k));
  const last = fresh.at(-1);
  if (last) fxPush('dm', {name: last.name, text: last.text});
}

async function act(action, step) {
  const seat = seatOf(roomId);
  for (const b of $('turn-box').querySelectorAll('button')) b.disabled = true;
  try {
    await api(`/rooms/${roomId}/act`, {playerId: seat.playerId, token: seat.token, action, basedOnStep: step, requestId: crypto.randomUUID?.() ?? String(Math.random())});
  } catch (error) {
    $('turn-box').append(Object.assign(document.createElement('div'), {className: 'error', textContent: error.message}));
  }
}

function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
}

$('create').onclick = createRoom;
$('refresh').onclick = loadRooms;
function defaultBots(kind) {
  for (const b of botPicks) b.classList.toggle('on', kind === 'solo' && b.dataset.bot === 'steady');
  updateSetup();
}
for (const b of botPicks) {
  b.onclick = () => { b.classList.toggle('on'); updateSetup(); };
}
defaultBots($('kind').value);
// 分段按钮：点一下写进同名的隐藏输入
function setSeg(id, value) {
  $(id).value = value;
  for (const b of document.querySelectorAll(`.seg[data-for="${id}"] button`)) {
    b.classList.toggle('on', b.dataset.v === value);
    b.setAttribute('aria-pressed', b.dataset.v === value);
  }
}
for (const b of document.querySelectorAll('.seg[data-for] button')) {
  b.setAttribute('aria-pressed', b.classList.contains('on'));
  b.onclick = () => {
    const id = b.closest('.seg').dataset.for;
    setSeg(id, b.dataset.v);
    if (id === 'kind') defaultBots(b.dataset.v);
    if (id === 'seats') updateSetup();
    if (id === 'map') document.body.classList.toggle('sakura-lobby', b.dataset.v === 'sakura');
    if (id === 'mode') {
      const race = b.dataset.v === 'race';
      $('goal-row').classList.toggle('hidden', !race);
      $('rounds-row').classList.toggle('hidden', race);
      setSeg('broke', race ? 'rest' : 'out');
      setSeg('rounds', race ? '80' : '30');
    }
  };
}
// 房间列表收进弹层
const openRooms = () => { $('rooms-sheet').classList.remove('hidden'); loadRooms(); };
const closeRooms = () => $('rooms-sheet').classList.add('hidden');
$('open-rooms').onclick = openRooms;
$('rooms-close').onclick = closeRooms;
$('rooms-sheet').onclick = event => { if (event.target.id === 'rooms-sheet') closeRooms(); };
// 桌面下半截用标签页，一屏放得下
function showTab(name) {
  for (const b of document.querySelectorAll('#tabs button')) b.classList.toggle('on', b.dataset.tab === name);
  for (const p of document.querySelectorAll('.tab-panel')) p.classList.toggle('on', p.dataset.panel === name);
}
for (const b of document.querySelectorAll('#tabs button')) b.onclick = () => showTab(b.dataset.tab);
$('back').onclick = closeRoom;
$('guide').onclick = () => openSheet('雪湖图鉴', guideHtml(), 'guide');
$('lobby-guide').onclick = () => openSheet('雪湖图鉴', guideHtml(), 'guide');
$('lobby-rank').onclick = () => openLeaderboard();
$('open-roles').onclick = () => openRolesSheet();
$('open-profile').onclick = () => openProfileSheet();
$('sheet-close').onclick = closeSheet;
$('sheet').onclick = event => { if (event.target.id === 'sheet') closeSheet(); };
$('reveal-modal').onclick = event => {
  if (event.target.id === 'reveal-modal' && !$('reveal-result').classList.contains('hidden')) closeRevealModal();
};
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    if (!$('reveal-modal').classList.contains('hidden')) {
      if (!$('reveal-stage').classList.contains('hidden')) $('reveal-skip').click();
      else closeRevealModal();
      return;
    }
    closeSheet();
    closeRooms();
    return;
  }
  if (
    sheetMode === 'roles' &&
    !$('sheet').classList.contains('hidden') &&
    $('reveal-modal').classList.contains('hidden') &&
    !['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target?.tagName)
  ) {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      goToRolePage(stepRoleIndex(rolePageIndex, -1, roleVisibleIds.length), {animate: true});
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      goToRolePage(stepRoleIndex(rolePageIndex, 1, roleVisibleIds.length), {animate: true});
    } else if (event.key === 'Home') {
      event.preventDefault();
      goToRolePage(0, {animate: true});
    } else if (event.key === 'End' && roleVisibleIds.length) {
      event.preventDefault();
      goToRolePage(roleVisibleIds.length - 1, {animate: true});
    }
  }
});
document.addEventListener('click', event => {
  if (event.target.closest('[data-open-roles]')) { openRolesSheet(); return; }
  const chip = event.target.closest('[data-item]');
  if (chip) { openSheet(meta.items[chip.dataset.item]?.name ?? '道具', itemHtml(chip.dataset.item)); return; }
  const lane = event.target.closest('.cell[data-lane]');
  if (lane) { const [f, st] = lane.dataset.lane.split(':').map(Number); openSheet(meta.lanes[f].cells[st - 1], laneHtml(f, st)); return; }
  if (event.target.closest('.cell[data-center]')) { openSheet(meta.centerName, centerHtml()); return; }
  const cell = event.target.closest('.cell[data-pos]');
  if (cell) openSheet(boardNow()[Number(cell.dataset.pos)].name, cellHtml(Number(cell.dataset.pos)));
});
$('say-form').onsubmit = async event => {
  event.preventDefault();
  const seat = seatOf(roomId);
  const text = $('say-input').value.trim();
  if (!seat || !text) return;
  try {
    const result = await api(`/rooms/${roomId}/say`, {playerId: seat.playerId, token: seat.token, text});
    $('say-input').value = '';
    $('chat').innerHTML = result.chat.slice(-12).map(c => `<li><b>${escapeHtml(c.name)}</b>：${escapeHtml(c.text)}</li>`).join('');
  } catch (error) {
    $('chat').insertAdjacentHTML('beforeend', `<li class="error">${escapeHtml(error.message)}</li>`);
  }
};

meta = await api('/board');
renderProfileBar();
if (getProfileKey() || economyNow().externalWallet) refreshCollection({silent: true});
if (location.hash.length > 1) openRoom(location.hash.slice(1));
else loadRooms();
