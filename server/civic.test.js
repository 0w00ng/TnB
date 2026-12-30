import test from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { treasury } from "./src/treasury.js";
import { catalog } from "./src/catalog.js";
import { connectCivic } from "./src/civicDiscord.js";

const [a, b, c, d, e] = Array.from({ length: 5 }, (_, i) => "12345678901234567" + i);
const day = 86400000;
function setup(t) {
  let now = Date.UTC(2026, 11, 30, 4);
  const store = treasury(":memory:", [e], () => now);
  const p = store.portal;
  for (const id of [a, b, c, d, e]) store.register({ id, name: id });
  const run = (id, action, key, extra = {}) =>
    p.execute(id, {
      action,
      key,
      price: catalog.find((x) => x.key === key)?.price,
      requestId: randomUUID(),
      ...extra,
    });
  const use = (id, k, data) => run(id, "use", k, data);
  const tick = (ms) => {
    now += ms;
    p.tick();
  };
  const consent = (id) => run(id, "consent", null, { enabled: true });
  const free = (id) => store.wallet(id).free;
  t.after(() => {
    store.audit();
    store.db.close();
  });
  return { store, p, run, use, tick, consent, free, now };
}
test("출석·구매 멱등성, 소각 및 관리자 가격 검증", (t) => {
  const { p, run, use, free, tick } = setup(t);
  run(a, "attendance");
  assert.throws(() => run(a, "attendance"));
  tick(day);
  run(a, "attendance");
  const requestId = randomUUID();
  run(a, "buy", "shield", { requestId });
  run(a, "buy", "shield", { requestId });
  use(a, "shield");
  assert.equal(free(a), 920);
  assert.equal(p.view(a).catalog.find((x) => x.key === "shield").quantity, 0);
  const settings = { price: 1, seconds: 5, cooldown: 2, limit: 1, delay: 5 };
  assert.throws(() => run(a, "configure", "wall", settings));
  run(e, "configure", "wall", settings);
  assert.throws(() => use(a, "wall"));
  use(a, "wall", { price: 1 });
  assert.equal(free(a), 919);
  tick(5000);
  assert.ok(!p.view(a).effects.find((x) => x.key === "wall"));
});
test("한국 일자별 음성 보상 중복 및 상한", (t) => {
  const { p, now, free } = setup(t);
  const db = new Database(":memory:");
  db.exec(
    "CREATE TABLE voice_sessions(guild_id,user_id,joined_at,left_at,interrupted); CREATE TABLE active_voice_sessions(guild_id,user_id,joined_at)",
  );
  const iso = (ms) => new Date(now - ms).toISOString();
  db.prepare("INSERT INTO voice_sessions VALUES(?,?,?,?,0)").run("guild", a, iso(7 * 3600000), iso(3000));
  db.prepare("INSERT INTO active_voice_sessions VALUES(?,?,?)").run("guild", a, iso(3600000));
  p.voice(db, "guild");
  p.voice(db, "guild");
  assert.equal(free(a), 1100);
  db.close();
});
test("경매 예치·상위 입찰 반환·낙찰 소각·겸직 제한·임기 만료", (t) => {
  const { store, p, run, tick, free, now } = setup(t);
  run(a, "bid", "ceo", { amount: 100 });
  assert.equal(store.wallet(a).held, 100);
  assert.throws(() => run(b, "bid", "ceo", { amount: 5000 }));
  assert.equal(free(a), 900);
  run(b, "bid", "ceo", { amount: 200 });
  assert.equal(free(a), 1000);
  assert.throws(() => run(b, "bid", "hr", { amount: 50 }));
  tick(p.view(a).bids[0].until - now);
  assert.equal(store.wallet(b).held, 0);
  assert.equal(free(b), 800);
  assert.equal(p.view(a).positions[0].id, b);
  assert.throws(() => run(b, "bid", "legal", { amount: 5 }));
  tick(day * 7);
  assert.ok(p.view(b).positions[0].end);
});
test("탄핵 유권자 고정, 중복 금지, 2/3 가결, 72시간 출마 금지", (t) => {
  const { p, run, use, tick, now, store } = setup(t);
  run(a, "bid", "ceo", { amount: 100 });
  tick(p.view(a).bids[0].until - now);
  use(b, "impeach", { target: a, title: "안건", content: "사유" });
  const poll = p.view(c).polls[0];
  assert.equal(poll.total, 4);
  const vote = (id, n) => run(id, "vote", null, { ref: poll.id, choices: [n] });
  const late = "123456789012345679";
  store.register({ id: late, name: "추가" });
  assert.throws(() => vote(late, 0));
  assert.throws(() => vote(a, 0));
  vote(b, 0);
  assert.throws(() => vote(b, 0));
  vote(c, 0);
  vote(d, 1);
  assert.equal(p.view(e).polls[0].counts, null);
  tick(day);
  assert.equal(p.view(e).polls[0].result, "가결");
  assert.throws(() => run(a, "bid", "ceo", { amount: 2 }));
  tick(3 * day);
  run(a, "bid", "ceo", { amount: 2 });
});
test("동의 필수, 방어와 반사, 긴급 종료, 중복 환불 방지", (t) => {
  const { p, run, use, consent, free, tick } = setup(t);
  assert.throws(() => use(a, "kick", { target: b }));
  assert.equal(free(a), 1000);
  consent(a);
  consent(b);
  use(b, "shield");
  use(a, "kick", { target: b });
  assert.equal(p.view(b).log[0].blocked, true);
  tick(121000);
  use(b, "reflect");
  use(a, "mute", { target: b });
  const x = p.view(a).log[0];
  assert.equal(x.target, a);
  p.update((s, t) => {
    p.fail(s, x.id, t);
    p.fail(s, x.id, t);
  });
  assert.equal(free(a), 900);
  assert.throws(() => run(a, "panic"));
  run(e, "panic");
  assert.equal(p.view(a).effects.length, 0);
  assert.equal(p.view(b).consent, false);
});
test("계엄 과반 해제, 청문회 진행, 법안 승인", (t) => {
  const { p, use, run, tick, consent } = setup(t);
  for (const id of [a, b, c]) consent(id);
  run(e, "configure", "martial", { price: 100, seconds: 300, limit: 1, cooldown: 0, delay: 5 });
  const args = { channel: "test", audience: [a, b, c] };
  use(a, "martial", { ...args, price: 100 });
  use(b, "lift");
  assert.equal(p.view(a).events.length, 1);
  use(c, "lift");
  assert.equal(p.view(a).events.length, 0);
  use(a, "hearing", { ...args, title: "청문", content: "사건", target: b });
  tick(230000);
  assert.equal(p.view(b).events[0].phase, "최종 투표");
  tick(80000);
  use(c, "bill", { title: "개정", content: "내용" });
  const ref = p.view(c).polls.at(-1).id;
  for (const id of [a, b, c]) run(id, "vote", null, { ref, choices: [0] });
  tick(day);
  assert.equal(p.view(a).polls.at(-1).result, "승인 대기");
  assert.throws(() => run(a, "approve", null, { ref, approve: true }));
  run(e, "approve", null, { ref, approve: true });
  assert.equal(p.view(a).polls.at(-1).result, "승인");
});
test("봇 재연결 시 저장한 닉네임 복구, 운영자 변경 보존, 실패 환불", async (t) => {
  const { store, p, use, consent, tick, free } = setup(t);
  consent(a);
  consent(b);
  const m = {
    nickname: "기존",
    async setNickname(n) {
      this.nickname = n;
    },
  };
  const guild = {
    members: { fetch: async () => m },
    channels: { cache: new Map() },
    voiceStates: { cache: new Map() },
  };
  const client = { isReady: () => true, guilds: { cache: new Map([["g", guild]]) }, on() {}, once() {} };
  connectCivic(client, { discordGuildId: "g", origin: "https://example.org" }, store);
  const api = store.civicApi;
  const send = (id, key, extra) =>
    api.run(id, {
      key,
      action: "use",
      price: catalog.find((x) => x.key === key).price,
      requestId: randomUUID(),
      ...extra,
    });
  await send(a, "nick", { target: b, content: "임시" });
  assert.equal(m.nickname, "임시");
  tick(day);
  connectCivic(client, { discordGuildId: "g", origin: "https://example.org" }, store);
  await store.civicApi.run(b, { action: "attendance", requestId: randomUUID() });
  assert.equal(m.nickname, "기존");
  await send(a, "nick", { target: b, content: "임시" });
  m.nickname = "운영자 지정";
  tick(day);
  await send(a, "kick", { target: b });
  assert.equal(free(a), 400);
  assert.equal(m.nickname, "운영자 지정");
});
