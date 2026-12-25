// 内置规则机器人：补位、看戏、测平衡用。只读 legalActions，跟 AI 代理看到的是同一套选项。
import {CARDS, current, deedCost, isFork, isFrozen, ITEMS, laneToll, legalActions, lightCost, rentOf, SIZE} from './engine.mjs';

export const BOT_NAMES = {steady: '稳稳', greedy: '贪贪', random: '骰骰'};
export const BOT_KINDS = Object.keys(BOT_NAMES);

function landingScore(state, p, pos, reserve) {
  // 抢湖心亭：停在路口最要紧（下回合就能拐进小路）
  const fork = isFork(state, pos) && p.cash >= laneToll(p) + 50 ? 45 : 0;
  return fork + cellScore(state, p, pos, reserve);
}
function cellScore(state, p, pos, reserve) {
  const cell = state.board[pos];
  if (cell.kind === 'lot') {
    const owner = state.owners[pos];
    if (!owner) return p.cash - cell.price >= reserve ? 30 + cell.price / 20 : 0;
    if (owner === p.id) return 5;
    return -rentOf(state, pos);
  }
  return {start: 10, star: 20, shop: 12, card: 0, ice: -40}[cell.kind] ?? 0;
}

const numberOf = action => Number(action.split(':')[1]);

