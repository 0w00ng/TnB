import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { initializeDatabase } from "./src/db.js";
import { treasury } from "./src/treasury.js";
import { catalog } from "./src/catalog.js";

const [a, b, c] = ["111111111111111111", "222222222222222222", "333333333333333333"];
const day = 86400000;
function setup(t) {
  let now = Date.parse("2026-12-31T23:59:00+09:00");
  const store = treasury(":memory:", [c], () => now);
  for (const id of [a, b, c]) store.register({ id, name: id });
  t.after(() => {
    store.audit();
    store.db.close();
  });
  const wallet = (id, scope, before) => store.wallet(id, { scope, before });
  const civic = (id, action, data = {}) => store.portal.execute(id, { requestId: randomUUID(), action, ...data });
  const advance = (ms) => {
    now += ms;
    store.portal.tick();
    store.sweep();
  };
  const create = (extra) => store.execute(a, {
    action: "create", title: "연말 결승", kind: "bet", count: 2, game: "게임", rounds: 1, rule: "단판",
    amount: 100, close: now + 3600000, due: now + day, requestId: randomUUID(), ...extra,
  });
  return { store, wallet, civic, advance, create };
}

test("한국 자정에 시즌이 넘어가고 공동 순위와 전월 기록, 잔액이 유지된다", (t) => {
  const { wallet, civic, advance, store } = setup(t);
  for (const id of [a, b, c]) civic(id, "attendance");
  const voice = initializeDatabase(":memory:");
  t.after(() => voice.close());
  for (const id of [a, b]) {
    voice.prepare("INSERT INTO voice_sessions VALUES(NULL,'g',?,?,'room','voice',?,?,7200,0,?)")
      .run(id, id, "2026-12-31T10:00:00.000Z", "2026-12-31T12:00:00.000Z", "2026-12-31T12:00:00.000Z");
  }
  store.portal.voice(voice, "g");
  const season = wallet(a, "season").season;
  assert.equal(season.current, "2026-12");
  assert.equal(season.until, Date.parse("2027-01-01T00:00:00+09:00"));
  assert.deepEqual(season.months["2026-12"].map((x) => [x.rank, x.score]), [[1, 50], [1, 50], [3, 10]]);
  advance(60000);
  const next = wallet(a, "season");
  assert.equal(next.season.current, "2027-01");
  assert.deepEqual(next.season.months["2027-01"], []);
  assert.deepEqual(next.season.months["2026-12"], season.months["2026-12"]);
  assert.equal(next.free, 1050);
  civic(b, "attendance");
  assert.deepEqual(wallet(a, "season").season.months["2027-01"], [{ id: b, rank: 1, score: 10 }]);
  assert.equal(wallet(a, "profile").profile.hours, 2);
});

test("프로필 자산은 예치 중에도 동일하며 정산 전적과 본인 알림만 보여 준다", (t) => {
  const { wallet, create, store, advance } = setup(t);
  const id = create();
  const execute = (member, action, version, extra) => store.execute(member, {
    id, version, index: 0, action, requestId: randomUUID(), ...extra,
  });
  execute(b, "join", 1, { role: "payer" });
  assert.equal(wallet(a, "profile").profile.trend.at(-1).value, 1000);
  const deposit = wallet(a, "profile").profile.recent;
  assert.equal(deposit.length, 2);
  assert.equal(deposit[0].delta, 0);
  assert.equal(deposit[0].amount, 100);
  assert.equal(wallet(c, "admin").operations.held, 200);
  assert.equal(wallet(a, "admin").operations, undefined);
  assert.equal(wallet(c, "notifications").unread, 0);
  const first = wallet(b, "notifications").notices[0];
  assert.equal(first.ref, id);
  store.inbox.read(a, first.seq, false);
  assert.equal(wallet(b, "notifications").unread, 1);
  advance(60000);
  execute(a, "submit", 2, { ranks: { [a]: 1, [b]: 2 }, note: "비공개" });
  store.inbox.read(b, first.seq, true);
  assert.equal(wallet(b, "notifications").unread, 1);
  const token = randomUUID();
  for (let i = 0; i < 2; i++) execute(b, "confirm", 3, { requestId: token });
  const feed = wallet(b, "notifications");
  assert.deepEqual(feed.notices.map((x) => x.title), ["정산 완료", "결과 확인 요청", "모집 마감 · 계약 시작"]);
  assert.ok(!JSON.stringify(feed).includes("비공개"));
  const p = wallet(a, "profile").profile;
  assert.equal(p.trend.length, 30);
  assert.deepEqual(p.trend.slice(-2).map((x) => x.value), [1000, 1100]);
  assert.equal(p.completed, 1);
  assert.equal(p.record.wins, 1);
  assert.equal(wallet(b, "profile").profile.record.losses, 1);
  assert.equal(wallet(c, "profile").profile.completed, 0);
  assert.equal(wallet(c, "admin").operations.free, 3000);
});

