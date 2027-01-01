import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { treasury } from "./src/treasury.js";

const ids = Array.from({ length: 8 }, (_, i) => "10000000000000000" + i);
const [a, b, c, d, e] = ids;
const hour = 3600000;
function setup(t, admin = a) {
  let now = Date.parse("2027-01-31T21:00:00+09:00");
  const store = treasury(":memory:", [admin], () => now);
  for (const id of ids) store.register({ id, name: id });
  const wallet = (id, scope = "home") => store.wallet(id, { scope });
  t.after(() => {
    store.audit();
    assert.equal(wallet(a).ranking.reduce((sum, p) => sum + p.total, 0), 8000);
    store.db.close();
  });
  let key;
  const read = () => store.wallet(a, { scope: "detail", contract: key }).contracts[0];
  const start = (extra = {}) => {
    key = store.execute(a, { requestId: randomUUID(), action: "create", kind: "bet", game: "테스트",
      title: "팀전", rule: "단판", rounds: 1, count: 8, amount: 100, close: now + hour, due: now + 2 * hour, ...extra });
    return key;
  };
  const run = (id, action, extra = {}) => store.execute(id, {
    id: key, action, requestId: randomUUID(), version: read().version, index: 0, role: "payer", note: "확인", ...extra,
  });
  const join = (players = ids) => {
    const version = read().version;
    for (const id of players.slice(1)) run(id, "join", { version });
  };
  return { start, run, read, wallet, join, tick: (n) => { now += n * hour; store.sweep(); } };
}
const teams = [ids.slice(0, 4), ids.slice(4)];
const ranks = Object.fromEntries(ids.map((id, i) => [id, i < 4 ? 1 : 5]));

test("8명이 같은 모집글과 결과를 열어도 각자 한 번만 참여하고 정산한다", (t) => {
  const { start, run, join, read, wallet } = setup(t);
  start({ roster: ids, teams });
  assert.equal(wallet(b, "bot").contracts.length, 1);
  assert.equal(wallet(b, "open").contracts.length, 0);
  assert.equal(wallet(b).held, 0);
  join();
  assert.equal(read().state, "running");
  assert.throws(() => run(b, "join", { version: 1 }));
  assert.throws(() => run(a, "submit", { ranks: { ...ranks, [b]: 2 } }));
  const before = read().version;
  run(a, "submit", { ranks });
  const version = read().version;
  assert.throws(() => run(b, "confirm", { version: before }));
  run(b, "confirm", { version });
  assert.throws(() => run(b, "confirm", { version }));
  for (const id of ids.slice(2)) run(id, "confirm", { version });
  assert.equal(read().units[0].state, "paid");
  assert.throws(() => run(c, "confirm", { version }));
  assert.deepEqual(ids.map((id) => wallet(id).free), [1100,1100,1100,1100,900,900,900,900]);
  assert.equal(wallet(a, "profile").profile.record.wins, 1);
  const { overall, opponents } = wallet(a, "ranking").matches;
  assert.equal(overall.net, 100);
  assert.deepEqual(opponents.map((x) => x.id), teams[1]);
  assert.equal(wallet(e, "ranking").matches.overall.run, -1);
  assert.equal(wallet(a, "season").season.recap["2027-01"].net, 100);
  const finishedVersion = read().version;
  for (const id of ids.slice(0, 7)) run(id, "publish", { clubResults: true, version: finishedVersion });
  assert.deepEqual(wallet(a).today.leaders, []);
  assert.deepEqual(wallet(a, "season").season.club, {});
  run(ids[7], "publish", { clubResults: true, version: finishedVersion });
  assert.deepEqual(wallet(a).today.leaders, teams[0]);
  const month = wallet(a, "season").season.club["2027-01"];
  assert.equal(month[e].net, -100);
  assert.equal(month[b].best, 1);
});

