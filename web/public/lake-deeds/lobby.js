// 只有好友桌会留空座。观战时按选择的顺序轮流补位。
export function seating(kind, seats, bots) {
  if (kind === 'solo') {
    if (!bots.length) throw new Error('至少选一位机器人');
    return {seats: bots.length + 1, bots};
  }
  if (kind === 'watch') {
    const pool = bots.length ? bots : ['steady', 'greedy', 'random'];
    return {seats, bots: Array.from({length: seats}, (_, i) => pool[i % pool.length])};
  }
  if (bots.length > seats - 2) throw new Error('请为自己和好友各留一个座位');
  return {seats, bots};
}
