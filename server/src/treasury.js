import { notifications } from "./notifications.js";
import { readWallet, memberBalances } from "./wallet.js";
import Database from "better-sqlite3";
import { civic } from "./civic.js";
import { randomUUID, createHash } from "node:crypto";

const hour = 3600000;
export class TreasuryError extends Error {}
export function check(ok, message = "현재 상태에서 허용되지 않는 요청입니다.") {
  if (!ok) throw new TreasuryError(message);
}
function line(value, max = 500) {
  check(typeof value === "string" && value.trim() && value.length <= max, "입력 내용을 확인하세요.");
  return value.trim();
}
function integer(n, min, max) {
  check(Number.isSafeInteger(n) && n >= min && n <= max, "인원과 금액 범위를 확인하세요.");
  return n;
}
function standings(c, input) {
  const ranks = {};
  for (const p of c.people) ranks[p.id] = integer(input?.[p.id], 1, c.count);
  if (c.teams) {
    const [a, b] = c.teams.map((team) => {
      check(team.every((id) => ranks[id] === ranks[team[0]]), "같은 팀은 같은 순위여야 합니다.");
      return ranks[team[0]];
    });
    check(a !== b, "승리한 팀을 선택하세요. 무승부는 전원 합의로 반환하세요.");
  }
  const sorted = Object.values(ranks).sort((a, b) => a - b);
  check(
    sorted.every((rank, i) => rank === i + 1 || rank === sorted[i - 1]),
    "공동 순위 다음은 동점 인원만큼 건너뛰세요.",
  );
  return ranks;
}
const decode = (row) => JSON.parse(row.body);
const active = (u) => !["paid", "refunded"].includes(u.state);
const split = (amount, n, i) => Math.floor(amount / n) + Number(i < amount % n);
const participant = (c, id) => c.people.find((p) => p.id === id);
const payers = (c) => c.people.filter((p) => p.role === "payer");

