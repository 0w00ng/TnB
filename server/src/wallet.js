import { clubMonths, matches, todaySummary } from "./matches.js";
import { activityRates, operations, profile, seasons } from "./activity.js";

// Each subquery seeks the last entry via account_history without scanning past transactions.
export function memberBalances(db) {
  const latest = (bucket) => `COALESCE((SELECT balance FROM ledger
    WHERE account = m.id AND bucket = '${bucket}' ORDER BY seq DESC LIMIT 1), 0)`;
  return db.prepare(`
    SELECT m.id, m.name, ${latest("free")} AS free,
      ${latest("held")} AS held, ${latest("auction")} AS auction
    FROM members m ORDER BY m.rowid
  `).all();
}

function walletBalances(balances, id) {
  const own = balances.find((m) => m.id === id);
  const ranking = balances.map(({ id, name, free, held, auction }) => ({ id, name, total: free + held + auction }))
    .sort((a, b) => b.total - a.total);
  return { free: own.free, held: own.held + own.auction, ranking };
}

const pageSize = 25;
const publicBet = "json_extract(body,'$.target') IS NULL AND json_extract(body,'$.roster') IS NULL";
const publicOpen = "state='open' AND " + publicBet;
const participant = "EXISTS (SELECT 1 FROM json_each(body,'$.people') WHERE json_extract(value,'$.id')=?)";
const invited = "EXISTS (SELECT 1 FROM json_each(COALESCE(json_extract(body,'$.roster'), json_array(json_extract(body,'$.target')))) WHERE value=?)";
const paid = "EXISTS (SELECT 1 FROM json_each(body,'$.units') WHERE json_extract(value,'$.state')='paid')";

function stats(db) {
  const members = db.prepare(`
    SELECT COUNT(*) AS participants, COUNT(*) FILTER (WHERE uses >= 2) AS repeat FROM (
      SELECT COUNT(*) AS uses FROM contracts, json_each(body,'$.people') AS person
      WHERE json_array_length(body,'$.units') > 0 GROUP BY json_extract(person.value,'$.id')
    )`).get();
  const { completed } = db.prepare(`SELECT COUNT(*) AS completed FROM contracts WHERE state='done' AND ${paid}`).get();
  const reasons = db.prepare(`SELECT json_extract(body,'$.reason') AS reason, COUNT(*) AS n
    FROM contracts WHERE state='cancelled' GROUP BY reason`).all();
  return { ...members, completed, reasons: Object.fromEntries(reasons.map((r) => [r.reason, r.n])) };
}

function attachPayments(db, contracts, id) {
  const eligible = new Map();
  for (const c of contracts) {
    if (c.state === "done" && !c.former && !c.people.some((p) => p.id === id)) {
      c.payments = [];
      eligible.set(c.id, c.payments);
    }
  }
  if (!eligible.size) return;
  const payments = db.prepare(`SELECT contract,tx,account,delta FROM ledger
    WHERE contract IN (SELECT value FROM json_each(?)) AND delta>0 AND reason='정산' ORDER BY seq`)
    .all(JSON.stringify([...eligible.keys()]));
  for (const { contract, ...payment } of payments) eligible.get(contract).push(payment);
}

// A missing scope preserves the original response for existing clients.
export function readWallet(db, id, admin, visible, { scope, before, contract } = {}, now = Date.now()) {
  const cursor = Number(before) || Number.MAX_SAFE_INTEGER;
  const balances = memberBalances(db);
  const wallet = { id, admin, ...walletBalances(balances, id), history: [], contracts: [] };
  if (scope === "summary" || scope === "notifications") return wallet;
  if (scope === "home") wallet.today = todaySummary(db, id, now, activityRates);
  if (scope === "ranking") wallet.matches = matches(db, id);
  if (scope === "profile") {
    wallet.profile = profile(db, id, now, wallet.free + wallet.held);
    return wallet;
  }
  if (scope === "season") {
    wallet.season = seasons(db, now);
    wallet.season.recap = matches(db, id).monthly;
    wallet.season.club = clubMonths(db);
    for (const month of Object.keys({ ...wallet.season.recap, ...wallet.season.club })) wallet.season.months[month] ??= [];
    return wallet;
  }
  if (admin && scope === "admin") {
    const sum = (key) => balances.reduce((n, b) => n + b[key], 0);
    wallet.operations = { ...operations(db), free: sum("free"), held: sum("held"), auction: sum("auction") };
  }
  if (admin && (!scope || scope === "admin")) wallet.stats = stats(db);
  if (!scope || scope === "history") {
    const rows = db.prepare("SELECT * FROM ledger WHERE account=? AND seq<? ORDER BY seq DESC LIMIT ?")
      .all(id, cursor, scope ? pageSize + 1 : -1);
    if (scope && rows.length > pageSize) {
      rows.pop();
      wallet.next = rows.at(-1).seq;
    }
    wallet.history = rows;
    if (scope) return wallet;
  }

  function list(where, params, limit = -1) {
    return db.prepare(`SELECT rowid AS seq, body FROM contracts WHERE ${where} ORDER BY rowid DESC LIMIT ?`)
      .all(...params, limit);
  }
  function page(where, ...params) {
    const rows = list(`rowid < ? AND (${where})`, [cursor, ...params], pageSize + 1);
    if (rows.length > pageSize) {
      rows.pop();
      wallet.next = rows.at(-1).seq;
    }
    return rows;
  }
  let rows;
  switch (scope) {
    case "detail":
      rows = list("id=?", [contract]);
      break;
    case "home":
      rows = page(publicOpen);
      if (!before) rows.push(...list(`(state='open' AND ${invited}) OR (state='running' AND ${participant})`, [id, id]));
      break;
    case "open":
      rows = page(publicOpen);
      break;
    case "mine":
      rows = page(`${participant} OR ${invited} OR EXISTS (SELECT 1 FROM json_each(body,'$.former') WHERE value=?)`, id, id, id);
      break;
    case "ranking":
      rows = list(`state='done' AND json_extract(body,'$.kind')='bet' AND ${participant}`, [id]);
      break;
    case "admin":
      if (!admin) return wallet;
      rows = page(`state='done' AND ${paid} AND NOT ${participant}`, id);
      if (!before) rows.push(...list(`state='running' AND NOT ${participant}
        AND EXISTS (SELECT 1 FROM json_each(body,'$.units') WHERE json_extract(value,'$.state')='review')`, [id]));
      break;
    case "bot":
      rows = list(`state='open' AND ((${publicBet}) OR ${invited})
        AND NOT ${participant}`, [id, id], 5);
      break;
    default:
      rows = list("1", []);
  }
  wallet.contracts = rows.map((r) => visible(JSON.parse(r.body), id)).filter(Boolean);
  if (admin) attachPayments(db, wallet.contracts, id);
  return wallet;
}
