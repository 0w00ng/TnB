import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { randomUUID, createHash } from "node:crypto";
import { treasury, TreasuryError } from "./src/treasury.js";
import { treasuryRouter } from "./src/routes/treasury.js";
import { initializeDatabase, getDb } from "./src/db.js";
import { createVoiceStatsRouter } from "./src/routes/voiceStats.js";

const ids = Array.from({ length: 6 }, (_, i) => "10000000000000000" + i);
const [a, b, c, d, e, f] = ids;
function setup(t, admins = []) {
  let now = Date.now();
  const s = treasury(":memory:", admins, () => now);
  for (const id of [...ids, a]) s.register({ id, name: id });
  t.after(() => {
    s.audit();
    assert.equal(
      s.wallet(a).ranking.reduce((n, m) => n + m.total, 0),
      6000,
    );
    s.db.close();
  });
  let id;
  const read = (who = a) => s.wallet(who).contracts.find((v) => v.id === id);
  const run = (who, action, data = {}) =>
    s.execute(who, {
      id,
      action,
      requestId: randomUUID(),
      version: read()?.version,
      index: 0,
      note: "확인",
      ...data,
    });
  const start = (data = {}) =>
    (id = run(a, "create", {
      title: "계약",
      rule: "두 판",
      kind: "hire",
      workers: 1,
      count: 1,
      amount: 100,
      close: now + 1000,
      due: now + 2000,
      ...data,
    }));
  const join = (who, role = "worker", extra) => run(who, "join", { role, ...extra });
  return {
    s,
    run,
    start,
    join,
    read,
    tick: (ms) => {
      now += ms;
      s.sweep();
    },
    free: (who) => s.wallet(who).free,
  };
}
test("공동 모집, 마지막 자리 경합, 중복 정산 방지", (t) => {
  const { start, join, run, free, read } = setup(t);
  start({ count: 4 });
  for (const id of [b, c, d]) join(id, "payer");
  const version = read().version;
  join(e);
  assert.throws(() => join(f, "worker", { version }));
  assert.throws(() => join(a));
  run(e, "submit");
  for (const id of [a, b, c]) run(id, "confirm");
  const key = { requestId: randomUUID(), version: read().version };
  run(d, "confirm", key);
  run(d, "confirm", key);
  assert.throws(() => run(d, "confirm"));
  assert.equal(free(e), 1400);
});
test("부족액 롤백, 철회, 만료 환불", (t) => {
  const { start, join, run, free, tick, read } = setup(t);
  assert.throws(() => start({ workers: 4, amount: 300 }));
  start({ count: 2 });
  join(b, "payer");
  run(b, "withdraw");
  assert.equal(free(b), 1000);
  tick(1000);
  assert.equal(read().state, "cancelled");
  assert.equal(free(a), 1000);
});
test("동점 나머지와 전원 공개", (t) => {
  const { s, start, join, run, free } = setup(t);
  start({ kind: "bet", game: "롤", rounds: 3, count: 3, amount: 101 });
  join(b, "payer");
  join(c, "payer");
  run(c, "submit", { ranks: { [a]: 1, [b]: 1, [c]: 3 } });
  run(a, "confirm");
  run(b, "confirm");
  assert.equal(free(a), 1051);
  assert.equal(free(b), 1050);
  run(a, "publish");
  run(b, "publish");
  assert.equal(s.archive().length, 0);
  run(c, "publish");
  assert.equal(s.archive().length, 1);
});
test("개별 지급과 분쟁, 당사자 배제, 증빙 접근과 삭제, 정정", (t) => {
  const { s, start, join, run, free, read, tick } = setup(t, [a, e, f]);
  const id = start({ workers: 3, amount: 300 });
  join(b);
  join(c);
  join(d);
  run(b, "submit");
  run(a, "confirm");
  assert.equal(free(b), 1300);
  run(c, "submit", { index: 1, image: "data:image/png;base64,AAAA" });
  run(a, "dispute", { index: 1 });
  assert.throws(() => run(a, "claim", { index: 1 }));
  run(e, "claim", { index: 1 });
  assert.equal(s.evidence(e, id, 1).length, 1);
  assert.throws(() => s.evidence(f, id, 1));
  run(e, "resolve", { index: 1, proof: "판수 확인", decision: "refund" });
  assert.throws(() => s.evidence(e, id, 1));
  for (const who of [a, b, c, d]) run(who, "cancel");
  assert.equal(free(a), 700);
  const tx = read(e).payments[0].tx;
  run(e, "correct", { tx, to: a });
  assert.throws(() => run(e, "correct", { tx, to: a }));
  assert.equal(free(a), 1000);
  tick(7 * 86400000);
  assert.equal(s.evidence(a, id, 1).length, 0);
});
test("개인 거절, 약속 확인 지연, 독립 운영자 부재 72시간", (t) => {
  const { start, join, run, free, tick, read } = setup(t, [a]);
  start({ kind: "direct", target: b });
  assert.throws(() => join(c));
  run(b, "decline");
  assert.equal(free(a), 1000);
  start({ kind: "promise", target: b });
  join(b);
  run(a, "submit");
  tick(86400000);
  assert.equal(read().units[0].state, "review");
  tick(3 * 86400000);
  assert.equal(free(a), 1000);
});
test("실물 내기는 원장과 분리", (t) => {
  const { start, join, run, s } = setup(t);
  start({ kind: "physical", count: 2 });
  join(b, "payer");
  run(b, "submit", { ranks: { [a]: 1, [b]: 2 } });
  run(a, "confirm");
  assert.equal(s.wallet(b).history.length, 1);
});
test("음성 통계 경로, 미로그인 및 탈퇴 차단, 출처 검사", async (t) => {
  const { s } = setup(t);
  initializeDatabase(":memory:");
  const app = express();
  let member = true;
  app.use("/api/voice", createVoiceStatsRouter({ timezone: "Asia/Seoul", minStatDurationSeconds: 60 }));
  app.use(
    "/api/treasury",
    treasuryRouter(s, { origin: "http://localhost:5173" }, async () => {
      if (!member) throw new TreasuryError("탈퇴");
    }),
  );
  const server = app.listen(0, "127.0.0.1");
  t.after(() => {
    server.close();
    getDb().close();
  });
  await new Promise((resolve) => server.once("listening", resolve));
  const status = async (path, options) =>
    (await fetch("http://127.0.0.1:" + server.address().port + "/api/" + path, options)).status;
  for (const route of ["summary", "ranking", "sessions/recent", "active", "channels"])
    assert.equal(await status("voice/" + route), 200);
  assert.equal(await status("treasury/wallet"), 401);
  s.db
    .prepare("INSERT INTO sessions VALUES(?,?,?)")
    .run(createHash("sha256").update("test").digest("hex"), a, Date.now() + 10000);
  const headers = { cookie: "treasury=test" };
  assert.equal(await status("treasury/wallet", { headers }), 200);
  assert.equal(await status("treasury/contracts", { method: "POST", headers }), 403);
  member = false;
  assert.equal(await status("treasury/wallet", { headers }), 403);
});
test("이행 기한 초과 시 독립 운영자의 순위 판정과 증빙 기록", (t) => {
  const { start, join, run, read, free, tick } = setup(t, [f]);
  start({ kind: "bet", game: "롤", rounds: 1, count: 2 });
  join(b, "payer");
  tick(2001);
  assert.equal(read().units[0].state, "review");
  run(f, "claim");
  assert.throws(() => run(f, "resolve", { decision: "pay", proof: "경기표", ranks: { [a]: 2, [b]: 2 } }));
  run(f, "resolve", { decision: "pay", proof: "경기표", ranks: { [a]: 2, [b]: 1 } });
  assert.equal(free(b), 1100);
});
test("분쟁 중 침묵으로 지급하지 않고 전원 재합의 후 정산", (t) => {
  const { start, join, run, free } = setup(t);
  start({ kind: "direct", target: b });
  join(b);
  run(b, "submit");
  run(a, "dispute");
  run(b, "agree");
  assert.equal(free(b), 1000);
  run(a, "agree");
  assert.equal(free(b), 1100);
});
test("파일 DB 재시작 후에도 요청과 가입 지급은 한 번만 반영", async (t) => {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "tnb-test-"));
  const path = join(dir, "test.sqlite");
  let store = treasury(path);
  t.after(() => {
    if (store.db.open) store.db.close();
    rmSync(dir, { recursive: true });
  });
  const input = {
    action: "create",
    requestId: randomUUID(),
    title: "계약",
    rule: "한 판",
    kind: "hire",
    count: 1,
    workers: 1,
    amount: 200,
    close: Date.now() + 60000,
    due: Date.now() + 120000,
  };
  store.register({ id: a, name: "A" });
  const id = store.execute(a, input);
  store.db.close();
  store = treasury(path);
  store.register({ id: a, name: "A2" });
  assert.equal(store.execute(a, input), id);
  assert.throws(() => store.execute(a, { ...input, amount: 5 }));
  assert.equal(store.wallet(a).free, 800);
  assert.equal(store.wallet(a).held, 200);
  assert.throws(() => store.db.exec("UPDATE ledger SET balance=99999"));
  store.audit();
});
test("HTTP 동시 요청 두 건 중 마지막 한 명만 예치", async (t) => {
  const { s, start, read } = setup(t);
  const id = start({
    kind: "bet",
    game: "롤",
    rounds: 1,
    count: 2,
    close: Date.now() + 60000,
    due: Date.now() + 120000,
  });
  const version = read().version;
  const app = express();
  const origin = "http://localhost:5173";
  app.use(treasuryRouter(s, { origin }, async () => {}));
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));
  const results = await Promise.all(
    [b, c].map(async (who) => {
      s.db
        .prepare("INSERT INTO sessions VALUES(?,?,?)")
        .run(createHash("sha256").update(who).digest("hex"), who, Date.now() + 10000);
      const response = await fetch(
        "http://127.0.0.1:" + server.address().port + "/contracts/" + id + "/actions",
        {
          method: "POST",
          headers: { origin, "Content-Type": "application/json", cookie: "treasury=" + who },
          body: JSON.stringify({
            requestId: randomUUID(),
            action: "join",
            role: "payer",
            version,
            amount: 0,
            member: a,
          }),
        },
      );
      return response.status;
    }),
  );
  assert.deepEqual(results.sort(), [200, 403]);
  assert.equal(s.wallet(b).held + s.wallet(c).held, 100);
});
test("OAuth state, 세션 발급과 로그아웃, 봇 참여와 웹 지갑 연동", async (t) => {
  const { treasuryBot } = await import("./src/treasuryBot.js");
  const { s, start, read } = setup(t);
  const id = start({
    kind: "bet",
    game: "롤",
    rounds: 1,
    count: 2,
    close: Date.now() + 60000,
    due: Date.now() + 120000,
  });
  const config = { origin: "http://localhost:5173", discordGuildId: f, clientId: a, clientSecret: randomUUID() };
  const user = { id: b, username: "테스터" };
  const network = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url.endsWith("/oauth2/token")) return Response.json({ access_token: "test" });
    if (url.endsWith("/users/@me")) return Response.json(user);
    if (url.endsWith("/guilds/" + f + "/members/" + b)) return Response.json({ user });
    throw Error("unexpected request");
  });
  const app = express();
  app.use(treasuryRouter(s, config));
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));
  const call = (path, options = {}) =>
    network("http://127.0.0.1:" + server.address().port + path, { redirect: "manual", ...options });
  const login = await call("/login?contract=" + id);
  const state = new URL(login.headers.get("location")).searchParams.get("state");
  const headers = { cookie: login.headers.get("set-cookie").split(";")[0] };
  const bad = await call("/callback?code=test&state=bad", { headers });
  assert.match(bad.headers.get("location"), /failed/);
  const ok = await call("/callback?code=test&state=" + state, { headers });
  assert.equal(ok.headers.get("location"), "/systems/treasury?contract=" + id);
  const session = ok.headers.getSetCookie().find((x) => x.startsWith("treasury="));
  assert.match(session, /HttpOnly/);
  const cookie = session.split(";")[0];
  const listeners = {};
  const client = { once: (event, fn) => (listeners[event] = fn), on: (event, fn) => (listeners[event] = fn) };
  treasuryBot(client, config, s);
  let reply;
  const interaction = {
    guildId: f,
    user,
    id: "test-interaction",
    commandName: "내기",
    isButton: () => false,
    isChatInputCommand: () => true,
    deferReply: async () => {},
    editReply: async (data) => {
      reply = data;
    },
  };
  await listeners.interactionCreate(interaction);
  const button = reply.components[0].toJSON().components[1];
  await listeners.interactionCreate({ ...interaction, isButton: () => true, customId: button.custom_id });
  assert.equal(read().state, "running");
  assert.equal((await (await call("/wallet", { headers: { cookie } })).json()).held, 100);
  await call("/logout", {
    method: "POST",
    headers: { cookie, origin: config.origin, "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal((await call("/wallet", { headers: { cookie } })).status, 401);
});

test("계약과 거래는 25건씩 조회하고 새 거래가 추가되어도 다음 페이지가 겹치지 않는다", (t) => {
  const { s, start } = setup(t, [f]);
  const initial = Array.from({ length: 28 }, () => start({ amount: 1 }));
  const first = s.wallet(a, { scope: "mine" });
  const history = s.wallet(a, { scope: "history" });
  assert.equal(first.contracts.length, 25);
  assert.equal(first.history.length, 0);
  assert.equal(history.history.length, 25);
  assert.equal(history.contracts.length, 0);
  assert.equal(s.wallet(b, { scope: "open" }).contracts.length, 25);
  assert.equal(s.wallet(b, { scope: "mine" }).contracts.length, 0);
  const direct = start({ kind: "direct", target: b });
  assert.equal(s.wallet(b, { scope: "home" }).contracts.length, 26);
  assert.equal(s.wallet(c, { scope: "detail", contract: direct }).contracts.length, 0);
  assert.equal(s.wallet(b, { scope: "detail", contract: direct }).contracts[0].id, direct);
  const second = s.wallet(a, { scope: "mine", before: first.next });
  assert.equal(second.next, undefined);
  assert.deepEqual([...first.contracts, ...second.contracts].map((x) => x.id), initial.reverse());
  const remaining = s.wallet(a, { scope: "history", before: history.next });
  // Each deposit records both a free debit and a held credit.
  const last = s.wallet(a, { scope: "history", before: remaining.next });
  const entries = [...history.history, ...remaining.history, ...last.history];
  assert.equal(entries.length, 1 + 28 * 2);
  assert.equal(new Set(entries.map((h) => h.seq)).size, entries.length);
  assert.equal(last.next, undefined);
  assert.ok(remaining.history.every((x) => x.seq < history.next));
  assert.equal(s.wallet(f, { scope: "admin" }).stats.completed, 0);
  assert.equal(s.wallet(a, { scope: "admin" }).stats, undefined);
});

test("회원 수가 늘어도 지갑 조회 SQL 실행 수가 증가하지 않는다", (t) => {
  const s = treasury(":memory:");
  t.after(() => s.db.close());
  s.register({ id: a, name: a });
  const spy = t.mock.method(s.db, "prepare", s.db.prepare.bind(s.db));
  const count = () => {
    spy.mock.resetCalls();
    s.wallet(a, { scope: "home" });
    return spy.mock.callCount();
  };
  const baseline = count();
  for (let i = 0; i < 100; i++) s.register({ id: "234567890123456" + i, name: String(i) });
  assert.equal(count(), baseline);
  spy.mock.restore();
});