test("경매 낙찰·투표·운영 지표는 실제 이력과 권한을 따른다", (t) => {
  const { store, wallet, civic, advance } = setup(t);
  civic(a, "bid", { key: "ceo", amount: 100 });
  assert.equal(wallet(c, "admin").operations.auction, 100);
  advance(5 * day);
  assert.equal(wallet(a, "profile").profile.office.name, "대표이사");
  assert.equal(wallet(a, "notifications").notices[0].kind, "office");
  const key = "impeach";
  civic(b, "use", { key, target: a, title: "안건", content: "사유", price: catalog.find((x) => x.key === key).price });
  const poll = store.portal.view(c).polls[0];
  assert.equal(wallet(a, "notifications").unread, 1);
  const notice = wallet(c, "notifications").notices[0];
  assert.equal(notice.ref, poll.id);
  assert.ok(!JSON.stringify(notice).includes("voters"));
  advance(day);
  assert.equal(wallet(c, "notifications").notices[0].title, "투표 종료 · 부결");
  const stats = wallet(c, "admin").operations;
  assert.equal(stats.issued, 3000);
  assert.equal(stats.issued - stats.burned + stats.refunded, stats.free + stats.held + stats.auction);
  assert.ok(stats.pending > 0);
  assert.equal(stats.failedJobs, 0);
});

test("개인 제안과 만료 알림을 분리하고 목록을 중복 없이 조회한다", (t) => {
  const { store, wallet, create, advance } = setup(t);
  for (let n = 0; n < 26; n++) create({ kind: "direct", target: b, amount: 1 });
  const page = wallet(b, "notifications");
  assert.equal(page.notices.length, 25);
  assert.equal(wallet(b, "notifications", page.next).notices.length, 1);
  assert.equal(wallet(c, "notifications").notices.length, 0);
  advance(day);
  assert.equal(store.inbox.read(b, page.notices[0].seq, true).unread, 26);
  assert.equal(wallet(b, "notifications").notices[0].title, "모집 마감 · 계약 만료");
});

test("공지 실패는 투표 알림을 취소하고 환불을 순소각에서 제외한다", (t) => {
  const { store, civic, wallet } = setup(t);
  civic(a, "use", { key: "meeting", title: "투표", content: "참여", price: 300 });
  const poll = store.portal.view(a).polls[0];
  assert.equal(wallet(b, "notifications").unread, 1);
  store.portal.update((s, now) => {
    s.jobs.find((j) => j.entry === poll.id).failed = true;
    store.portal.fail(s, poll.id, now);
  });
  assert.equal(wallet(b, "notifications").unread, 0);
  const { operations } = wallet(c, "admin");
  assert.equal(operations.failedJobs, 1);
  assert.equal(operations.failedActions, 1);
  assert.equal(operations.burned, 300);
  assert.equal(operations.refunded, 300);
  assert.equal(operations.free, operations.issued);
});