test("지정 초대는 명단과 팀을 검증하며 거절하면 전액 반환한다", (t) => {
  const { start, run, wallet, read } = setup(t);
  assert.throws(() => start({ count: 9 }));
  assert.throws(() => start({ kind: "hire", count: 5, workers: 4 }));
  assert.throws(() => start({ count: 2, roster: [a, a] }));
  assert.throws(() => start({ count: 2, roster: [a, b], teams: [[a], [a]] }));
  start({ count: 4, roster: [a, b, c, d], teams: [[a, b], [c, d]] });
  for (const scope of ["home", "mine", "open", "bot", "notifications"]) {
    const w = wallet(e, scope);
    assert.equal((w.notices || w.contracts).length, 0);
  }
  assert.equal(wallet(b, "notifications").notices.length, 1);
  assert.throws(() => run(e, "join"));
  run(b, "join");
  assert.throws(() => run(b, "decline"));
  run(c, "decline");
  assert.equal(read().state, "cancelled");
  assert.equal(wallet(a).free, 1000);
  assert.equal(wallet(b).held, 0);
  assert.equal(wallet(d, "notifications").notices.length, 2);
});

test("철회한 멤버의 이전 버튼과 마감된 모집의 지연된 요청은 무효다", (t) => {
  const { start, run, wallet, tick } = setup(t);
  start();
  run(b, "join");
  run(b, "withdraw");
  assert.throws(() => run(b, "join", { version: 1 }));
  run(c, "join", { version: 1 });
  tick(1);
  assert.throws(() => run(d, "join", { version: 1 }));
  assert.equal(wallet(c).free, 1000);
});

test("비참여 관리자가 없는 경우 반환 시점이 표시되고 전원 취소도 병행할 수 있다", (t) => {
  const { start, run, join, read, tick } = setup(t);
  start();
  join();
  run(a, "dispute");
  const { refundAt, dispute } = read().units[0];
  assert.equal(refundAt, dispute.at + 72 * hour);
  const version = read().version;
  for (const id of ids) run(id, "cancel", { version });
  assert.equal(read().units[0].state, "refunded");
  start();
  join();
  tick(2);
  tick(72);
  assert.equal(read().units[0].state, "refunded");
});

test("개인전 연승·연패와 손익, 정정, 월 경계를 반영하며 공개 미동의 결과를 보호한다", (t) => {
  const { start, run, join, wallet, tick, read } = setup(t, c);
  for (const winner of [b, a, a]) {
    start({ count: 2 });
    join([a, b]);
    run(a, "submit", { ranks: { [a]: winner === a ? 1 : 2, [b]: winner === a ? 2 : 1 } });
    run(b, "confirm");
    if (winner === b) tick(3);
  }
  const matches = wallet(a, "ranking").matches;
  assert.equal(matches.overall.run, 2);
  assert.equal(matches.overall.worst, 1);
  assert.equal(matches.opponents[0].net, 100);
  assert.equal(matches.monthly["2027-01"].net, -100);
  assert.equal(matches.monthly["2027-02"].net, 200);
  assert.deepEqual(wallet(d, "season").season.recap, {});
  const payment = wallet(c, "admin").contracts.find((x) => x.id === read().id).payments[0];
  run(c, "correct", { tx: payment.tx, to: b });
  assert.equal(wallet(a, "ranking").matches.overall.net, 0);
  run(a, "publish");
  run(b, "publish", { clubResults: true });
  assert.deepEqual(wallet(c, "season").season.club, {});
});

test("1대1부터 3대3까지 분쟁 합의 시 승리 팀이 예치액을 균등하게 나눈다", (t) => {
  const { start, run, join, read, wallet } = setup(t);
  for (const n of [1, 2, 3]) {
    const roster = ids.slice(0, 2 * n);
    const teams = [roster.slice(0, n), roster.slice(n)];
    const before = roster.map((id) => wallet(id).free);
    start({ count: roster.length, roster, teams });
    join(roster);
    run(a, "submit", { ranks: Object.fromEntries(roster.map((id, i) => [id, i < n ? n + 1 : 1])) });
    const earlier = read().version;
    run(b, "dispute");
    const version = read().version;
    assert.throws(() => run(b, "confirm", { version: earlier }));
    assert.throws(() => run(a, "agree", { version: earlier }));
    for (const id of roster) run(id, "agree", { version });
    assert.equal(read().units[0].state, "paid");
    roster.forEach((id, i) => assert.equal(wallet(id).free, before[i] + (i < n ? -100 : 100)));
  }
});
