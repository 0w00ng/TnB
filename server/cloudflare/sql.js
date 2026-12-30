// Map the synchronous statements used by both ledgers to one Durable Object.
export default class Database {
  constructor(storage) {
    this.storage = storage;
    this.sql = storage.sql;
  }
  pragma(name) {
    // WAL and file deletion settings belong to the managed SQLite runtime.
    if (name === "quick_check") return this.sql.exec("PRAGMA quick_check").one().quick_check;
    if (!["journal_mode = WAL", "foreign_keys = ON", "secure_delete = ON"].includes(name))
      throw new Error("Unsupported SQLite setting");
  }
  exec(query) {
    this.sql.exec(query);
  }
  prepare(query) {
    const execute = (...params) => this.sql.exec(query, ...params);
    return {
      get: (...params) => execute(...params).next().value,
      all: (...params) => execute(...params).toArray(),
      run: (...params) => ({ changes: execute(...params).rowsWritten }),
    };
  }
  transaction(fn) {
    const run = (...args) => this.storage.transactionSync(() => fn(...args));
    run.immediate = run;
    return run;
  }
}
