import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { initializeDatabase, interruptActiveSessions } from "./src/db.js";
import { createVoiceStatsRouter } from "./src/routes/voiceStats.js";

test("배포 직전 확인된 구간만 보존하고 이후 접속과 일반 재시작은 중단으로 처리한다", (t) => {
  const db = initializeDatabase(":memory:");
  t.after(() => db.close());
  const now = Date.parse("2027-01-01T04:00:00Z");
  const iso = (offset) => new Date(now + offset).toISOString();
  const add = db.prepare("INSERT INTO active_voice_sessions VALUES(NULL,'g',?,'user','c','room',?)");
  add.run("a", iso(-310000));
  add.run("b", iso(-3000));
  assert.equal(interruptActiveSessions(iso(0), now - 10000), 2);
  for (const cutoff of [undefined, now - 121000, now + 1000]) {
    add.run("a", iso(-310000));
    interruptActiveSessions(iso(0), cutoff);
  }
  const rows = db.prepare("SELECT * FROM voice_sessions ORDER BY id").all();
  assert.deepEqual(rows.map((r) => r.interrupted), [0, 1, 1, 1, 1]);
  assert.equal(rows[0].duration_seconds, 300);
  assert.equal(rows[0].left_at, iso(-10000));
  assert.equal(interruptActiveSessions(iso(0), now - 10000), 0);
});

test("기간 경계를 넘은 음성 기록은 퇴장 전후에 같은 구간만 집계한다", async (t) => {
  const now = Date.parse("2026-12-31T00:10:00.125+09:00");
  t.mock.timers.enable({ apis: ["Date"], now });
  const db = initializeDatabase(":memory:");
  const app = express();
  app.use(createVoiceStatsRouter({ discordGuildId: "g", timezone: "Asia/Seoul", minStatDurationSeconds: 60 }));
  const server = app.listen(0, "127.0.0.1");
  t.after(() => {
    server.close();
    db.close();
  });
  await new Promise((resolve) => server.once("listening", resolve));
  const get = async (path) => {
    const response = await fetch("http://127.0.0.1:" + server.address().port + "/" + path);
    assert.equal(response.status, 200);
    return response.json();
  };
  const end = new Date(now).toISOString();
  for (const [range, days, expected] of [["today", 0, 600], ["week", 7, 604800], ["month", 30, 2592000]]) {
    const seconds = days * 86400 + 1200;
    const start = new Date(now - seconds * 1000).toISOString();
    db.prepare("INSERT INTO active_voice_sessions VALUES(1,'g','u','user','c','room',?)").run(start);
    const check = async () => {
      const summary = await get("summary");
      assert.equal(summary.todayTotalSeconds, 600);
      assert.equal(summary.weekTotalSeconds, Math.min(seconds, 604800));
      for (const route of ["ranking", "channels"]) {
        const rows = await get(route + "?range=" + range);
        assert.equal(rows.length, 1);
        assert.equal(rows[0].totalSeconds, expected);
        assert.equal(rows[0].sessionCount, 1);
      }
      assert.equal((await get("ranking?range=total"))[0].totalSeconds, seconds);
    };
    await check();
    db.exec("DELETE FROM active_voice_sessions");
    db.prepare("INSERT INTO voice_sessions VALUES(1,'g','u','user','c','room',?,?,?,0,?)")
      .run(start, end, seconds, end);
    await check();
    db.exec("DELETE FROM voice_sessions");
  }
  const insert = db.prepare("INSERT INTO voice_sessions VALUES(NULL,'g','u','user','c','room',?,?,?,?,?)");
  for (const [seconds, interrupted] of [[59, 0], [90, 1], [60, 0]]) {
    insert.run(new Date(now - seconds * 1000).toISOString(), end, seconds, interrupted, end);
  }
  assert.equal((await get("summary")).todayTotalSeconds, 60);
});
