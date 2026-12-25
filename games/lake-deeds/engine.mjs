// 雪湖地契 · 规则引擎 v4（角色、湖灵、对决、雪怪、礼物、奖章）。状态是普通 JSON，同种子同动作序列必出同一局。
// 房间服务、命令行、机器人和测试都只经过这里的导出。

export const START_CASH = 1500;
export const PASS_BONUS = 150;
export const ICE_FEE = 50;
export const MAX_LIGHTS = 2;
// 第一盏灯哪块自己的地都能点；第二盏要整片街区都是自己的。
export const FREE_LIGHTS = 1;
// 后手补贴：第 n 个座位多拿 (n-1)×250。先手抢地的优势在机器人对局里很明显（见 BALANCE.md）。
export const SEAT_BONUS = 250;
export const DEFAULT_ROUNDS = 30;
export const ICE_POS = 12;
export const SHOP_POS = 6;
export const START_POS = 0;
export const MAX_ITEMS = 5;
export const FREEZE_ROUNDS = 2;
export const DEED_MARKUP = 1.5;
export const GIFT_EVERY = 5;
export const DUEL_STAKE = 100;
export const SPIRIT_ROUNDS = 3;
export const MONSTER_TAKE = 0.15;
export const MONSTER_BOUNTY = 150;
// 抢湖心亭（竞速玩法）：每条边正中间是路口，停在路口的下一回合可以拐进小路往湖心亭走。
export const MODES = ['classic', 'race'];
export const FORKS = [3, 9, 15, 21];
export const LANE_LEN = 2; // 小路上有几格，第 LANE_LEN+1 步正好是湖心亭
export const LANE_TOLL = 100; // 第一次进小路的钱，之后每次多 LANE_TOLL_STEP
export const LANE_TOLL_STEP = 50;
export const laneToll = p => (LANE_TOLL + LANE_TOLL_STEP * p.hearts) * (p.role === 'builder' ? 0.5 : 1);
export const RACE_GOAL = 2;
export const RACE_ROUNDS = 80;
// 没钱了怎么办：out 出局；rest 回码头歇 REST_ROUNDS 轮，再带着开局金币回来。
export const REST_ROUNDS = 3;
export const LANES = {
  3: {name: '南边芦苇小路', cells: ['芦苇栈道', '亭前石阶']},
  9: {name: '西边松影小路', cells: ['松影冰面', '亭前石阶']},
  15: {name: '北边雾凇小路', cells: ['雾凇长桥', '亭前石阶']},
  21: {name: '东边灯影小路', cells: ['灯影浮桥', '亭前石阶']},
};
export const CENTER_NAME = '湖心亭';

export const DISTRICTS = {
  A: {name: '码头集市', color: '#9fd8c3'},
  B: {name: '松林', color: '#5f9e7d'},
  C: {name: '雾凇坡', color: '#b9d7e8'},
  D: {name: '琉璃翠巷', color: '#3fb58f'},
  E: {name: '玉涧桥', color: '#7ccfc0'},
  F: {name: '灯塔岬', color: '#2f5d62'},
};

const lot = (name, district, price) => ({kind: 'lot', name, district, price});
// 格子顺序照水彩棋盘（web/public/lake-deeds/board-art.webp）：码头在右下角，逆时针走。
export const BOARD = [
  {kind: 'start', name: '码头'},
  lot('茶馆', 'D', 180), {kind: 'card', name: '潮风'}, lot('玉器铺', 'D', 180), lot('书店', 'D', 200), lot('礁石', 'F', 260),
  {kind: 'shop', name: '暖屋小铺'},
  lot('灯塔', 'F', 280), lot('守夜屋', 'F', 300), lot('木屋', 'B', 100), lot('松果站', 'B', 100), lot('雪橇棚', 'B', 120),
  {kind: 'ice', name: '冰窟'},
  lot('桥头', 'E', 220), lot('廊亭', 'E', 220), lot('桥心', 'E', 240), lot('风铃亭', 'C', 140), lot('冰灯廊', 'C', 140),
  {kind: 'star', name: '观星台'},
  lot('观景台', 'C', 160), lot('鱼摊', 'A', 60), {kind: 'card', name: '潮风'}, lot('灯笼铺', 'A', 60), lot('糖画摊', 'A', 80),
];
export const SIZE = BOARD.length;
// 樱花地图：第二张棋盘（web/public/lake-deeds/board-sakura.webp），花渡口在右下角，逆时针走。
// 格子位置跟雪湖一样，只是第 9 格和第 20 格换成了春风卡（三张卡，地少一块）。
export const SAKURA_BOARD = [
  {kind: 'start', name: '花渡口'},
  lot('樱茶屋', 'D', 180), {kind: 'card', name: '春风'}, lot('团子铺', 'D', 180), lot('和果子坊', 'D', 200), lot('花灯桥', 'F', 260),
  {kind: 'shop', name: '纸伞铺'},
  lot('藤花廊', 'F', 280), lot('香囊铺', 'F', 300), {kind: 'card', name: '春风'}, lot('落樱小筑', 'B', 100), lot('花见台', 'B', 120),
  {kind: 'ice', name: '樱神社'},
  lot('绘马墙', 'E', 220), lot('风筝坡', 'E', 220), lot('花桥心', 'E', 240), lot('花簪铺', 'C', 140), lot('蝶舞亭', 'C', 140),
  {kind: 'star', name: '夜樱廊'},
  lot('星樱台', 'C', 160), {kind: 'card', name: '春风'}, lot('樱桃园', 'A', 60), lot('花信邮局', 'A', 60), lot('恋结树', 'A', 80),
];
export const MAPS = ['fixed', 'random', 'sakura'];

// 换皮：规则一样，只把说给人和 AI 听的地名换掉。长词先换，免得「码头集市」先被换成「花渡口集市」。
export const THEMES = {
  snow: {center: CENTER_NAME, lanes: LANES, districts: DISTRICTS, words: {}},
  sakura: {
    center: '樱花亭',
    lanes: {
      3: {name: '南边石板路', cells: ['灯笼石径', '亭前石阶']},
      9: {name: '西边花径', cells: ['落花小径', '亭前石阶']},
      15: {name: '北边樱道', cells: ['樱树长道', '亭前石阶']},
      21: {name: '东边灯影路', cells: ['石灯小路', '亭前石阶']},
    },
    districts: {
      A: {name: '渡口小市', color: DISTRICTS.A.color}, B: {name: '落樱林', color: DISTRICTS.B.color}, C: {name: '蝶谷', color: DISTRICTS.C.color},
      D: {name: '樱花巷', color: DISTRICTS.D.color}, E: {name: '花桥', color: DISTRICTS.E.color}, F: {name: '藤影岬', color: DISTRICTS.F.color},
    },
    words: {
      '码头集市': '渡口小市', '松林': '落樱林', '雾凇坡': '蝶谷', '琉璃翠巷': '樱花巷', '玉涧桥': '花桥', '灯塔岬': '藤影岬',
      '南边芦苇小路': '南边石板路', '西边松影小路': '西边花径', '北边雾凇小路': '北边樱道', '东边灯影小路': '东边灯影路',
      '芦苇栈道': '灯笼石径', '松影冰面': '落花小径', '雾凇长桥': '樱树长道', '灯影浮桥': '石灯小路',
      '掉进了冰窟': '被留在樱神社抽签', '掉进冰窟': '被留在樱神社', '爬出了冰窟': '离开了樱神社', '爬出冰窟': '离开樱神社',
      '坐船回到码头': '坐花车回到花渡口', '地都还给了湖': '地都还给了花园', '还给湖': '还给花园',
      '冰鞋': '木屐', '雪橇': '纸鸢', '暖手宝': '御守', '借宿券': '茶屋券', '冰镐': '樱枝杖', '契书': '樱绳地契',
      '福灵': '花福灵', '霜灵': '倒春寒灵', '雪怪': '小狸猫', '湖灵': '花灵',
      '暴风雪': '春雷雨', '初雪': '花苞', '灯会': '夜樱祭', '融冰': '落樱',
      '冻住': '休业', '冻到': '休业到', '冰面': '石板路', '冰钓': '垂钓',
      '湖心亭': '樱花亭', '暖屋小铺': '纸伞铺', '观星台': '夜樱廊', '潮风卡': '春风卡', '潮风': '春风', '冰窟': '樱神社', '码头': '花渡口',
    },
  },
};
export const themeOf = state => THEMES[state?.map === 'sakura' ? 'sakura' : 'snow'];
const themeKeys = Object.fromEntries(Object.entries(THEMES).map(([id, t]) => [id, Object.keys(t.words).sort((a, b) => b.length - a.length)]));
export function themeText(state, text) {
  const id = state?.map === 'sakura' ? 'sakura' : 'snow';
  let out = String(text);
  for (const k of themeKeys[id]) out = out.split(k).join(THEMES[id].words[k]);
  return out;
}
const CORNERS = [0, 6, 12, 18];

