import { catalog } from "./catalog.js";

const day = 86400000;
const kst = 9 * 3600000;
const dateKey = (ms) => new Date(ms + kst).toISOString().slice(0, 10);
export const activityRates = { 출석: 10, "음성 활동": 20 };

export function profile(db, id, now, total) {
  const today = Math.floor((now + kst) / day);
  const start = (today - 29) * day - kst;
  // Group both legs of an internal transfer together. Deposits do not change total assets.
  const changes = db.prepare(`
    SELECT CAST((at + ?) / ? AS INTEGER) AS day, SUM(delta) AS delta
    FROM ledger WHERE account=? AND at>=? GROUP BY 1
  `).all(kst, day, id, start);
  const delta = new Map(changes.map((x) => [x.day, x.delta]));
  const trend = [];
  let value = total;
  for (let d = today; d >= today - 29; d--) {
    trend.push({ date: dateKey(d * day - kst), value });
    value -= delta.get(d) || 0;
  }
  const rewards = db.prepare(`
    SELECT kind, SUM(units) AS units FROM civic_rewards WHERE member=? GROUP BY kind
  `).all(id);
  const games = db.prepare(`
    SELECT json_extract(body,'$.kind') AS kind, json_type(body,'$.teams') AS teams, json_extract(body,'$.units[0].winners') AS winners
    FROM contracts WHERE state='done'
      AND EXISTS (SELECT 1 FROM json_each(body,'$.people') WHERE json_extract(value,'$.id')=?)
      AND EXISTS (SELECT 1 FROM json_each(body,'$.units') WHERE json_extract(value,'$.state')='paid')
  `).all(id);
  const record = { wins: 0, ties: 0, losses: 0 };
  for (const game of games) {
    if (game.kind !== "bet") continue;
    const winners = JSON.parse(game.winners);
    if (!winners.includes(id)) record.losses++;
    else if (!game.teams && winners.length > 1) record.ties++;
    else record.wins++;
  }
  const terms = db.prepare(`
    SELECT body FROM civic_positions WHERE json_extract(body,'$.id')=? ORDER BY rowid DESC
  `).all(id).map((row) => JSON.parse(row.body));
  const current = terms.find((x) => !x.end && x.until > now);
  const recent = db.prepare(`
    WITH latest AS (
      SELECT tx, MAX(seq) AS lastSeq FROM (
        SELECT tx, seq FROM ledger WHERE account=? ORDER BY seq DESC LIMIT 12
      ) GROUP BY tx ORDER BY lastSeq DESC LIMIT 6
    )
    SELECT MAX(at) AS at, reason, SUM(delta) AS delta, MAX(ABS(delta)) AS amount
    FROM latest JOIN ledger USING(tx) WHERE account=? GROUP BY tx ORDER BY lastSeq DESC
  `).all(id, id);
  return {
    trend: trend.reverse(), change: total - value, record, recent,
    attendance: rewards.find((r) => r.kind === "출석")?.units || 0,
    hours: rewards.find((r) => r.kind === "음성 활동")?.units || 0,
    completed: games.length, terms: terms.length,
    office: current && { name: catalog.find((p) => p.key === current.key)?.name, until: current.until },
  };
}

export function seasons(db, now) {
  const today = Math.floor((now + kst) / day);
  const current = dateKey(now).slice(0, 7);
  const nextMonth = new Date(current + "-01T00:00:00Z");
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  // Reward day is already the Korean calendar day, including late voice credits.
  const scores = db.prepare(`
    SELECT strftime('%Y-%m', day * 86400, 'unixepoch') AS month, member AS id,
      SUM(units * CASE kind WHEN '출석' THEN ? WHEN '음성 활동' THEN ? ELSE 0 END) AS score
    FROM civic_rewards WHERE day<=? GROUP BY month, member
    HAVING score>0 ORDER BY month DESC, score DESC, member
  `).all(activityRates.출석, activityRates["음성 활동"], today);
  const months = { [current]: [] };
  for (const { month, id, score } of scores) {
    const rows = months[month] ??= [];
    const prev = rows.at(-1);
    rows.push({ id, score, rank: prev?.score === score ? prev.rank : rows.length + 1 });
  }
  return { current, until: nextMonth.getTime() - kst, months };
}

export function operations(db) {
  const totals = db.prepare(`
    SELECT
      COALESCE(-SUM(delta) FILTER (WHERE bucket='issue'),0) AS issued,
      COALESCE(SUM(delta) FILTER (WHERE bucket='burn' AND delta>0),0) AS burned,
      COALESCE(-SUM(delta) FILTER (WHERE bucket='burn' AND delta<0),0) AS refunded
    FROM ledger WHERE account='mint'
  `).get();
  const queues = db.prepare(`
    SELECT (SELECT COUNT(*) FROM civic_jobs WHERE live=1) AS pending,
      (SELECT COUNT(*) FROM civic_jobs WHERE json_extract(body,'$.failed')=1) AS failedJobs,
      (SELECT COUNT(*) FROM civic_log WHERE json_extract(body,'$.failed') IS NOT NULL) AS failedActions,
      (SELECT COUNT(*) FROM civic_effects WHERE live=1 AND json_extract(body,'$.end') IS NOT NULL
        AND json_extract(body,'$.remote')=1) AS restoring
  `).get();
  return { ...totals, ...queues };
}
