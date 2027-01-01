// Only live rows participate in timers. History stays addressable for refunds and revotes.
const collections = {
  log: () => false,
  effects: (x) => !x.end || (x.remote && !x.restored),
  jobs: (x) => !x.sent && !x.failed,
  polls: (x) => !x.result,
  events: (x) => !x.end,
  positions: (x) => !x.end,
  bids: () => true,
};
const keys = Object.keys(collections);
const rowKey = (key, x) => key === "positions" ? x.term : key === "bids" ? x.key : x.id;
const decode = (row) => JSON.parse(row.body);

export function civicStore(db, clock) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS civic_backup_v1(id INTEGER PRIMARY KEY, body TEXT NOT NULL);
    ${keys.map((key) => `
      CREATE TABLE IF NOT EXISTS civic_${key}(id TEXT PRIMARY KEY NOT NULL, live INTEGER NOT NULL, body TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS live_${key} ON civic_${key}(live);
    `).join("")}
    CREATE INDEX IF NOT EXISTS civic_log_request ON civic_log(json_extract(body, '$.requestId'));
  `);
  const root = () => db.prepare("SELECT body FROM civic_state WHERE id=1").get().body;
  const writeRoot = (body) => db.prepare("UPDATE civic_state SET body=? WHERE id=1").run(body);
  const saveRow = (key, x, body, insertOnly = false) => {
    const conflict = insertOnly ? "" : "ON CONFLICT(id) DO UPDATE SET live=excluded.live,body=excluded.body";
    db.prepare(`INSERT INTO civic_${key}(id,live,body) VALUES(?,?,?) ${conflict}`)
      .run(rowKey(key, x), collections[key](x) ? 1 : 0, body);
  };

  // The caller runs migration and ledger audit in one transaction. Keep the original JSON intact.
  const source = root();
  const state = JSON.parse(source);
  if (state.version !== 2) {
    if (state.version != null) throw new Error("Unsupported civic state version");
    db.prepare("INSERT INTO civic_backup_v1 VALUES(1,?)").run(source);
    for (const key of keys) {
      if (!Array.isArray(state[key])) throw new Error("Missing civic collection: " + key);
      for (const x of state[key]) saveRow(key, x, JSON.stringify(x), true);
      const count = db.prepare(`SELECT COUNT(*) AS n FROM civic_${key}`).get().n;
      if (count !== state[key].length) throw new Error("Civic migration count mismatch: " + key);
      delete state[key];
    }
    writeRoot(JSON.stringify({ ...state, version: 2 }));
  }

  const liveRows = keys.filter((key) => key !== "log").map((key) => ({
    key, query: db.prepare(`SELECT id, body FROM civic_${key} WHERE live=1 ORDER BY rowid`),
  }));
  function load(body = root(), previous = null) {
    const s = JSON.parse(body);
    s.log = [];
    for (const { key, query } of liveRows) {
      s[key] = query.all().map((row) => {
        previous?.set(key + ":" + row.id, row.body);
        return decode(row);
      });
    }
    return s;
  }
  const get = (key, id) => {
    if (typeof id !== "string" || !Object.hasOwn(collections, key)) return;
    const row = db.prepare(`SELECT body FROM civic_${key} WHERE id=?`).get(id);
    return row && decode(row);
  };
  function lookup(s, key, id) {
    if (typeof id !== "string") return;
    const cached = s[key].find((x) => rowKey(key, x) === id);
    if (cached) return cached;
    const row = get(key, id);
    if (row) s[key].push(row);
    return row;
  }
  const update = db.transaction((fn) => {
    const before = root();
    const previous = new Map();
    const s = load(before, previous);
    const result = fn(s, clock());
    for (const key of keys) {
      for (const x of s[key]) {
        const body = JSON.stringify(x);
        if (previous.get(key + ":" + rowKey(key, x)) !== body) saveRow(key, x, body);
      }
      delete s[key];
    }
    const after = JSON.stringify(s);
    if (before !== after) writeRoot(after);
    return result;
  }).immediate;
  const history = (key) => {
    if (!Object.hasOwn(collections, key)) throw new Error("Unknown civic collection");
    return db.prepare(`SELECT body FROM civic_${key} ORDER BY rowid`).all().map(decode);
  };
  const log = (all) => db.prepare("SELECT body FROM civic_log ORDER BY rowid DESC LIMIT ?")
    .all(all ? -1 : 100).map(decode);
  const failed = (requestId) => {
    const row = db.prepare("SELECT body FROM civic_log WHERE json_extract(body, '$.requestId')=?").get(requestId);
    return row && decode(row).failed;
  };
  return { load, update, lookup, get, history, log, failed };
}
