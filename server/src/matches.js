// Private results stay with the participants. Only unanimous publication counts for club awards.
const kst = 9 * 3600000;
const date = (ms) => new Date(ms + kst).toISOString().slice(0, 10);
const paid = "state='done' AND json_extract(body,'$.kind')='bet' AND json_extract(body,'$.units[0].state')='paid'";
const published = "json_array_length(body,'$.clubResults')=json_array_length(body,'$.people')";

export function todaySummary(db, id, now, rates) {
  const day = Math.floor((now + kst) / 86400000);
  const scores = new Map(db.prepare(`
    SELECT member, SUM(units * CASE kind WHEN '출석' THEN ? WHEN '음성 활동' THEN ? ELSE 0 END) AS score,
      MAX(kind='출석') AS attended FROM civic_rewards WHERE day=? GROUP BY member
  `).all(rates.출석, rates["음성 활동"], day).map((row) => [row.member, { ...row, wins: 0 }]));
  const since = day * 86400000 - kst;
  for (const row of db.prepare(`SELECT json_extract(body,'$.units[0].winners') AS winners FROM contracts
    WHERE ${paid} AND ${published} AND json_extract(body,'$.finished') BETWEEN ? AND ?`).all(since, now)) {
    for (const who of JSON.parse(row.winners)) {
      if (!scores.has(who)) scores.set(who, { member: who, score: 0, wins: 0 });
      scores.get(who).wins++;
    }
  }
  const sorted = [...scores.values()].sort((a, b) => b.score - a.score || b.wins - a.wins);
  return {
    attended: !!scores.get(id)?.attended,
    leaders: sorted.filter((x) => x.score === sorted[0].score && x.wins === sorted[0].wins).map((x) => x.member),
    score: sorted[0]?.score || 0, wins: sorted[0]?.wins || 0,
  };
}

export function clubMonths(db) {
  const games = db.prepare(`
    SELECT json_extract(c.body,'$.finished') AS ended, l.account AS member,
      EXISTS (SELECT 1 FROM json_each(c.body,'$.units[0].winners') WHERE value=l.account) AS won,
      SUM(l.delta) AS net
    FROM contracts c JOIN ledger l ON l.contract=c.id
    WHERE ${paid} AND ${published}
      AND EXISTS (SELECT 1 FROM json_each(c.body,'$.people') WHERE json_extract(value,'$.id')=l.account)
    GROUP BY c.id,l.account ORDER BY ended,c.rowid
  `).all();
  const months = {};
  for (const game of games) {
    const month = months[date(game.ended).slice(0, 7)] ??= {};
    const m = month[game.member] ??= { wins: 0, net: 0, games: 0, run: 0, best: 0 };
    m.games++;
    m.wins += game.won;
    m.net += game.net;
    m.run = game.won ? m.run + 1 : 0;
    m.best = Math.max(m.best, m.run);
  }
  return months;
}

function streak(record, result) {
  record.run = result === 0 ? 0 : result + (Math.sign(record.run) === result ? record.run : 0);
  record.best = Math.max(record.best, record.run);
  record.worst = Math.max(record.worst, -record.run);
}
const blank = () => ({ run: 0, best: 0, worst: 0, wins: 0, ties: 0, losses: 0, net: 0 });
export function matches(db, id) {
  const games = db.prepare(`
    SELECT body FROM contracts WHERE ${paid}
    AND EXISTS (SELECT 1 FROM json_each(body,'$.people') WHERE json_extract(value,'$.id')=?)
    ORDER BY json_extract(body,'$.finished'),rowid
  `).all(id);
  const net = new Map(db.prepare(`
    SELECT contract,SUM(delta) AS amount FROM ledger WHERE account=? AND contract IS NOT NULL GROUP BY contract
  `).all(id).map((row) => [row.contract, row.amount]));
  const overall = blank(), opponents = new Map(), monthly = {};
  for (const row of games) {
    const game = JSON.parse(row.body);
    const { winners, ranks } = game.units[0];
    const month = date(game.finished).slice(0, 7);
    const period = monthly[month] ??= { ...blank(), partners: {} };
    const amount = net.get(game.id) ?? 0;
    const team = game.teams?.find((t) => t.includes(id)) ?? [];
    const result = !winners.includes(id) ? -1 : game.teams || winners.length === 1 ? 1 : 0;
    for (const record of [overall, period]) {
      record[result > 0 ? "wins" : result < 0 ? "losses" : "ties"]++;
      record.net += amount;
      streak(record, result);
    }
    for (const { id: peer } of game.people) {
      if (peer === id) continue;
      period.partners[peer] = (period.partners[peer] || 0) + 1;
      if (team.includes(peer)) continue;
      if (!opponents.has(peer)) opponents.set(peer, { ...blank(), id: peer, recent: [], count: 0 });
      const other = opponents.get(peer);
      const outcome = Math.sign(ranks[peer] - ranks[id]);
      other[outcome > 0 ? "wins" : outcome < 0 ? "losses" : "ties"]++;
      other.count++;
      other.net += amount;
      streak(other, outcome);
      other.recent.unshift({ id: game.id, game: game.game, at: game.finished, outcome, amount });
      other.recent.length = Math.min(5, other.recent.length);
    }
  }
  return { overall, monthly, opponents: [...opponents.values()].sort((a, b) => b.count - a.count || b.losses - a.losses) };
}