function pick(state, legal, kind, random) {
  const p = current(state);
  const has = a => legal.some(o => o.action === a);
  if (kind === 'random') return legal[Math.floor(random() * legal.length)].action;
  const greedy = kind === 'greedy';
  const reserve = greedy ? 0 : 250;
  switch (state.phase) {
    case 'role': {
      const order = greedy ? ['fox', 'sledder', 'lamplighter', 'fisher', 'merchant', 'keeper'] : ['lamplighter', 'merchant', 'fisher', 'keeper', 'fox', 'sledder'];
      return legal.find(o => !order.includes(o.action.slice(5)))?.action ??
        order.map(id => 'role:' + id).find(has);
    }
    case 'card': {
      const scores = {wind: 150, party: 30 * (state.players.length - 1), gift: 70, gift2: 70, hole: -90, treat: -60, upkeep: -40};
      const score = o => {
        const id = o.action.slice(5);
        return CARDS.find(c => c.id === id).cash ?? scores[id] ?? 0;
      };
      return legal.sort((a, b) => score(b) - score(a))[0].action;
    }
    case 'monster':
      return 'use:pick';
    case 'ice':
      if (has('use:warmer')) return 'use:warmer';
      return has('pay') && (p.role === 'ferryman' || p.cash > 400) ? 'pay' : 'wait';
    case 'roll': {
      if (has('path')) return 'path';
      if (p.lane) {
        // 小路上：雪橇能正好滑到亭子就用，否则老老实实掷骰
        const exact = legal.find(o => o.action.startsWith('sled:') && o.text.includes('正好到'));
        return exact ? exact.action : 'roll';
      }
      if (p.role === 'ferryman') {
        const value = pos => {
          let score = isFork(state, pos) && p.lapReady ? 100 : 0;
          for (let n = 1; n <= 6; n++) score += (landingScore(state, p, (pos+n)%SIZE, reserve) + (pos+n >= SIZE ? 150 : 0)) / 6;
          return score;
        };
        const best = state.players.filter(o => has('skill:' + o.id)).sort((a, b) => value(b.pos) - value(a.pos))[0];
        if (best && value(best.pos) > value(p.pos) + 5) return 'skill:' + best.id;
      }
      // 雪橇：只有能落到明显好的格子（买得起的空地、观星台）才用，不然留着。
      const sleds = legal.filter(o => o.action.startsWith('sled:'))
        .map(o => ({action: o.action, score: landingScore(state, p, (p.pos + numberOf(o.action)) % SIZE, reserve)}))
        .sort((a, b) => b.score - a.score);
      if (sleds[0] && sleds[0].score >= (greedy ? 30 : 40)) return sleds[0].action;
      return has('skill') ? 'skill' : 'roll';
    }
    case 'move': {
      const moves = legal.filter(o => o.action !== 'skill');
      if (p.lane) {
        const lane = moves.map(o => ({action: o.action, score: o.text.includes('正好到') ? 100 : o.text.includes('滑回路口') ? -20 : -Number(o.text.match(/还差 (\d+)/)?.[1] ?? 3) - (o.action === 'go' ? 0 : 1)}));
        lane.sort((a, b) => b.score - a.score);
        return has('skill') && lane[0].score < 0 ? 'skill' : lane[0].action;
      }
      const roll = state.pending.roll;
      const choices = moves.map(o => {
        const steps = roll + (o.action === 'skate+1' ? 1 : o.action === 'skate-1' ? -1 : 0);
        const cost = o.action === 'go' ? 0 : 12; // 冰鞋本身也有价值：只有明显更好才用
        return {action: o.action, score: landingScore(state, p, (p.pos + steps) % SIZE, reserve) - cost};
      });
      choices.sort((a, b) => b.score - a.score);
      return has('skill') && choices[0].score < 0 ? 'skill' : choices[0].action;
    }
    case 'buy':
      return has('buy') && p.cash - state.board[state.pending.pos].price >= reserve ? 'buy' : 'pass';
    case 'rent':
      return state.pending.amount >= (greedy ? 30 : 60) ? 'use:pass' : 'pay';
    case 'shop': {
      const wish = ['deed', 'pick', 'pass', 'lantern', 'sled', 'warmer', 'skate'];
      const buys = legal.filter(o => o.action.startsWith('shop:'))
        .map(o => o.action.slice(5))
        .filter(id => greedy || p.cash - ITEMS[id].price >= 500)
        .sort((a, b) => wish.indexOf(a) - wish.indexOf(b));
      return buys.length ? `shop:${buys[0]}` : 'leave';
    }
    case 'manage': {
      const of = prefix => legal.filter(o => o.action.startsWith(prefix));
      const targets = of('skill:');
      if (targets.length && p.role !== 'lamplighter') {
        const score = option => {
          const pos = numberOf(option.action);
          if (p.role === 'catkeeper') return rentOf(state, pos);
          return state.players.reduce((sum, o) => {
            const steps = (pos - o.pos + SIZE) % SIZE;
            return sum + (o !== p && !o.out && !o.lane && steps > 0 && steps <= 6 ? 7 - steps : 0);
          }, 0);
        };
        return targets.sort((a, b) => score(b) - score(a))[0].action;
      }
      const lantern = of('lantern:')[0] || targets[0];
      if (lantern) return lantern.action;
      if (has('skill') && !legal.find(o => o.action === 'skill').text.includes('包满了')) return 'skill';
      // 对决：手头宽裕、对方有钱就打（雪狐更爱打）
      const duel = of('duel:').map(o => state.players.find(x => x.id === o.action.slice(5)))
        .filter(o => o && o.cash >= 60 && p.cash >= (greedy ? 100 : 400)).sort((a, b) => b.cash - a.cash)[0];
      if (duel) return `duel:${duel.id}`;
      // 契书：能凑齐整片街区就买，贪贪见了买得起的也买
      const deed = of('deed:').find(o => o.text.includes('整片归你') || greedy);
      if (deed && p.cash - deedCost(numberOf(deed.action), state.board) >= (greedy ? 100 : 200)) return deed.action;
      // 冰镐：冻住对手租最高的那块
      const picks = of('pick:').map(o => ({action: o.action, rent: rentOf(state, numberOf(o.action))}))
        .filter(x => x.rent >= 40 && !isFrozen(state, numberOf(x.action))).sort((a, b) => b.rent - a.rent);
      if (picks[0]) return picks[0].action;
      const buffer = greedy ? 0 : 300;
      const light = of('light:').find(o => p.cash - lightCost(numberOf(o.action), null, state.board) >= buffer);
      return light ? light.action : 'end';
    }
    default:
      return legal[legal.length - 1].action;
  }
}

/** 给机器人选一个动作。random 是 () => [0,1) 的函数（房间用种子派生的，测试可固定）。 */
export function botAction(state, kind = 'steady', random = Math.random) {
  const legal = legalActions(state);
  if (!legal.length) return null;
  return pick(state, legal, BOT_KINDS.includes(kind) ? kind : 'steady', random);
}