export function treasury(path, admins = [], clock = Date.now, initial = 1000) {
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("secure_delete = ON");
  db.exec(`
    CREATE TABLE IF NOT EXISTS members(id TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS contracts(id TEXT PRIMARY KEY, state TEXT, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY, digest TEXT, contract TEXT);
    CREATE TABLE IF NOT EXISTS ledger(
      seq INTEGER PRIMARY KEY, tx TEXT, account TEXT, bucket TEXT, delta INTEGER NOT NULL,
      balance INTEGER NOT NULL CHECK(balance >= 0 OR account='mint'),
      contract TEXT, reason TEXT, actor TEXT, at INTEGER, UNIQUE(tx,account,bucket)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS account_history ON ledger(account,bucket,seq);
    CREATE INDEX IF NOT EXISTS ledger_page ON ledger(account,seq);
    CREATE INDEX IF NOT EXISTS contract_state ON contracts(state);
    CREATE INDEX IF NOT EXISTS payouts ON ledger(contract) WHERE delta>0 AND reason='정산';
    CREATE UNIQUE INDEX IF NOT EXISTS once_per_member ON ledger(account) WHERE reason='가입 지급' AND account!='mint';
    CREATE TRIGGER IF NOT EXISTS immutable BEFORE UPDATE ON ledger BEGIN SELECT RAISE(ABORT,'immutable'); END;
    CREATE TRIGGER IF NOT EXISTS permanent BEFORE DELETE ON ledger BEGIN SELECT RAISE(ABORT,'immutable'); END;
    CREATE TABLE IF NOT EXISTS evidence(contract TEXT, unit INTEGER, author TEXT, data TEXT, expires INTEGER);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, member TEXT, expires INTEGER);
  `);
  const balance = (id, bucket = "free") =>
    db
      .prepare("SELECT balance FROM ledger WHERE account=? AND bucket=? ORDER BY seq DESC LIMIT 1")
      .get(id, bucket)?.balance ?? 0;
  function move(from, source, to, target, amount, contract, reason, actor) {
    if (!amount) return;
    integer(amount, 1, Number.MAX_SAFE_INTEGER);
    const tx = randomUUID();
    const at = clock();
    const insert = db.prepare(
      "INSERT INTO ledger(tx,account,bucket,delta,balance,contract,reason,actor,at) VALUES(?,?,?,?,?,?,?,?,?)",
    );
    const left = balance(from, source) - amount;
    check(from === "mint" || left >= 0, "사용 가능한 잔액이 부족합니다.");
    insert.run(tx, from, source, -amount, left, contract, reason, actor, at);
    insert.run(tx, to, target, amount, balance(to, target) + amount, contract, reason, actor, at);
  }
  const inbox = notifications(db, clock);
  let portal;
  const register = db.transaction(({ id, name }) => {
    check(/^\d{16,20}$/.test(id));
    const added = db.prepare("INSERT OR IGNORE INTO members VALUES(?,?)").run(id, line(name, 100)).changes;
    if (added) move("mint", "issue", id, "free", initial, null, "가입 지급", "system");
    else db.prepare("UPDATE members SET name=? WHERE id=?").run(name, id);
    portal.seen(id);
  }).immediate;
  function find(id) {
    const row = db.prepare("SELECT body FROM contracts WHERE id=?").get(id);
    check(row, "계약을 찾을 수 없습니다.");
    return decode(row);
  }
  function save(c, previous) {
    if (c.units.length) {
      c.state = c.units.some(active) ? "running" : "done";
      if (c.state === "done" && !c.finished) {
        c.finished = clock();
        db.prepare("UPDATE evidence SET expires=? WHERE contract=?").run(clock() + 168 * hour, c.id);
      }
    }
    c.version++;
    if (c.state === "done") c.finishedVersion ??= c.version;
    for (const u of c.units) {
      if (u.state === "review") u.dispute.since ??= c.version;
      if (u.state === "confirm") u.since ??= c.version;
    }
    db.prepare(
      "INSERT INTO contracts VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state, body=excluded.body",
    ).run(c.id, c.state, JSON.stringify(c));
    inbox.contract(c, previous);
  }
  function create(id, b) {
    check(["bet", "hire", "direct", "promise", "physical"].includes(b.kind));
    check(
      Number.isSafeInteger(b.close) &&
        Number.isSafeInteger(b.due) &&
        clock() < b.close &&
        b.close < b.due &&
        b.due < clock() + 366 * 24 * hour,
      "마감과 이행 기한을 확인하세요.",
    );
    const personal = ["direct", "promise"].includes(b.kind);
    const workers = b.kind === "hire" ? integer(b.workers, 1, 20) : Number(personal);
    const count = personal ? 1 : integer(b.count, workers ? 1 : 2, 20);
    const amount = b.kind === "physical" ? 0 : integer(b.amount, 1, 100000);
    check(count + workers <= 8, "본인을 포함해 최대 8명까지 참여할 수 있습니다.");
    const roster = b.roster;
    if (roster !== undefined) {
      check(b.kind === "bet" && Array.isArray(roster) && roster.length === count &&
        new Set(roster).size === count && roster.includes(id), "참가 명단을 확인하세요.");
      const exists = db.prepare("SELECT 1 FROM members WHERE id=?");
      for (const who of roster) check(typeof who === "string" && exists.get(who), "지갑을 개설한 멤버를 선택하세요.");
    }
    if (b.teams !== undefined) {
      check(roster && Array.isArray(b.teams) && b.teams.length === 2 &&
        b.teams.every((team) => Array.isArray(team) && team.length === count / 2) &&
        b.teams.flat().every((who, i) => who === roster[i]), "팀 구성을 확인하세요.");
    }
    const target = personal ? line(b.target, 20) : null;
    if (personal)
      check(
        target !== id && db.prepare("SELECT id FROM members WHERE id=?").get(target),
        "상대 멤버를 선택하세요.",
      );
    return {
      id: randomUUID(),
      owner: id,
      kind: b.kind,
      title: line(b.title, 80),
      rule: line(b.rule),
      game: b.kind === "bet" ? line(b.game, 60) : null,
      rounds: b.kind === "bet" ? integer(b.rounds, 1, 100) : null,
      close: b.close,
      due: b.due,
      workers,
      count,
      amount,
      target,
      ...(roster && { roster, teams: b.teams }),
      state: "open",
      version: 0,
      terms: 1,
      people: [],
      units: [],
      cancel: [],
      published: [],
      created: clock(),
    };
  }
  function join(c, id, role) {
    check(c.state === "open" && !participant(c, id) && (!c.target || [c.owner, c.target].includes(id)));
    check(!c.roster || c.roster.includes(id), "초대받은 멤버만 참여할 수 있습니다.");
    const payer = role === "payer";
    check(payer || role === "worker");
    check(
      c.people.filter((p) => p.role === role).length < (payer ? c.count : c.workers),
      "이미 마감된 자리입니다.",
    );
    const amount = payer ? c.amount * Math.max(1, c.workers) : 0;
    move(id, "free", id, "held", amount, c.id, "예치", id);
    c.people.push({ id, role, amount, agreed: clock() });
    if (c.people.length === c.count + c.workers) {
      c.units = (c.workers ? c.people.filter((p) => p.role === "worker").map((p) => p.id) : [null]).map(
        (worker) => ({ worker, state: "pending", votes: [] }),
      );
    }
  }
  function refundOpen(c, reason, actor) {
    for (const p of payers(c)) move(p.id, "held", p.id, "free", p.amount, c.id, reason, actor);
    c.state = "cancelled";
    c.reason = reason;
  }
  function review(u, reason, id) {
    u.state = "review";
    u.dispute = { reason, by: id, at: clock(), admin: null };
  }
  function settle(c, u, refund, actor) {
    check(active(u));
    const sources = payers(c);
    const winners = refund
      ? []
      : c.kind === "promise"
        ? [c.owner]
        : u.worker
          ? [u.worker]
          : sources.filter((p) => u.ranks?.[p.id] === 1).map((p) => p.id);
    check(refund || winners.length, "결과를 먼저 제출하세요.");
    // Match each held debit to a winner credit, in original acceptance order.
    let i = 0,
      remaining = 0;
    for (const p of sources) {
      if (refund) move(p.id, "held", p.id, "free", c.amount, c.id, "반환", actor);
      else
        for (let left = c.amount; left > 0; ) {
          if (!remaining) remaining = split(c.amount * sources.length, winners.length, i);
          const n = Math.min(left, remaining);
          move(p.id, "held", winners[i], "free", n, c.id, "정산", actor);
          left -= n;
          remaining -= n;
          if (!remaining) i++;
        }
    }
    Object.assign(u, { state: refund ? "refunded" : "paid", winners, ended: clock(), actor });
  }
  function attach(c, index, id, data) {
    if (!data) return;
    check(
      typeof data === "string" &&
        data.length <= 1400000 &&
        /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(data),
      "증빙은 1MB 이하 이미지로 첨부하세요.",
    );
    db.prepare("INSERT INTO evidence VALUES(?,?,?,?,NULL)").run(c.id, index, id, data);
  }
  function action(c, id, b) {
    const me = participant(c, id);
    if (b.action === "join") return join(c, id, b.role);
    if (b.action === "decline") {
      check(c.state === "open" && (c.target === id || (c.roster?.includes(id) && !me)));
      return refundOpen(c, "수신 거절", id);
    }
    if (b.action === "withdraw") {
      check(me && c.state === "open");
      if (id === c.owner) return refundOpen(c, "주최 취소", id);
      (c.withdrawn ??= {})[id] = c.version + 1;
      move(id, "held", id, "free", me.amount, c.id, "철회", id);
      if (me.amount) (c.former ??= []).push(id);
      c.people.splice(c.people.indexOf(me), 1);
      return;
    }
    if (b.action === "publish") {
      check(me && c.state === "done" && !c.published.includes(id));
      c.published.push(id);
      if (c.kind === "bet" && b.clubResults === true) (c.clubResults ??= []).push(id);
      return;
    }
    check(c.state === "running");
    if (b.action === "cancel") {
      check(me && !c.cancel.includes(id));
      c.cancelSince ??= c.version;
      c.cancel.push(id);
      if (c.cancel.length === c.people.length) for (const u of c.units.filter(active)) settle(c, u, true, id);
      return;
    }
    const u = c.units[integer(b.index, 0, c.units.length - 1)];
    check(active(u));
    if (b.action === "claim" || b.action === "resolve") {
      check(!me && admins.includes(id) && u.state === "review");
      if (b.action === "claim") {
        check(!u.dispute.admin || clock() - u.dispute.claimed >= 24 * hour);
        Object.assign(u.dispute, { admin: id, claimed: clock() });
      } else {
        check(
          u.dispute.admin === id &&
            clock() - u.dispute.claimed < 24 * hour &&
            ["refund", "pay"].includes(b.decision),
        );
        Object.assign(u.dispute, { decision: b.decision, note: line(b.note), proof: line(b.proof) });
        if (!u.worker && b.decision === "pay") {
          u.dispute.originalRanks = u.ranks;
          u.ranks = standings(c, b.ranks);
        }
        attach(c, b.index, id, b.image);
        settle(c, u, b.decision === "refund", id);
      }
      return;
    }
    check(me);
    if (b.action === "agree") {
      check(u.state === "review" && u.result && !u.dispute.agreed?.includes(id));
      (u.dispute.agreed ??= []).push(id);
      if (u.dispute.agreed.length === c.people.length) settle(c, u, false, id);
      return;
    }
    if (b.action === "dispute") {
      check(u.state !== "review");
      attach(c, b.index, id, b.image);
      return review(u, line(b.note), id);
    }
    const promise = c.kind === "promise";
    if (b.action === "submit") {
      check(u.state === "pending" && (!u.worker || id === (promise ? c.owner : u.worker)));
      if (!u.worker) u.ranks = standings(c, b.ranks);
      Object.assign(u, { result: line(b.note), submitted: clock(), by: id, state: "confirm", votes: [id] });
      attach(c, b.index, id, b.image);
    } else {
      check(
        b.action === "confirm" &&
          u.state === "confirm" &&
          !u.votes.includes(id) &&
          (!u.worker || (promise ? id === u.worker : me.role === "payer")),
      );
      u.votes.push(id);
      if (u.votes.length === c.count + Number(!!u.worker)) settle(c, u, false, id);
    }
  }
  const sweep = db.transaction(() => {
    db.prepare("DELETE FROM sessions WHERE expires<=?").run(clock());
    db.prepare("DELETE FROM evidence WHERE expires<=?").run(clock());
    for (const row of db.prepare("SELECT body FROM contracts WHERE state IN ('open','running')").all()) {
      const c = decode(row);
      if (c.state === "open" && clock() >= c.close) refundOpen(c, "모집 만료", "system");
      for (const u of c.units.filter(active)) {
        if (u.state === "pending" && clock() >= c.due) review(u, "이행 기한 초과", "system");
        if (u.state === "confirm" && clock() >= u.submitted + 24 * hour)
          review(u, "결과 확인 시간 초과", "system");
        if (
          u.state === "review" &&
          clock() >= u.dispute.at + 72 * hour &&
          !admins.some((id) => !participant(c, id))
        )
          settle(c, u, true, "system");
      }
      if (row.body !== JSON.stringify(c)) {
        delete c.cancelSince;
        save(c, decode(row));
      }
    }
  }).immediate;
  const commit = db.transaction((id, b) => {
    const key = line(b.requestId, 100);
    const digest = createHash("sha256")
      .update(JSON.stringify([id, b]))
      .digest("hex");
    const old = db.prepare("SELECT * FROM requests WHERE id=?").get(key);
    if (old) {
      check(old.digest === digest, "이미 사용한 요청 번호입니다.");
      return old.contract;
    }
    check(db.prepare("SELECT id FROM members WHERE id=?").get(id));
    const c = b.action === "create" ? create(id, b) : find(line(b.id, 36));
    const previous = { state: c.state, units: c.units.map((u) => ({ state: u.state })) };
    if (b.action === "create") join(c, id, "payer");
    else if (b.action === "correct") {
      check(admins.includes(id) && !participant(c, id) && c.state === "done");
      const entry = db
        .prepare("SELECT * FROM ledger WHERE tx=? AND contract=? AND delta>0 AND reason='정산'")
        .get(line(b.tx, 36), c.id);
      check(
        entry && !c.corrections?.some((x) => x.tx === b.tx) && participant(c, b.to) && b.to !== entry.account,
      );
      const note = line(b.note);
      move(entry.account, "free", b.to, "free", entry.delta, c.id, "정정", id);
      c.finishedVersion = c.version + 1;
      (c.corrections ??= []).push({ tx: b.tx, to: b.to, note, actor: id, at: clock() });
    } else {
      // Terms are immutable. Parallel joins or votes may share a view, never a prior result.
      const u = c.units[b.index];
      const since = ["join", "decline"].includes(b.action) && c.state === "open" ? c.withdrawn?.[id] ?? 1
        : b.action === "publish" && c.state === "done" ? c.finishedVersion
        : b.action === "cancel" && c.state === "running" ? c.cancelSince
        : b.action === "confirm" && u?.state === "confirm" ? u.since
        : b.action === "agree" && u?.state === "review" ? u.dispute.since
        : undefined;
      const concurrent = Number.isSafeInteger(b.version) && b.version >= since && b.version < c.version;
      check(c.version === b.version || concurrent, "계약이 변경됐습니다. 새로고침 후 다시 확인하세요.");
      action(c, id, b);
    }
    if (b.action !== "cancel") delete c.cancelSince;
    save(c, previous);
    db.prepare("INSERT INTO requests VALUES(?,?,?)").run(key, digest, c.id);
    return c.id;
  }).immediate;
  function execute(id, b) {
    sweep();
    return commit(id, b);
  }
  function visible(c, id) {
    const mine = participant(c, id);
    const admin = admins.includes(id) && !mine;
    const former = c.former?.includes(id);
    delete c.former;
    delete c.withdrawn;
    if (
      !mine &&
      (c.roster ? !c.roster.includes(id) || !["open", "cancelled"].includes(c.state) : c.target ? c.target !== id : c.state !== "open") &&
      !(admin && (c.state === "done" || c.units.some((u) => u.state === "review")))
    ) {
      if (!former) return null;
      return { ...c, people: [], units: [], published: [], cancel: [], corrections: [], former: true };
    }
    c.units = c.units.map((u) => {
      if (mine && u.state === "review" && !admins.some((adminId) => !participant(c, adminId)))
        u.refundAt = u.dispute.at + 72 * hour;
      if (
        mine ||
        (admin && u.state === "review" && u.dispute.admin === id && clock() - u.dispute.claimed < 24 * hour)
      )
        return u;
      return {
        state: u.state,
        worker: u.worker,
        assigned: u.state === "review" && !!u.dispute.admin && clock() - u.dispute.claimed < 24 * hour,
      };
    });
    return c;
  }
  function wallet(id, options) {
    sweep();
    const data = readWallet(db, id, admins.includes(id), visible, options, clock());
    if (options?.scope === "notifications") Object.assign(data, inbox.list(id, options.before));
    if (options?.scope && options.scope !== "bot") data.unread = inbox.unread(id);
    return data;
  }
  function evidence(id, key, index) {
    sweep();
    const c = find(key);
    const u = c.units[index];
    check(
      u &&
        (participant(c, id) ||
          (admins.includes(id) &&
            u.state === "review" &&
            u.dispute.admin === id &&
            clock() - u.dispute.claimed < 24 * hour)),
    );
    return db.prepare("SELECT author,data FROM evidence WHERE contract=? AND unit=?").all(key, index);
  }
  function archive() {
    return db
      .prepare("SELECT body FROM contracts WHERE state='done' ORDER BY rowid DESC")
      .all()
      .map(decode)
      .filter((c) => c.published.length === c.people.length)
      .map((c) => ({ title: c.title, kind: c.kind, count: c.people.length, finished: c.finished }));
  }
  function audit() {
    const balances = memberBalances(db);
    portal.audit(balances);
    check(
      db.pragma("quick_check", { simple: true }) === "ok" &&
        !db.prepare("SELECT tx FROM ledger GROUP BY tx HAVING COUNT(*)<>2 OR SUM(delta)<>0 LIMIT 1").get() &&
        !db
          .prepare(
            "SELECT 1 FROM (SELECT balance, SUM(delta) OVER(PARTITION BY account,bucket ORDER BY seq) AS running FROM ledger) WHERE running<>balance LIMIT 1",
          )
          .get(),
      "원장 검증 실패",
    );
    const held = new Map();
    for (const row of db.prepare("SELECT body FROM contracts WHERE state IN ('open','running')").all()) {
      const c = decode(row);
      for (const p of payers(c))
        held.set(
          p.id,
          (held.get(p.id) || 0) + (c.state === "open" ? p.amount : c.amount * c.units.filter(active).length),
        );
    }
    for (const { id, held: amount } of balances)
      check(amount === (held.get(id) || 0), "예치액 검증 실패");
  }
  try {
    db.transaction(() => {
      portal = civic({ db, move, admins, clock, inbox });
      audit();
    }).immediate();
  } catch (error) {
    db.close?.();
    throw error;
  }
  return { db, register, execute, wallet, sweep, archive, evidence, audit, portal, inbox };
}