/** 随机地图：四个角不动；六个片区整块打乱顺序（地价跟着片区走），两张潮风卡随机插进四条边里。 */
function randomBoard(state) {
  const shuffle = list => {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(nextRandom(state) * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  };
  const districts = shuffle(Object.keys(DISTRICTS));
  const seq = districts.flatMap(d => BOARD.filter(c => c.district === d).map(c => ({...c})));
  const cards = BOARD.filter(c => c.kind === 'card');
  for (const card of cards) seq.splice(Math.floor(nextRandom(state) * (seq.length + 1)), 0, {...card});
  return BOARD.map((c, pos) => (CORNERS.includes(pos) ? {...c} : seq.shift()));
}

// 道具。when 是能用的时机（阶段名），weight 是观星台和潮风卡抽中的权重。
export const ITEMS = {
  skate: {name: '冰鞋', price: 60, weight: 4, when: 'move', text: '掷完骰子后多滑或少滑一格'},
  sled: {name: '雪橇', price: 90, weight: 3, when: 'roll', text: '不掷骰子，直接选走 1 到 6 格'},
  warmer: {name: '暖手宝', price: 50, weight: 3, when: 'ice', text: '掉进冰窟时免费爬出来，照常掷骰'},
  pass: {name: '借宿券', price: 110, weight: 2, when: 'rent', text: '踩到别人的地时免交这一次租金'},
  pick: {name: '冰镐', price: 100, weight: 2, when: 'manage', text: `把别人的一块地冻住 ${FREEZE_ROUNDS} 轮，冻住时收不到租`},
  lantern: {name: '灯笼', price: 120, weight: 2, when: 'manage', text: '免费给自己的一块地点一盏暖灯（照常守点灯的规矩）'},
  deed: {name: '契书', price: 150, weight: 1, when: 'manage', text: `按地价 ${DEED_MARKUP} 倍强买别人一块没点灯的地，钱给原主人`},
};
export const ITEM_IDS = Object.keys(ITEMS);

// 角色：开局从两个里挑一个。被动一直生效；主动技能用完要等 cd 轮。
export const ROLES = {
  fisher: {name: '渔夫', passive: '经过码头多领 50', skill: '冰钓：回合末领 50 + 骰子×20', cd: 5},
  lamplighter: {grant: 560, name: '点灯人', passive: '点灯便宜三成', skill: '连灯：回合末免费给自己一块地点一盏灯', cd: 5},
  merchant: {name: '行商', passive: '小铺多摆一件、全部八折', skill: '进货：回合末拿一件随机道具', cd: 6},
  sledder: {grant: -130, name: '雪橇手', passive: '开局多带一架雪橇', skill: '冲刺：这次掷骰点数 +2', cd: 6},
  keeper: {name: '守夜人', passive: '霜灵和雪怪都缠不上你', skill: '唤灵：回合末把福灵叫到身边 3 轮', cd: 10},
  fox: {name: '雪狐', passive: '对决点数 +1', skill: '顺手：回合末从最有钱的对手那拿走 80', cd: 4},
  ferryman: {grant: -300, name: '摆渡人', passive: '免费出冰窟', skill: '渡湖：掷骰前和环路上一名对手换位，不结算落格', cd: 12},
  courier: {grant: 110, name: '邮差', passive: '潮风卡抽两张选一张', skill: '捎信：环路回合末抽一次潮风卡', cd: 2},
  storyteller: {name: '说书人', passive: '换季领 200', skill: '开讲：到自己下回合前收租 ×1.5', cd: 3},
  builder: {name: '守桥人', passive: '停在路口领 80，进小路费用减半', skill: '架桥：选一个路口，两轮内对手经过或停下收 30', cd: 4},
  sculptor: {grant: 580, name: '冰雕师', passive: '自己的地不受冰镐影响', skill: '立像：在环路立一座冰雕，下位停下的对手下次掷骰减 2，最低 1', cd: 3},
  drinker: {name: '酒客', passive: '典当换酒：被迫卖灯卖地按八折回收', skill: '赊账：下次交租减半', cd: 4},
  catkeeper: {grant: 230, name: '狸奴', passive: '每局前两次交租减半', skill: '放猫：守在对手地上两轮，分走实收租金的三成', cd: 2},
  gambler: {name: '玲珑', passive: '对决平局算赢，双方都有则仍平', skill: '再掷：走之前重掷一次，采用新点数', cd: 6},
};
for (const role of Object.values(ROLES)) {
  if (role.grant) role.passive += `，经典局初始金币 ${role.grant > 0 ? '+' : ''}${role.grant}`;
}
export const STARTER_ROLES = ['fisher', 'lamplighter', 'merchant', 'sledder'];
export const ROLE_IDS = Object.keys(ROLES);

// 湖灵：在湖边游荡，经过或停在它那格就跟上你 3 轮，然后换个地方再出现。
export const SPIRITS = {
  luck: {name: '福灵', text: `你收的租金 ×1.5，跟着你 ${SPIRIT_ROUNDS} 轮`},
  frost: {name: '霜灵', text: `你交的租金 ×1.5，跟着你 ${SPIRIT_ROUNDS} 轮`},
};

// 季节按回合上限四等分，越往后钱流得越快。
export const SEASONS = [
  {id: 'snow', name: '初雪', text: '一切照常'},
  {id: 'lantern', name: '灯会', text: '点了暖灯的地租金 ×1.5'},
  {id: 'blizzard', name: '暴风雪', text: '经过码头只领 100，冰窟出来要付 100，雪怪从冰窟爬出来了'},
  {id: 'thaw', name: '融冰', text: '游客多，所有租金 ×1.5，雪怪更凶，一次走得更远'},
];

// 潮风卡。id 固定，抽牌顺序由种子洗出。
export const CARDS = [
  {id: 'fish', text: '湖面凿冰捞到一条大鱼，卖了 100', cash: 100},
  {id: 'lamp', text: `帮${ROLES.keeper.name}修好灯塔，得酬劳 50`, cash: 50},
  {id: 'slip', text: '冰面滑倒，看医生花 50', cash: -50},
  {id: 'cat', text: '给码头的流浪猫买鱼干，花 20', cash: -20},
  {id: 'wind', text: '顺风滑行，直接到码头（领钱）', moveTo: 0},
  {id: 'fog', text: '起雾看不清路，后退 3 格', moveBy: -3},
  {id: 'hole', text: '冰面裂开，掉进冰窟', toIce: true},
  {id: 'gift', text: '雪地里捡到一个包裹', item: true},
  {id: 'gift2', text: '雪屋老板送你一件小东西', item: true},
  {id: 'party', text: '湖边篝火会你做东道主，每人给你 30', fromEach: 30},
  {id: 'treat', text: '请大家喝热可可，给每人 20', toEach: 20},
  {id: 'upkeep', text: '暖灯维护：每盏灯交 25', perLight: 25},
  {id: 'market', text: '冬市开张，去暖屋小铺逛逛', moveTo: SHOP_POS},
  {id: 'thawlot', text: '一阵暖风，所有冻住的地都化开了', thaw: true},
];

// ---- 随机数：mulberry32，状态存进 state.rng，可序列化可回放。
export function seedToInt(seed) {
  if (Number.isSafeInteger(seed)) return seed >>> 0;
  let h = 2166136261;
  for (const ch of String(seed)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function nextRandom(state) {
  let t = (state.rng = (state.rng + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function shuffledDeck(state) {
  const deck = CARDS.map(c => c.id);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(state) * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}
function randomItem(state, exclude = []) {
  const pool = ITEM_IDS.filter(id => !exclude.includes(id));
  let roll = nextRandom(state) * pool.reduce((n, id) => n + ITEMS[id].weight, 0);
  for (const id of pool) if ((roll -= ITEMS[id].weight) < 0) return id;
  return pool[pool.length - 1];
}

export class RuleError extends Error {
  constructor(message, code = 'illegal') { super(message); this.code = code; }
}

/** players: [{id, name}]，按座位顺序。 */
export function createGame({players, rolePools = {}, roleOffers, seed = 1, map = 'fixed', mode = 'classic', goal = RACE_GOAL, broke, maxRounds = mode === 'race' ? RACE_ROUNDS : DEFAULT_ROUNDS} = {}) {
  if (!MAPS.includes(map)) throw new RuleError(`地图只能是 ${MAPS.join(' / ')}`, 'config');
  if (!MODES.includes(mode)) throw new RuleError(`玩法只能是 ${MODES.join(' / ')}`, 'config');
  if (!Number.isInteger(goal) || goal < 1 || goal > 4) throw new RuleError('湖心亭要到 1 到 4 次', 'config');
  broke = broke ?? (mode === 'race' ? 'rest' : 'out');
  if (!['out', 'rest'].includes(broke)) throw new RuleError('没钱的规则只能是 out / rest', 'config');
  if (!Array.isArray(players) || players.length < 2 || players.length > 6) throw new RuleError('需要 2 到 6 名玩家', 'config');
  if (!Number.isInteger(maxRounds) || maxRounds < 1 || maxRounds > 200) throw new RuleError('回合上限 1 到 200', 'config');
  if (players.some(p => !p.id)) throw new RuleError('玩家要有 id', 'config');
  const state = {
    version: 4,
    map, board: null, mode, goal: mode === 'race' ? goal : null, broke,
    seed: String(seed),
    rng: seedToInt(seed),
    maxRounds,
    round: 1,
    step: 0,
    autoSteps: 0,
    turn: 0, // players 下标
    phase: 'roll',
    pending: null, // move：{roll}；buy：{pos}；rent：{pos, amount}；shop：{offer:[id]}
    players: players.map((p, seat) => ({
      id: p.id, name: p.name, cash: START_CASH + seat * SEAT_BONUS, pos: START_POS,
      items: {skate: 1}, iceTurns: 0, out: false, hearts: 0, stamps: [], lane: null, rest: null, lapReady: false,
      role: null, skillReady: 1, buff: null, stats: {passiveGold: 0, skillGold: 0, rentPaid: 0, rentGot: 0, itemsUsed: 0, duelsWon: 0},
    })),
    owners: {}, // pos -> playerId
    lights: {}, // pos -> 1..2
    bridges: {}, statues: {}, cats: {},
    frozen: {}, // pos -> 冻到第几轮（不含）
    roleOffers: {}, // playerId -> [roleId, roleId]
    spirits: {}, // spiritId -> pos（被谁带着时为 null）
    monster: null, // 雪怪所在格，暴风雪季才出现
    dueled: false, // 这回合发起过对决没有
    awards: null,
    deck: [],
    log: [],
    finished: false,
    ranking: null,
  };
  state.board = map === 'random' ? randomBoard(state) : (map === 'sakura' ? SAKURA_BOARD : BOARD).map(c => ({...c}));
  state.deck = shuffledDeck(state);
  const roles = [...ROLE_IDS];
  for (let i = roles.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(state) * (i + 1));
    [roles[i], roles[j]] = [roles[j], roles[i]];
  }
  // 共用一次洗牌。回放只保存发出的两张，不公开其余收藏。
  state.players.forEach((p, i) => {
    const owned = Object.hasOwn(rolePools, p.id) ? rolePools[p.id] : STARTER_ROLES;
    const pool = roles.filter(id => owned.includes(id));
    const pair = roleOffers?.[p.id] ?? [pool[(2 * i) % pool.length], pool[(2 * i + 1) % pool.length]];
    if (!Array.isArray(pair) || pair.length !== 2 || pair[0] === pair[1] || !pair.every(id => ROLE_IDS.includes(id))) {
      throw new RuleError('每个座位至少需要两个不同的可用角色', 'config');
    }
    state.roleOffers[p.id] = [...pair];
  });
  for (const id of Object.keys(SPIRITS)) state.spirits[id] = freeSpot(state, START_POS);
  emit(state, 'season', `季节：${SEASONS[0].name}（${SEASONS[0].text}）`, {season: SEASONS[0].id});
  enterTurn(state);
  advance(state);
  return state;
}

export const current = state => state.players[state.turn];
const byId = (state, id) => state.players.find(p => p.id === id);
const name = (state, id) => byId(state, id)?.name ?? id;
const wrap = pos => ((pos % SIZE) + SIZE) % SIZE;
const alive = state => state.players.filter(x => !x.out);
const resting = (state, p) => p.rest !== null && p.rest !== undefined;
const onRing = p => !p.out && !p.lane && !p.rest;
export const isFork = (state, pos) => state.mode === 'race' && FORKS.includes(pos);
export const itemCount = p => Object.values(p.items).reduce((n, c) => n + c, 0);
const has = (p, id) => (p.items[id] || 0) > 0;
function takeItem(p, id) {
  p.items[id] -= 1;
  if (!p.items[id]) delete p.items[id];
}
function giveItem(state, p, id, why) {
  if (itemCount(p) >= MAX_ITEMS) {
    emit(state, 'item_full', `${p.name} 的包满了（最多 ${MAX_ITEMS} 件），${ITEMS[id].name}没装下`, {player: p.id});
    return false;
  }
  p.items[id] = (p.items[id] || 0) + 1;
  emit(state, 'item', `${p.name} ${why}：${ITEMS[id].name}（${ITEMS[id].text}）`, {player: p.id, item: id});
  return true;
}

function useItem(p, id) {
  takeItem(p, id);
  p.stats.itemsUsed += 1;
}

/** 找一个离 avoid 至少 5 格、不在角上、没有别的湖灵的格子。 */
function freeSpot(state, avoid) {
  const taken = new Set(Object.values(state.spirits || {}));
  const spots = BOARD.map((_, i) => i).filter(i => ![0, 6, 12, 18].includes(i) && !taken.has(i)
    && Math.min(wrap(i - avoid), wrap(avoid - i)) >= 5);
  return spots[Math.floor(nextRandom(state) * spots.length)];
}

const buffOf = (state, p) => (p.buff && p.buff.until > state.round ? p.buff.id : null);
const roleIs = (p, id) => p.role === id;
const skillReady = (state, p) => p.role && state.round >= p.skillReady;

/** 谁交给谁的实际租金：算上湖灵。 */
export function rentFor(state, pos, payer) {
  return rentBreakdown(state, pos, payer).amount;
}

function rentBreakdown(state, pos, payer) {
  const owner = byId(state, state.owners[pos]);
  const luck = owner && buffOf(state, owner) === 'luck';
  const skill = owner?.telling || (luck && owner.buff.summoned);
  const frost = payer && buffOf(state, payer) === 'frost' ? 1.5 : 1;
  const half = payer && (payer.halfRent || (payer.role === 'catkeeper' && (payer.rentsPaid ?? 0) < 2));
  const full = rentOf(state, pos) * (luck ? 1.5 : 1) * frost;
  const normal = skill ? rentOf(state, pos, false) * (luck && !owner.buff.summoned ? 1.5 : 1) * frost : full;
  // 普通租金照常结算，技能加价只收得到的现钱，不强制卖地。
  const due = divisor => Math.min(Math.round(full / divisor), Math.max(payer?.cash ?? Infinity, Math.round(normal / divisor)));
  const amount = due(half ? 2 : 1);
  return {amount, saved: half ? due(1) - amount : 0, premium: amount - Math.round(normal / (half ? 2 : 1))};
}

function emit(state, type, text, extra = {}) {
  const event = {step: state.step, round: state.round, type, text: themeText(state, text), ...extra};
  state.log.push(event);
  if (state.log.length > 400) state.log.splice(0, state.log.length - 400);
  return event;
}

export function seasonOf(state, round = state.round) {
  return SEASONS[Math.min(SEASONS.length - 1, Math.floor(((round - 1) * SEASONS.length) / state.maxRounds))];
}
const passBonus = (state, p) => (seasonOf(state).id === 'blizzard' ? 100 : PASS_BONUS) + (p && roleIs(p, 'fisher') ? 50 : 0);
export const iceFee = state => current(state).role === 'ferryman' ? 0 : (seasonOf(state).id === 'blizzard' ? 100 : ICE_FEE);

export const RENT_DIVISOR = 4;
export const LIGHT_RENT = [1, 4, 8];
export const baseRent = (pos, board = BOARD) => Math.round(board[pos].price / RENT_DIVISOR);
export const lightCost = (pos, p = null, board = BOARD) => Math.round((board[pos].price / 2) * (p && roleIs(p, 'lamplighter') ? 0.7 : 1));
export const deedCost = (pos, board = BOARD) => Math.round(board[pos].price * DEED_MARKUP);
export const isFrozen = (state, pos) => (state.frozen[pos] || 0) > state.round;
// 给网页图鉴用的数字：每块地的基础租、点灯价，和几条常用规则。
export const RULES_INFO = {
  baseRents: BOARD.map((c, pos) => (c.kind === 'lot' ? baseRent(pos) : 0)),
  lightCosts: BOARD.map((c, pos) => (c.kind === 'lot' ? lightCost(pos) : 0)),
  lightRent: LIGHT_RENT, maxLights: MAX_LIGHTS, passBonus: PASS_BONUS, iceFee: ICE_FEE,
  startCash: START_CASH, maxItems: MAX_ITEMS, giftEvery: GIFT_EVERY, duelStake: DUEL_STAKE,
  monsterTake: MONSTER_TAKE, monsterBounty: MONSTER_BOUNTY,
  laneToll: LANE_TOLL, laneTollStep: LANE_TOLL_STEP, restRounds: REST_ROUNDS,
};

export function ownsDistrict(state, playerId, district) {
  return state.board.every((c, i) => c.kind !== 'lot' || c.district !== district || state.owners[i] === playerId);
}

/** 不看冻住和季节的租金（点灯说明里用）。 */
function plainRent(state, pos, lights = state.lights[pos] || 0, owner = state.owners[pos]) {
  const base = baseRent(pos, state.board);
  if (lights) return base * LIGHT_RENT[lights];
  return ownsDistrict(state, owner, state.board[pos].district) ? base * 2 : base;
}
export function rentOf(state, pos, includeSkill = true) {
  const cell = state.board[pos];
  if (cell.kind !== 'lot' || !state.owners[pos] || isFrozen(state, pos)) return 0;
  const lights = state.lights[pos] || 0;
  let rent = plainRent(state, pos);
  const season = seasonOf(state).id;
  if (season === 'thaw' || (season === 'lantern' && lights)) rent = Math.round(rent * 1.5);
  if (includeSkill && byId(state, state.owners[pos])?.telling) rent = Math.round(rent * 1.5);
  return rent;
}

export function netWorth(state, player) {
  let worth = player.cash;
  for (const [pos, owner] of Object.entries(state.owners)) {
    if (owner !== player.id) continue;
    worth += state.board[pos].price + (state.lights[pos] || 0) * lightCost(Number(pos), null, state.board);
  }
  for (const [id, count] of Object.entries(player.items)) worth += Math.round(ITEMS[id].price / 2) * count;
  return worth;
}

function describeLanding(state, pos, mover) {
  const cell = state.board[pos];
  const label = `${pos} ${cell.name}`;
  if (cell.kind === 'lot') {
    const owner = state.owners[pos];
    if (!owner) return `${label}（无主，价 ${cell.price}）`;
    if (owner === mover.id) return `${label}（你的地）`;
    if (isFrozen(state, pos)) return `${label}（${name(state, owner)} 的地，冻住了，不用交租）`;
    return `${label}（${name(state, owner)} 的地，租 ${rentFor(state, pos, mover)}）`;
  }
  const notes = {start: '领钱', shop: '能买道具', ice: '掉进冰窟', star: '领一件道具', card: '抽一张潮风卡'};
  return `${label}（${notes[cell.kind]}）`;
}
function describeLandingFull(state, pos, mover, from, steps) {
  let text = describeLanding(state, pos, mover);
  const extras = [];
  for (const [id, at] of Object.entries(state.spirits)) {
    if (at === null || at === undefined) continue;
    if (steps > 0 && wrap(at - from) >= 1 && wrap(at - from) <= steps) extras.push(id === 'luck' ? '会碰上福灵' : (roleIs(mover, 'keeper') ? '路过霜灵（缠不上你）' : '会碰上霜灵'));
  }
  if (state.monster === pos && !roleIs(mover, 'keeper')) extras.push('雪怪在那！');
  const others = state.players.filter(o => !o.out && o.id !== mover.id && o.pos === pos).map(o => o.name);
  if (others.length) extras.push(`${others.join('、')}在那，可以对决`);
  return extras.length ? `${text}，${extras.join('，')}` : text;
}

const myLots = (state, id) => Object.keys(state.owners).map(Number).filter(pos => state.owners[pos] === id).sort((a, b) => a - b);
const canLight = (state, p, pos) => {
  const lights = state.lights[pos] || 0;
  return lights < MAX_LIGHTS && (lights < FREE_LIGHTS || ownsDistrict(state, p.id, state.board[pos].district));
};

/** 当前玩家此刻能做的全部动作：[{action, text}]。终局时为空。 */
/** 小路上走 steps 步会怎样：正好到亭子、停在小路上、冲过头往回退。 */
function laneLanding(p, steps) {
  const target = LANE_LEN + 1;
  let at = p.lane.step + steps;
  if (at === target) return {center: true};
  const bounced = at > target;
  if (bounced) at = target - (at - target);
  return {step: at, bounced, back: at <= 0};
}
function destText(state, p, steps) {
  if (!p.lane) return `落在 ${describeLandingFull(state, wrap(p.pos + steps), p, p.pos, steps)}`;
  const r = laneLanding(p, steps);
  if (r.center) return `正好到${CENTER_NAME}！（盖第 ${p.hearts + 1}/${state.goal} 个章${p.hearts + 1 >= state.goal ? '，直接赢' : ''}）`;
  if (r.back) return `冲过头滑回路口 ${p.lane.fork} ${state.board[p.lane.fork].name}，下回合还能再拐进来`;
  return `${r.bounced ? '冲过头往回退，' : ''}停在小路第 ${r.step} 格「${LANES[p.lane.fork].cells[r.step - 1]}」，离亭子还差 ${LANE_LEN + 1 - r.step} 步`;
}

export function legalActions(state) {
  return legalActionsRaw(state).map(o => ({...o, text: themeText(state, o.text)}));
}

function legalActionsRaw(state) {
  if (state.finished) return [];
  const p = current(state);
  switch (state.phase) {
    case 'role':
      return state.roleOffers[p.id].map(id => ({action: `role:${id}`, text: `当${ROLES[id].name}。被动：${ROLES[id].passive}；技能：${ROLES[id].skill}（用完等 ${ROLES[id].cd} 轮）`}));
    case 'monster': {
      const take = monsterTake(p);
      return [
        {action: 'pay', text: `被雪怪抢走 ${take}`},
        {action: 'use:pick', text: `用冰镐把雪怪打回冰窟，还能领赏金 ${MONSTER_BOUNTY}`},
      ];
    }
    case 'rest':
      return [{action: 'wait', text: `歇着，第 ${p.rest} 轮带着 ${START_CASH} 回来`}];
    case 'ice': {
      const fee = iceFee(state);
      if (!fee) return [{action: 'pay', text: '免费爬出冰窟，照常掷骰'}];
      return [
        ...(has(p, 'warmer') ? [{action: 'use:warmer', text: '用暖手宝免费爬出冰窟，然后照常掷骰'}] : []),
        ...(p.cash >= fee ? [{action: 'pay', text: `付 ${fee} 爬出冰窟，然后照常掷骰`}] : []),
        {action: 'wait', text: '在冰窟里等这一回合，下回合免费出来'},
      ];
    }
    case 'roll': {
      const need = p.lane ? LANE_LEN + 1 - p.lane.step : 0;
      const options = [{action: 'roll', text: p.lane ? `掷骰子（正好掷 ${need} 到湖心亭，多了会往回退）` : '掷骰子'}];
      if (!p.lane && isFork(state, p.pos) && p.lapReady && p.cash >= laneToll(p)) {
        options.push({action: 'path', text: `花 ${laneToll(p)} 拐进${LANES[p.pos].name}，然后掷骰往湖心亭走（正好走 ${LANE_LEN + 1} 步到亭子，盖第 ${p.hearts + 1}/${state.goal} 个章）`});
      }
      if (p.role === 'ferryman' && skillReady(state, p) && onRing(p)) {
        for (const o of state.players) if (onRing(o) && !o.iceTurns && o.pos !== p.pos) {
          options.push({action: `skill:${o.id}`, text: `渡湖：和 ${o.name} 换位到 ${o.pos} ${state.board[o.pos].name}，再掷骰`});
        }
      }
      if (roleIs(p, 'sledder') && skillReady(state, p)) options.push({action: 'skill', text: `${ROLES.sledder.name}技能「冲刺」：掷骰点数 +2`});
      if (has(p, 'sled')) {
        for (let n = 1; n <= (p.lane ? need : 6); n++) options.push({action: `sled:${n}`, text: `用雪橇直接滑 ${n} 格 → ${destText(state, p, n)}`});
      }
      return options;
    }
    case 'move': {
      const roll = state.pending.roll;
      const options = [{action: 'go', text: `走 ${roll} 格 → ${destText(state, p, roll)}`}];
      if (p.role === 'gambler' && skillReady(state, p)) options.push({action: 'skill', text: ROLES.gambler.skill});
      if (has(p, 'skate')) {
        options.push({action: 'skate+1', text: `用冰鞋多滑一格，走 ${roll + 1} 格 → ${destText(state, p, roll + 1)}`});
        if (roll > 1) options.push({action: 'skate-1', text: `用冰鞋少滑一格，走 ${roll - 1} 格 → ${destText(state, p, roll - 1)}`});
      }
      return options;
    }
    case 'card':
      return state.pending.cards.map(id => ({action: `card:${id}`, text: CARDS.find(c => c.id === id).text}));
    case 'buy': {
      const cell = state.board[state.pending.pos];
      return [
        ...(p.cash >= cell.price ? [{action: 'buy', text: `花 ${cell.price} 买下 ${state.pending.pos} ${cell.name}（剩 ${p.cash - cell.price}）`}] : []),
        {action: 'pass', text: '不买'},
      ];
    }
    case 'rent': {
      const {pos, amount} = state.pending;
      return [
        {action: 'pay', text: `交 ${amount} 租金给 ${name(state, state.owners[pos])}`},
        {action: 'use:pass', text: `用借宿券，这次 ${amount} 不用交`},
      ];
    }
    case 'shop': {
      const full = itemCount(p) >= MAX_ITEMS;
      const options = state.pending.offer
        .filter(id => !full && p.cash >= shopPrice(p, id))
        .map(id => ({action: `shop:${id}`, text: `花 ${shopPrice(p, id)} 买${ITEMS[id].name}：${ITEMS[id].text}（剩 ${p.cash - shopPrice(p, id)}）`}));
      options.push({action: 'leave', text: full ? '包满了，离开小铺' : '什么都不买，离开小铺'});
      return options;
    }
    case 'manage': {
      const options = [];
      for (const pos of myLots(state, p.id)) {
        if (!canLight(state, p, pos)) continue;
        const lights = state.lights[pos] || 0;
        const after = plainRent(state, pos, lights + 1, p.id);
        if (has(p, 'lantern')) options.push({action: `lantern:${pos}`, text: `用灯笼免费给 ${pos} ${state.board[pos].name} 点第 ${lights + 1} 盏暖灯（基础租变 ${after}）`});
        if (roleIs(p, 'lamplighter') && skillReady(state, p)) options.push({action: `skill:${pos}`, text: `${ROLES.lamplighter.name}技能「连灯」：免费给 ${pos} ${state.board[pos].name} 点第 ${lights + 1} 盏暖灯（基础租变 ${after}）`});
        if (p.cash >= lightCost(pos, p, state.board)) options.push({action: `light:${pos}`, text: `花 ${lightCost(pos, p, state.board)} 给 ${pos} ${state.board[pos].name} 点第 ${lights + 1} 盏暖灯（基础租变 ${after}）`});
      }
      for (const [key, owner] of Object.entries(state.owners)) {
        const pos = Number(key);
        if (owner === p.id) continue;
        if (has(p, 'pick') && byId(state, owner).role !== 'sculptor' && !isFrozen(state, pos)) {
          options.push({action: `pick:${pos}`, text: `用冰镐冻住 ${name(state, owner)} 的 ${pos} ${state.board[pos].name} ${FREEZE_ROUNDS} 轮（现在租 ${rentOf(state, pos)}）`});
        }
        if (has(p, 'deed') && !state.lights[pos] && p.cash >= deedCost(pos, state.board)) {
          const full = state.board.every((c, i) => c.kind !== 'lot' || c.district !== state.board[pos].district || i === pos || state.owners[i] === p.id);
          options.push({action: `deed:${pos}`, text: `用契书花 ${deedCost(pos, state.board)} 从 ${name(state, owner)} 手里买下 ${pos} ${state.board[pos].name}${full ? `，${DISTRICTS[state.board[pos].district].name}整片归你` : ''}`});
        }
      }
      if (skillReady(state, p)) {
        const target = pos => options.push({action: `skill:${pos}`, text: `${ROLES[p.role].skill} → ${pos} ${state.board[pos].name}`});
        if (p.role === 'builder') FORKS.filter(pos => !state.bridges[pos]).forEach(target);
        if (p.role === 'sculptor') {
          state.board.forEach((_, pos) => { if (!state.statues[pos]) target(pos); });
        }
        if (p.role === 'catkeeper') {
          for (const [pos, owner] of Object.entries(state.owners)) if (owner !== p.id && !state.cats[pos]) target(pos);
        }
        if ((p.role === 'drinker' && !p.halfRent) || (p.role === 'storyteller' && myLots(state, p.id).length) ||
            (p.role === 'courier' && onRing(p) && !p.iceTurns)) options.push({action: 'skill', text: ROLES[p.role].skill});
      }
      if (skillReady(state, p) && ['fisher', 'merchant', 'keeper', 'fox'].includes(p.role)) {
        const target = p.role === 'fox' ? richestOther(state, p) : null;
        if (p.role !== 'fox' || (target && target.cash > 0)) {
          const extra = p.role === 'fox' ? `（会从 ${target.name} 那拿 ${Math.min(80, target.cash)}）` : p.role === 'merchant' && itemCount(p) >= MAX_ITEMS ? '（包满了，拿不到）' : '';
          options.push({action: 'skill', text: `${ROLES[p.role].name}技能「${ROLES[p.role].skill}」${extra}`});
        }
      }
      if (!state.dueled) {
        for (const o of state.players) {
          if (!onRing(o) || !onRing(p) || o.id === p.id || o.pos !== p.pos || p.cash <= 0 || o.cash <= 0) continue;
          const tied = tieWinner(p, o);
          options.push({action: `duel:${o.id}`, text: `跟 ${o.name} 对决：两人各掷骰${roleIs(p, 'fox') ? '（你 +1）' : ''}${roleIs(o, 'fox') ? '（对方 +1）' : ''}，点大的赢，输的给赢的 ${DUEL_STAKE}（不够就给全部现金），${tied ? `平局由 ${tied.name} 赢` : '平局作罢'}`});
        }
      }
      options.push({action: 'end', text: '结束回合'});
      return options;
    }
    default:
      return [];
  }
}

/** 超时或兜底：最保守的那一个。 */
export function defaultAction(state) {
  if (state.phase === 'role' || state.phase === 'card') return legalActions(state)[0].action;
  const order = {rest: 'wait', ice: 'wait', roll: 'roll', move: 'go', buy: 'pass', rent: 'pay', shop: 'leave', manage: 'end', monster: 'pay'};
  return order[state.phase] ?? null;
}

export function applyAction(state, playerId, action) {
  if (state.finished) throw new RuleError('这局已经结束了', 'finished');
  const p = current(state);
  if (p.id !== playerId) throw new RuleError(`还没轮到你，现在是 ${p.name} 的回合`, 'not_your_turn');
  const normalized = String(action ?? '').trim();
  const legal = legalActions(state);
  if (!legal.some(o => o.action === normalized)) {
    throw new RuleError(`现在不能做「${normalized}」，能做的是：${legal.map(o => o.action).join(' / ')}`);
  }
  const before = state.log.length;
  applyStep(state, p, normalized, false);
  return state.log.slice(before);
}

/** 只有一个选项的步子（掷骰、直走、买不起只能不买、没东西能做只能结束）不让人等，直接替他走。
 *  这样 AI 每一次被叫到都是真有得选的时候。 */
function advance(state) {
  for (let guard = 0; guard < 1000 && !state.finished; guard++) {
    const legal = legalActions(state);
    if (legal.length !== 1) return;
    applyStep(state, current(state), legal[0].action, true);
  }
}

const shopPrice = (p, id) => Math.round(ITEMS[id].price * (roleIs(p, 'merchant') ? 0.8 : 1));
const monsterTake = p => Math.round(p.cash * MONSTER_TAKE);
function richestOther(state, p) {
  return state.players.filter(o => !o.out && o.id !== p.id).sort((a, b) => b.cash - a.cash)[0] || null;
}
function tieWinner(a, b) {
  if ((a.role === 'gambler') === (b.role === 'gambler')) return null;
  return a.role === 'gambler' ? a : b;
}

function useSkill(p, state) {
  p.skillReady = state.round + ROLES[p.role].cd;
}

function rollDie(state, p, bonus = 0) {
  const die = 1 + Math.floor(nextRandom(state) * 6);
  const penalty = p.chilled ? 2 : 0;
  p.chilled = false;
  const roll = Math.max(1, die + bonus - penalty);
  state.pending = {roll};
  state.phase = 'move';
  const detail = bonus || penalty ? `${die}${bonus ? '+2' : ''}${penalty ? '−2' : ''}=` : '';
  emit(state, 'roll', `${p.name}${bonus ? ' 用「冲刺」' : ''} 掷出 ${detail}${roll}`, {player: p.id, roll});
}

function applyStep(state, p, action, auto) {
  state.step += 1;
  if (auto) state.autoSteps += 1;
  const [verb, arg] = action.split(':');
  switch (state.phase) {
    case 'role':
      p.role = arg;
      if (state.mode === 'classic') p.cash += ROLES[arg].grant ?? 0;
      emit(state, 'role', `${p.name} 当了${ROLES[arg].name}（${ROLES[arg].passive}；技能 ${ROLES[arg].skill}）`, {player: p.id, role: arg});
      if (arg === 'sledder') giveItem(state, p, 'sled', `作为${ROLES.sledder.name}带上`);
      state.phase = p.iceTurns > 0 ? 'ice' : 'roll';
      break;
    case 'monster': {
      state.pending = null;
      state.phase = 'manage';
      if (verb === 'use') {
        useItem(p, 'pick');
        state.monster = ICE_POS;
        p.cash += MONSTER_BOUNTY;
        emit(state, 'monster_hit', `${p.name} 抡起冰镐把雪怪打回了冰窟，领到赏金 ${MONSTER_BOUNTY}`, {player: p.id});
      } else {
        monsterSteal(state, p);
      }
      landCell(state, p);
      break;
    }
    case 'rest':
      emit(state, 'rest', `${p.name} 在码头歇着（第 ${p.rest} 轮回来）`, {player: p.id});
      endTurn(state);
      break;
    case 'ice':
      p.iceTurns = 0;
      if (verb === 'use') {
        useItem(p, 'warmer');
        emit(state, 'ice_out', `${p.name} 捂着暖手宝爬出了冰窟`, {player: p.id});
        state.phase = 'roll';
      } else if (verb === 'pay') {
        const fee = iceFee(state);
        if (!fee) p.stats.passiveGold += seasonOf(state).id === 'blizzard' ? 100 : ICE_FEE;
        pay(state, p, fee, null);
        emit(state, 'ice_out', `${p.name} 付了 ${fee} 爬出冰窟`, {player: p.id});
        state.phase = 'roll';
      } else {
        emit(state, 'ice_wait', `${p.name} 在冰窟里等了一回合`, {player: p.id});
        endTurn(state);
      }
      break;
    case 'roll':
      if (verb === 'path') {
        const toll = laneToll(p);
        p.cash -= toll;
        if (p.role === 'builder') p.stats.passiveGold += toll;
        p.lane = {fork: p.pos, step: 0};
        emit(state, 'lane_enter', `${p.name} 花 ${toll} 拐进了${LANES[p.pos].name}，往${CENTER_NAME}去`, {player: p.id, fork: p.pos});
        break; // 还在掷骰阶段，接着掷
      }
      if (verb === 'skill') {
        useSkill(p, state);
        if (p.role === 'ferryman') {
          const other = byId(state, arg);
          [p.pos, other.pos] = [other.pos, p.pos];
          emit(state, 'swap', `${p.name} 和 ${other.name} 交换位置`, {player: p.id, with: other.id});
        } else rollDie(state, p, 2);
      } else if (verb === 'sled') {
        useItem(p, 'sled');
        emit(state, 'sled', `${p.name} 坐上雪橇，滑了 ${arg} 格`, {player: p.id});
        moveBy(state, p, Number(arg));
      } else {
        rollDie(state, p);
      }
      break;
    case 'move': {
      if (verb === 'skill') {
        useSkill(p, state);
        rollDie(state, p);
        break;
      }
      let steps = state.pending.roll;
      if (verb !== 'go') {
        useItem(p, 'skate');
        steps += action === 'skate+1' ? 1 : -1;
        emit(state, 'skate', `${p.name} 穿上冰鞋${action === 'skate+1' ? '多滑一格' : '少滑一格'}`, {player: p.id});
      }
      state.pending = null;
      moveBy(state, p, steps);
      break;
    }
    case 'card': {
      const {cards, skill} = state.pending;
      state.phase = 'manage';
      state.pending = null;
      const before = p.cash;
      resolveCard(state, p, arg, skill);
      if (skill) p.stats.skillGold += Math.max(0, p.cash - before);
      else if (arg !== cards[0]) {
        const first = CARDS.find(c => c.id === cards[0]);
        const chosen = CARDS.find(c => c.id === arg);
        if (first.cash != null && chosen.cash != null) p.stats.passiveGold += Math.max(0, chosen.cash - first.cash);
      }
      break;
    }
    case 'buy': {
      const pos = state.pending.pos;
      state.pending = null;
      if (verb === 'buy') {
        p.cash -= state.board[pos].price;
        state.owners[pos] = p.id;
        const full = ownsDistrict(state, p.id, state.board[pos].district) ? `，${DISTRICTS[state.board[pos].district].name}整片归他了` : '';
        emit(state, 'buy', `${p.name} 买下 ${pos} ${state.board[pos].name}${full}`, {player: p.id, pos});
      } else {
        emit(state, 'pass', `${p.name} 没买 ${pos} ${state.board[pos].name}`, {player: p.id, pos});
      }
      state.phase = 'manage';
      break;
    }
    case 'rent': {
      const {pos, amount} = state.pending;
      state.pending = null;
      state.phase = 'manage';
      if (verb === 'use') {
        useItem(p, 'pass');
        emit(state, 'rent_pass', `${p.name} 拿出借宿券，在 ${state.board[pos].name} 白住了一晚`, {player: p.id, pos});
      } else {
        chargeRent(state, p, pos, amount);
      }
      break;
    }
    case 'shop':
      if (verb === 'shop') {
        const price = shopPrice(p, arg);
        p.cash -= price;
        p.stats.passiveGold += ITEMS[arg].price - price;
        giveItem(state, p, arg, `在暖屋小铺花 ${price} 买了`);
      } else {
        emit(state, 'shop_leave', `${p.name} 逛完小铺走了`, {player: p.id});
      }
      state.pending = null;
      state.phase = 'manage';
      break;
    case 'manage': {
      const pos = Number(arg);
      if (verb === 'end') {
        endTurn(state);
      } else if (verb === 'light' || verb === 'lantern' || (verb === 'skill' && p.role === 'lamplighter')) {
        if (verb === 'skill') p.stats.skillGold += lightCost(pos, p, state.board);
        if (verb === 'light' || verb === 'skill') p.stats.passiveGold += lightCost(pos, null, state.board) - lightCost(pos, p, state.board);
        if (verb === 'light') p.cash -= lightCost(pos, p, state.board);
        else if (verb === 'lantern') useItem(p, 'lantern');
        else useSkill(p, state);
        state.lights[pos] = (state.lights[pos] || 0) + 1;
        emit(state, 'light', `${p.name} ${verb === 'lantern' ? '挂上灯笼，' : verb === 'skill' ? '用「连灯」' : ''}给 ${state.board[pos].name} 点了第 ${state.lights[pos]} 盏暖灯`, {player: p.id, pos});
      } else if (verb === 'skill') {
        useSkill(p, state);
        if (p.role === 'courier') drawCard(state, p, true);
        else if (p.role === 'storyteller' || p.role === 'drinker') {
          if (p.role === 'storyteller') p.telling = true;
          else p.halfRent = true;
          emit(state, 'skill', `${p.name} ${ROLES[p.role].skill}`, {player: p.id});
        } else if (arg !== undefined) {
          if (p.role === 'sculptor') state.statues[pos] = p.id;
          else {
            const markers = p.role === 'builder' ? state.bridges : state.cats;
            markers[pos] = {player: p.id, until: state.round + 2};
          }
          emit(state, 'skill', `${p.name} 在 ${pos} ${state.board[pos].name} 使用 ${ROLES[p.role].skill}`, {player: p.id, pos});
        } else if (p.role === 'fisher') {
          const gain = 50 + (1 + Math.floor(nextRandom(state) * 6)) * 20;
          p.cash += gain;
          p.stats.skillGold += gain;
          emit(state, 'skill', `${p.name} 凿冰垂钓，卖鱼得了 ${gain}`, {player: p.id});
        } else if (p.role === 'merchant') {
          emit(state, 'skill', `${p.name} 去进了一趟货`, {player: p.id});
          giveItem(state, p, randomItem(state), '进货拿到');
        } else if (p.role === 'keeper') {
          p.buff = {id: 'luck', summoned: true, until: state.round + SPIRIT_ROUNDS + 1};
          state.spirits.luck = null;
          emit(state, 'spirit', `${p.name} 提着灯唤来福灵，福灵跟着他 ${SPIRIT_ROUNDS} 轮`, {player: p.id, spirit: 'luck'});
        } else if (p.role === 'fox') {
          const target = richestOther(state, p);
          const take = Math.min(80, target.cash);
          target.cash -= take;
          p.cash += take;
          p.stats.skillGold += take;
          emit(state, 'skill', `${p.name} 顺手从 ${target.name} 那摸走了 ${take}`, {player: p.id, from: target.id});
        }
      } else if (verb === 'duel') {
        state.dueled = true;
        const o = byId(state, arg);
        const mine = 1 + Math.floor(nextRandom(state) * 6) + (roleIs(p, 'fox') ? 1 : 0);
        const theirs = 1 + Math.floor(nextRandom(state) * 6) + (roleIs(o, 'fox') ? 1 : 0);
        const tied = mine === theirs ? tieWinner(p, o) : null;
        if (mine === theirs && !tied) emit(state, 'duel', `${p.name} 跟 ${o.name} 对决，${mine} 比 ${theirs} 平手，各自散了`, {player: p.id, with: o.id});
        else {
          const [win, lose] = mine > theirs || tied === p ? [p, o] : [o, p];
          const stake = Math.min(DUEL_STAKE, lose.cash);
          lose.cash -= stake;
          win.cash += stake;
          win.stats.duelsWon += 1;
          if (tied || (win.role === 'fox' && Math.abs(mine - theirs) === 1)) win.stats.passiveGold += stake;
          emit(state, 'duel', `${p.name} 跟 ${o.name} 对决，${mine} 比 ${theirs}，${win.name} 赢走 ${stake}`, {player: p.id, with: o.id, winner: win.id});
        }
      } else if (verb === 'pick') {
        useItem(p, 'pick');
        state.frozen[pos] = state.round + FREEZE_ROUNDS + 1;
        emit(state, 'freeze', `${p.name} 抡起冰镐，把 ${name(state, state.owners[pos])} 的 ${state.board[pos].name} 冻住了 ${FREEZE_ROUNDS} 轮`, {player: p.id, pos});
      } else if (verb === 'deed') {
        useItem(p, 'deed');
        const from = state.owners[pos];
        const cost = deedCost(pos, state.board);
        p.cash -= cost;
        byId(state, from).cash += cost;
        state.owners[pos] = p.id;
        delete state.frozen[pos];
        delete state.cats[pos];
        emit(state, 'deed', `${p.name} 拿出契书，花 ${cost} 从 ${name(state, from)} 手里买下 ${state.board[pos].name}`, {player: p.id, pos, from});
      }
      break;
    }
  }
  // 结算里可能有人破产（交租、潮风卡）：只剩一人就终局；轮到的人破产了就换下一个。
  if (!state.finished) {
    if (alive(state).length <= 1) finish(state, 'last_standing');
    else if (current(state).out || (resting(state, current(state)) && state.phase !== 'rest')) endTurn(state);
  }
  if (!auto) advance(state);
}

function moveLane(state, p, steps) {
  state.phase = 'manage';
  state.pending = null;
  const lane = LANES[p.lane.fork];
  const r = laneLanding(p, steps);
  if (r.center) {
    p.hearts += 1;
    p.stamps.push(p.lane.fork);
    emit(state, 'center', `${p.name} 从${LANES[p.lane.fork].name}走到了${CENTER_NAME}，盖了第 ${p.hearts}/${state.goal} 个章`, {player: p.id, hearts: p.hearts, fork: p.lane.fork});
    p.lane = null;
    p.lapReady = false;
    if (p.hearts >= state.goal) return finish(state, 'goal');
    p.pos = START_POS;
    emit(state, 'move', `${p.name} 从${CENTER_NAME}坐船回到码头`, {player: p.id, to: START_POS});
    giveItem(state, p, randomItem(state), '亭子里的人送了');
    return;
  }
  if (r.back) {
    emit(state, 'lane_back', `${p.name} 冲过了头，一路滑回路口 ${state.board[p.lane.fork].name}`, {player: p.id});
    p.lane = null;
    onStop(state, p);
    return;
  }
  p.lane.step = r.step;
  emit(state, 'lane_move', `${p.name} ${r.bounced ? '冲过头又退回来，' : ''}走到${lane.name}第 ${r.step} 格「${lane.cells[r.step - 1]}」`, {player: p.id, step: r.step});
}

function moveBy(state, p, steps) {
  if (p.lane) return moveLane(state, p, steps);
  const from = p.pos;
  const to = wrap(from + steps);
  if (steps > 0) {
    for (const [id, at] of Object.entries(state.spirits)) {
      if (at === null || at === undefined) continue;
      const ahead = wrap(at - from);
      if (ahead < 1 || ahead > steps) continue;
      if (id === 'frost' && roleIs(p, 'keeper')) continue;
      p.buff = {id, until: state.round + SPIRIT_ROUNDS + 1};
      state.spirits[id] = null;
      emit(state, 'spirit', `${p.name} 碰上了${SPIRITS[id].name}：${SPIRITS[id].text}`, {player: p.id, spirit: id});
    }
  }
  if (steps > 0 && from + steps >= SIZE) {
    p.lapReady = true;
    const bonus = passBonus(state, p);
    p.cash += bonus;
    if (p.role === 'fisher') p.stats.passiveGold += 50;
    emit(state, 'pass_start', `${p.name} 经过码头，领 ${bonus}`, {player: p.id});
  }
  for (let i = 1; i <= steps; i++) {
    const fork = wrap(from + i);
    const bridge = state.bridges[fork];
    if (bridge && bridge.player !== p.id) {
      const amount = pay(state, p, Math.min(30, p.cash), bridge.player);
      byId(state, bridge.player).stats.skillGold += amount;
      emit(state, 'toll', `${p.name} 在路口 ${fork} 向 ${name(state, bridge.player)} 交过路钱 ${amount}`,
        {player: p.id, to: bridge.player, amount, pos: fork});
    }
  }
  p.pos = to;
  emit(state, 'move', `${p.name} 走到 ${to} ${state.board[to].name}`, {player: p.id, from, to});
  land(state, p);
}

function onStop(state, p) {
  if (p.role === 'builder' && FORKS.includes(p.pos)) {
    p.cash += 80;
    p.stats.passiveGold += 80;
    emit(state, 'fork', `${p.name} 停在路口，领 80`, {player: p.id});
  }
  const artist = state.statues[p.pos];
  if (artist && artist !== p.id) {
    delete state.statues[p.pos];
    p.chilled = true;
    emit(state, 'statue', `${p.name} 遇到冰雕，下次掷骰减 2`, {player: p.id, from: artist, pos: p.pos});
  }
}

function land(state, p) {
  onStop(state, p);
  const pos = p.pos;
  state.phase = 'manage';
  state.pending = null;
  if (state.monster === pos && p.role === 'keeper' && !has(p, 'pick')) p.stats.passiveGold += monsterTake(p);
  if (state.monster === pos && !roleIs(p, 'keeper') && p.cash > 0) {
    if (has(p, 'pick')) {
      state.phase = 'monster';
      return;
    }
    monsterSteal(state, p);
  }
  landCell(state, p);
}

/** 落地以后这一格本身的效果（买地、交租、冰窟、观星台、小铺、潮风）。 */
function landCell(state, p) {
  const pos = p.pos;
  const cell = state.board[pos];
  if (cell.kind === 'lot') {
    const owner = state.owners[pos];
    if (!owner) {
      state.phase = 'buy';
      state.pending = {pos};
    } else if (owner !== p.id) {
      const amount = rentFor(state, pos, p);
      if (!amount) emit(state, 'rent_frozen', `${state.board[pos].name} 冻住了，${p.name} 不用交租`, {player: p.id, pos});
      else if (has(p, 'pass')) {
        state.phase = 'rent';
        state.pending = {pos, amount};
      } else chargeRent(state, p, pos, amount);
    }
  } else if (cell.kind === 'ice') {
    sendToIce(state, p);
  } else if (cell.kind === 'star') {
    giveItem(state, p, randomItem(state), '在观星台许愿，得到');
  } else if (cell.kind === 'shop') {
    const offer = [randomItem(state)];
    while (offer.length < (roleIs(p, 'merchant') ? 3 : 2)) offer.push(randomItem(state, offer));
    state.phase = 'shop';
    state.pending = {offer};
    emit(state, 'shop', `${p.name} 走进暖屋小铺，今天有${state.pending.offer.map(id => ITEMS[id].name).join('和')}`, {player: p.id});
  } else if (cell.kind === 'card') {
    drawCard(state, p);
  }
}

function monsterSteal(state, p) {
  const take = monsterTake(p);
  if (!take) return;
  p.cash -= take;
  emit(state, 'monster', `雪怪扑向 ${p.name}，抢走了 ${take}`, {player: p.id, amount: take});
}

function chargeRent(state, p, pos, amount) {
  const owner = state.owners[pos];
  const {saved, premium} = rentBreakdown(state, pos, p);
  const paid = pay(state, p, amount, owner);
  const cat = state.cats[pos];
  if (paid) {
    if (p.halfRent) { p.stats.skillGold += saved; p.halfRent = false; }
    else p.stats.passiveGold += saved;
    if (p.role === 'catkeeper') p.rentsPaid = (p.rentsPaid ?? 0) + 1;
  }
  p.stats.rentPaid += paid;
  const share = cat ? Math.floor(paid * 0.3) : 0;
  const landlord = byId(state, owner);
  landlord.stats.rentGot += paid - share;
  landlord.stats.skillGold += premium - (cat ? share - Math.floor((paid - premium) * 0.3) : 0);
  if (share) {
    const keeper = byId(state, cat.player);
    landlord.cash -= share;
    keeper.cash += share;
    keeper.stats.rentGot += share;
    keeper.stats.skillGold += share;
    emit(state, 'share', `${keeper.name} 的猫分到 ${share} 租金`, {player: keeper.id, pos, amount: share});
  }
  emit(state, 'rent', `${p.name} 付给 ${name(state, owner)} 租金 ${paid}`, {player: p.id, to: owner, amount: paid});
}

function sendToIce(state, p) {
  p.pos = ICE_POS;
  p.iceTurns = 1;
  emit(state, 'ice', `${p.name} 掉进了冰窟`, {player: p.id});
}

function drawCard(state, p, skill = false) {
  if (!state.deck.length) state.deck = shuffledDeck(state);
  const drawn = state.deck.shift();
  if (p.role === 'courier') {
    if (!state.deck.length) {
      state.deck = shuffledDeck(state);
      if (state.deck[0] === drawn) state.deck.push(state.deck.shift());
    }
    state.phase = 'card';
    state.pending = {cards: [drawn, state.deck.shift()], skill};
    return;
  }
  resolveCard(state, p, drawn);
}

function resolveCard(state, p, drawn, skill = false) {
  // 主动捎信的直接支出只扣现金。自然抽卡仍走正常的变卖和破产规则。
  const charge = (from, amount, to) => pay(state, from, skill ? Math.min(amount, from.cash) : amount, to);
  const card = CARDS.find(c => c.id === drawn);
  emit(state, 'card', `${p.name} 抽到潮风卡：${card.text}`, {player: p.id, card: card.id});
  if (card.cash > 0) p.cash += card.cash;
  else if (card.cash < 0) charge(p, -card.cash, null);
  else if (card.item) giveItem(state, p, randomItem(state), '拆开一看');
  else if (card.toIce) sendToIce(state, p);
  else if (card.thaw) state.frozen = {};
  else if (card.moveTo !== undefined) moveBy(state, p, wrap(card.moveTo - p.pos) || SIZE);
  else if (card.moveBy) {
    p.pos = wrap(p.pos + card.moveBy);
    emit(state, 'move', `${p.name} 退到 ${p.pos} ${state.board[p.pos].name}`, {player: p.id, to: p.pos});
    land(state, p);
  } else if (card.fromEach) {
    for (const other of alive(state)) if (other.id !== p.id && !p.out) charge(other, card.fromEach, p.id);
  } else if (card.toEach) {
    for (const other of alive(state)) if (other.id !== p.id && !p.out) charge(p, card.toEach, other.id);
  } else if (card.perLight) {
    const count = Object.entries(state.lights).filter(([pos]) => state.owners[pos] === p.id).reduce((n, [, l]) => n + l, 0);
    if (count) charge(p, count * card.perLight, null);
  }
}

/** 付钱；不够就自动变卖，还不够就破产。返回实际付出的数。to=null 付给湖（银行）。 */
function pay(state, payer, amount, to) {
  if (amount <= 0 || payer.out) return 0;
  if (payer.cash < amount) liquidate(state, payer, amount);
  const paid = Math.min(amount, payer.cash);
  payer.cash -= paid;
  if (to) byId(state, to).cash += paid;
  if (paid < amount) bankrupt(state, payer);
  return paid;
}

function liquidate(state, p, need) {
  function sell(price) {
    const income = Math.round(price * (p.role === 'drinker' ? 0.8 : 0.5));
    p.cash += income;
    p.stats.passiveGold += income - Math.round(price * 0.5);
  }
  const mine = () => myLots(state, p.id).sort((a, b) => state.board[a].price - state.board[b].price || a - b);
  for (const pos of mine()) {
    while (p.cash < need && state.lights[pos]) {
      state.lights[pos] -= 1;
      if (!state.lights[pos]) delete state.lights[pos];
      sell(lightCost(pos, null, state.board));
      emit(state, 'sell_light', `${p.name} 卖掉 ${state.board[pos].name} 的一盏暖灯`, {player: p.id, pos});
    }
  }
  for (const pos of mine()) {
    if (p.cash >= need) break;
    delete state.owners[pos];
    delete state.frozen[pos];
    delete state.cats[pos];
    sell(state.board[pos].price);
    emit(state, 'sell_lot', `${p.name} 把 ${state.board[pos].name} 卖回给湖`, {player: p.id, pos});
  }
}

function bankrupt(state, p) {
  p.cash = 0;
  for (const pos of Object.keys(state.owners)) {
    if (state.owners[pos] === p.id) { delete state.owners[pos]; delete state.lights[pos]; delete state.frozen[pos]; delete state.cats[pos]; }
  }
  for (const markers of [state.bridges, state.cats]) {
    for (const [pos, mark] of Object.entries(markers)) if (mark.player === p.id) delete markers[pos];
  }
  for (const [pos, owner] of Object.entries(state.statues)) if (owner === p.id) delete state.statues[pos];
  if (state.broke === 'rest') {
    // 不出局：地全还给湖，回码头歇几轮，再带着开局的钱回来。道具和到过湖心亭的次数都留着。
    p.rest = state.round + REST_ROUNDS + 1;
    p.pos = START_POS;
    p.lane = null;
    p.iceTurns = 0;
    emit(state, 'broke_rest', `${p.name} 没钱了，地都还给了湖，回码头歇 ${REST_ROUNDS} 轮，第 ${p.rest} 轮带着 ${START_CASH} 回来`, {player: p.id, until: p.rest});
    return;
  }
  p.out = true;
  p.items = {};
  emit(state, 'bankrupt', `${p.name} 破产出局`, {player: p.id});
}

function endTurn(state) {
  state.pending = null;
  if (alive(state).length <= 1) return finish(state, 'last_standing');
  let next = state.turn;
  const before = seasonOf(state);
  const roundBefore = state.round;
  do {
    next = (next + 1) % state.players.length;
    if (next === 0) state.round += 1;
  } while (state.players[next].out);
  if (state.round > state.maxRounds) { state.round = state.maxRounds; return finish(state, 'rounds'); }
  const newRound = state.round !== roundBefore;
  const season = seasonOf(state);
  if (season.id !== before.id) {
    emit(state, 'season', `季节变了：${season.name}（${season.text}）`, {season: season.id});
    for (const p of alive(state)) if (p.role === 'storyteller' && !p.rest) {
      p.cash += 200;
      p.stats.passiveGold += 200;
      emit(state, 'story', `${p.name} 换季领 200`, {player: p.id});
    }
  }
  if (newRound) startRound(state);
  state.turn = next;
  state.dueled = false;
  enterTurn(state);
}

/** 每轮开头：湖灵回来、雪怪走动、每 5 轮发礼物。 */
function startRound(state) {
  for (const p of state.players) if (p.buff && p.buff.until <= state.round) {
    emit(state, 'spirit_leave', `${SPIRITS[p.buff.id].name}离开了 ${p.name}`, {player: p.id});
    const id = p.buff.id;
    p.buff = null;
    if (state.spirits[id] === null) state.spirits[id] = freeSpot(state, p.pos);
  }
  for (const id of Object.keys(state.spirits)) {
    if (state.spirits[id] === null && !state.players.some(p => p.buff?.id === id && !p.out)) state.spirits[id] = freeSpot(state, START_POS);
  }
  const season = seasonOf(state).id;
  if ((season === 'blizzard' || season === 'thaw') && state.monster === null) {
    state.monster = ICE_POS;
    emit(state, 'monster_spawn', '冰窟里爬出来一只雪怪！停在它那格会被抢走一成半现金，冰镐能把它打回去', {});
  } else if (state.monster !== null) {
    const steps = 1 + Math.floor(nextRandom(state) * 6) + (season === 'thaw' ? 2 : 0);
    state.monster = wrap(state.monster + steps);
    emit(state, 'monster_move', `雪怪往前挪了 ${steps} 格，到了 ${state.monster} ${state.board[state.monster].name}`, {to: state.monster});
    for (const p of state.players) if (onRing(p) && p.pos === state.monster) {
      if (p.role === 'keeper') p.stats.passiveGold += monsterTake(p);
      else monsterSteal(state, p);
    }
  }
  if (state.round > 1 && (state.round - 1) % GIFT_EVERY === 0) {
    emit(state, 'gift_round', `第 ${state.round} 轮：湖边集市给每人送一件礼物`, {});
    for (const p of state.players) if (!p.out) giveItem(state, p, randomItem(state), '收到礼物');
  }
}

function enterTurn(state) {
  const p = current(state);
  if (p.telling) p.telling = false;
  for (const markers of [state.bridges, state.cats]) {
    for (const [pos, mark] of Object.entries(markers)) {
      if (mark.player === p.id && mark.until <= state.round) delete markers[pos];
    }
  }
  if (resting(state, p)) {
    if (state.round < p.rest) { state.phase = 'rest'; return; }
    p.rest = null;
    p.cash = START_CASH;
    emit(state, 'back', `${p.name} 歇好了，带着 ${START_CASH} 从码头重新出发`, {player: p.id});
  }
  state.phase = !p.role ? 'role' : p.iceTurns > 0 ? 'ice' : 'roll';
}

function finish(state, reason) {
  state.finished = true;
  state.phase = 'finished';
  state.pending = null;
  // 终局奖章（走满回合才发）：每项给最多的人（并列都给）加身家。
  state.awards = [];
  if (reason === 'rounds' && state.mode !== 'race') {
    const live = state.players.filter(p => !p.out);
    // 每项先比数量，数量一样再比价值（地价、点了灯的地价、交的租），还一样才并列。
    const lotsOf = p => myLots(state, p.id);
    const lots = p => [lotsOf(p).length, lotsOf(p).reduce((n, pos) => n + state.board[pos].price, 0)];
    const lamps = p => [lotsOf(p).reduce((n, pos) => n + (state.lights[pos] || 0), 0), lotsOf(p).reduce((n, pos) => n + (state.lights[pos] || 0) * state.board[pos].price, 0)];
    const awards = [
      ['最大地主', lots, 300, '块地'], ['灯王', lamps, 200, '盏灯'],
      ['道具达人', p => [p.stats.itemsUsed, 0], 200, '件道具'], ['交租王', p => [p.stats.rentPaid, 0], 200, '租金'],
    ];
    const better = (x, y) => x[0] - y[0] || x[1] - y[1];
    for (const [title, value, bonus, unit] of awards) {
      const best = live.map(value).sort(better).at(-1);
      if (!best || best[0] <= 0) continue;
      for (const p of live.filter(x => better(value(x), best) === 0)) {
        p.cash += bonus;
        state.awards.push({title, player: p.id, name: p.name, bonus, value: best[0]});
        emit(state, 'award', `奖章「${title}」给 ${p.name}（${best[0]} ${unit}），身家 +${bonus}`, {player: p.id});
      }
    }
  }
  // 活着的按身家排；出局的排在后面，越晚出局名次越前。
  const outOrder = state.log.filter(e => e.type === 'bankrupt').map(e => e.player);
  const winner = reason === 'goal' ? current(state).id : null;
  const live = state.players.filter(p => !p.out).map(p => ({id: p.id, name: p.name, worth: netWorth(state, p), out: false, ...(state.mode === 'race' ? {hearts: p.hearts} : {})}))
    .sort((a, b) => (b.id === winner) - (a.id === winner) || (state.mode === 'race' ? b.hearts - a.hearts : 0) || b.worth - a.worth);
  const dead = state.players.filter(p => p.out).map(p => ({id: p.id, name: p.name, worth: 0, out: true}))
    .sort((a, b) => outOrder.indexOf(b.id) - outOrder.indexOf(a.id));
  state.ranking = [...live, ...dead].map((r, i) => ({place: i + 1, ...r}));
  const why = {rounds: '走满回合', last_standing: '只剩一人', goal: `${state.ranking[0].name} 第 ${state.goal} 次到了${CENTER_NAME}`}[reason];
  emit(state, 'finish', `终局（${why}）：${state.ranking[0].name} 第一`, {reason});
}

// ---- 给模型读的文字 ----

export const HOW_TO_PLAY = [
  '雪湖地契：24 格绕着雪湖，一颗骰子，买地收租。每人 1500 雪币、1 双冰鞋。',
  '每一步从 legal 里挑一个 action 原样发回就行，不用自己拼参数；只有一个选项的步子会自动替你走。',
  '无主的地可以买；别人的地交租：基础租=地价/4，整片街区同一主人×2，1 盏暖灯×4，2 盏×8。',
  '回合末能给自己的地点暖灯（每盏花地价一半，最多 2 盏；第二盏要整片街区都是你的）。',
  `道具（最多带 ${MAX_ITEMS} 件）：${ITEM_IDS.map(id => `${ITEMS[id].name}=${ITEMS[id].text}`).join('；')}。`,
  '道具来源：观星台送一件，潮风卡里有包裹，暖屋小铺每次摆两件可以买。',
  `季节按回合四等分：${SEASONS.map(s => `${s.name}（${s.text}）`).join(' → ')}。`,
  '冰窟：掉进去下回合付钱、用暖手宝或等一回合。经过码头领钱。',
  `角色（开局二选一）：${ROLE_IDS.map(id => `${ROLES[id].name}=${ROLES[id].passive}，技能${ROLES[id].skill}`).join('；')}。`,
  `湖灵：福灵让你收的租 ×1.5，霜灵让你交的租 ×1.5，经过它那格就跟上你 ${SPIRIT_ROUNDS} 轮。`,
  `对决：停在有人的格子上可以跟他对决，各掷骰点大的赢 ${DUEL_STAKE}。雪怪暴风雪季出来，停在它那格被抢一成半现金，冰镐能把它打回冰窟领 ${MONSTER_BOUNTY}。`,
  `每 ${GIFT_EVERY} 轮人人送一件道具。走满回合时发奖章：最大地主 +300、灯王 +200、道具达人 +200、交租王 +200。`,
  '钱不够会自动卖灯卖地，再不够就破产。只剩一人或走满回合结束，按现金+地价+灯钱+道具半价+奖章排名。',
  `另一种玩法「抢${CENTER_NAME}」：每条边正中间（${FORKS.join('、')} 号格）是路口，回合开始站在路口可以拐进小路（action=path，第一次付 ${LANE_TOLL}，之后每次多 ${LANE_TOLL_STEP}），小路 ${LANE_LEN} 格，正好走到第 ${LANE_LEN + 1} 步才到亭子，多了往回退；每到一次盖一个章，先盖够的人赢；每个章之前要先绕湖一圈经过码头。开局 map=random 会打乱片区顺序和潮风格位置。`,
  `开局时可以选「没钱不出局」：地还给湖，回码头歇 ${REST_ROUNDS} 轮，再带着 ${START_CASH} 回来（抢湖心亭默认这样）。`,
].join('\n');

const itemsText = p => {
  const list = Object.entries(p.items).map(([id, n]) => `${ITEMS[id].name}${n > 1 ? `×${n}` : ''}`);
  return list.length ? list.join('、') : '无';
};

export function boardText(state, viewerId = null) {
  return themeText(state, boardTextRaw(state, viewerId));
}

function boardTextRaw(state, viewerId = null) {
  const lines = [];
  const season = seasonOf(state);
  const status = state.finished ? '已结束' : `第 ${state.round}/${state.maxRounds} 轮 · ${season.name}（${season.text}），轮到 ${current(state).name}（${phaseName(state.phase)}）`;
  lines.push(`【雪湖地契】${status}`);
  if (state.mode === 'race') lines.push(`玩法：抢${CENTER_NAME}，先盖满 ${state.goal} 个章的人赢。路口是 ${FORKS.map(f => `${f} ${state.board[f].name}`).join('、')}：回合开始站在路口，可以拐进小路（第一次付 ${LANE_TOLL}，之后每次多 ${LANE_TOLL_STEP}），小路 ${LANE_LEN} 格，要正好走到第 ${LANE_LEN + 1} 步才算到亭子，多了往回退。到了亭子坐船回码头，送一件道具。`);
  if (state.mode === 'race') lines.push('每盖一个章之前，要先绕湖一圈经过码头，才能拐进小路。');
  if (state.map === 'sakura') lines.push('这局是樱花地图：规则和雪湖一样，地名换了；春风卡有三张，在 2、9、20 号格，地少一块。');
  if (state.map === 'random') lines.push('这局是随机地图：片区顺序和潮风格位置跟平时不一样，以下面的格子表为准。');
  if (state.broke === 'rest') lines.push(`没钱不出局：地还给湖，回码头歇 ${REST_ROUNDS} 轮，再带着 ${START_CASH} 回来。`);
  if (!state.finished && state.phase === 'move') lines.push(`${current(state).name} 刚掷出 ${state.pending.roll}`);
  lines.push('玩家：');
  for (const p of state.players) {
    const me = p.id === viewerId ? '（你）' : '';
    const where = p.out ? '已破产' : p.rest ? `在码头歇着（第 ${p.rest} 轮带着 ${START_CASH} 回来）`
      : p.lane ? `在${LANES[p.lane.fork].name}第 ${p.lane.step} 格（离${CENTER_NAME}还差 ${LANE_LEN + 1 - p.lane.step} 步，要正好掷到）`
      : `在 ${p.pos} ${state.board[p.pos].name}${p.iceTurns ? '（困在冰窟）' : ''}${isFork(state, p.pos) ? '（路口）' : ''}`;
    const hearts = state.mode === 'race' ? `，湖心亭章 ${p.hearts}/${state.goal}${p.stamps.length ? `（走过 ${p.stamps.map(f => LANES[f].name).join('、')}）` : ''}` : '';
    const role = p.role ? `${ROLES[p.role].name}${skillReady(state, p) ? '（技能可用）' : `（技能第 ${p.skillReady} 轮好）`}` : '还没选角色';
    const effects = [p.chilled && '下次掷骰减 2', p.halfRent && '下次交租减半', p.telling && '收租 ×1.5',
      p.role === 'catkeeper' && (p.rentsPaid ?? 0) < 2 && '剩余半价交租 ' + (2 - (p.rentsPaid ?? 0)) + ' 次'].filter(Boolean);
    const buff = buffOf(state, p) ? `，${SPIRITS[p.buff.id].name}跟着（到第 ${p.buff.until - 1} 轮）` : '';
    lines.push(`- ${p.id} ${p.name}${me}：${role}，现金 ${p.cash}，道具 ${itemsText(p)}，${where}${buff}，身家 ${p.out ? 0 : netWorth(state, p)}${hearts}${effects.length ? '，' + effects.join('、') : ''}`);
  }
  const roaming = Object.entries(state.spirits).filter(([, at]) => at !== null && at !== undefined).map(([id, at]) => `${SPIRITS[id].name}在 ${at}`);
  if (state.monster !== null) roaming.push(`雪怪在 ${state.monster}`);
  if (roaming.length) lines.push(`湖边：${roaming.join('，')}（福灵让你收的租 ×1.5，霜灵让你交的租 ×1.5，经过就跟上你；停在雪怪那格会被抢一成半现金）`);
  lines.push('格子（格号 名字 · 街区 · 价 · 主人/灯/租 · 谁在这）：');
  state.board.forEach((cell, pos) => {
    const here = state.players.filter(p => !p.out && p.pos === pos).map(p => p.name).join('、');
    let detail;
    if (cell.kind === 'lot') {
      const owner = state.owners[pos];
      const frozen = isFrozen(state, pos) ? ` 冻到第${state.frozen[pos] - 1}轮` : '';
      detail = `${DISTRICTS[cell.district].name} · ${cell.price} · ${owner ? `${name(state, owner)}${state.lights[pos] ? ` ${state.lights[pos]}灯` : ''} 租${rentOf(state, pos)}${frozen}` : '无主'}`;
    } else {
      detail = {start: '起点，经过领钱', shop: '小铺，能买道具', ice: '冰窟', star: '送一件道具', card: '抽潮风卡'}[cell.kind];
    }
    lines.push(`${String(pos).padStart(2, ' ')} ${cell.name} · ${detail}${here ? ` ← ${here}` : ''}`);
  });
  for (const [pos, mark] of Object.entries(state.bridges)) lines.push(`路口 ${pos} 归 ${name(state, mark.player)} 收过路钱，至第 ${mark.until} 轮本人行动前`);
  for (const [pos, mark] of Object.entries(state.cats)) lines.push(`${name(state, mark.player)} 的猫守在 ${pos}，至第 ${mark.until} 轮本人行动前`);
  for (const [pos, id] of Object.entries(state.statues)) lines.push(`${name(state, id)} 的冰雕立在 ${pos}`);
  const recent = state.log.slice(-6).map(e => `· ${e.text}`);
  if (recent.length) lines.push('最近：', ...recent);
  if (state.awards?.length) lines.push('奖章：' + state.awards.map(a => `${a.title} ${a.name} +${a.bonus}`).join('，'));
  if (state.finished) lines.push('名次：' + state.ranking.map(r => `${r.place}. ${r.name} ${r.worth}`).join('，'));
  return lines.join('\n');
}

export function phaseName(phase) {
  return {card: '挑潮风卡', rest: '歇着', role: '选角色', monster: '撞上雪怪', ice: '冰窟里', roll: '掷骰', move: '选怎么走', buy: '买不买', rent: '交租还是用借宿券', shop: '逛小铺', manage: '点灯、用道具或结束', finished: '终局'}[phase] ?? phase;
}

/** 公开局面（网页、观战）。不含任何凭证。 */
export function publicView(state) {
  const frozen = Object.fromEntries(Object.entries(state.frozen).filter(([pos]) => isFrozen(state, Number(pos))));
  return {
    mode: state.mode, goal: state.goal, broke: state.broke,
    map: state.map, board: state.board, places: {center: themeOf(state).center, lanes: themeOf(state).lanes, districts: themeOf(state).districts, words: themeOf(state).words},
    round: state.round, maxRounds: state.maxRounds, step: state.step, season: (() => { const se = seasonOf(state); return {...se, name: themeText(state, se.name), text: themeText(state, se.text)}; })(),
    turn: state.finished ? null : current(state).id,
    phase: state.phase, pending: state.pending,
    players: state.players.map(p => ({...p, items: {...p.items}, worth: p.out ? 0 : netWorth(state, p)})),
    bridges: state.bridges, statues: state.statues, cats: state.cats,
    owners: state.owners, lights: state.lights, frozen, spirits: state.spirits, monster: state.monster, awards: state.awards,
    rents: Object.fromEntries(Object.keys(state.owners).map(pos => [pos, rentOf(state, Number(pos))])),
    log: state.log.slice(-40), finished: state.finished, ranking: state.ranking,
  };
}
