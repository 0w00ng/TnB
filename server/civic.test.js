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
  assert.equal(store.wallet(a).ranking.find((m) => m.id === a).total, 1000);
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
    members: { fetch: async () => m, me: { permissions: { has: () => true } } },
    roles: { cache: new Map() },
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
  await assert.rejects(send(a, "kick", { target: b }), /음성방/);
  assert.equal(free(a), 400);
  assert.equal(m.nickname, "운영자 지정");
});

test("음성 강퇴는 연결만 종료하고, 서버 음소거는 만료 시 복구하며 기존 제재는 보존", async (t) => {
  const { store, consent, tick, free } = setup(t);
  consent(a);
  consent(b);
  const events = [];
  let allowed = false;
  const voice = {
    channelId: c,
    serverMute: false,
    async setMute(value) {
      this.serverMute = value;
      events.push(value);
    },
    async disconnect() {
      events.push("disconnect");
      this.channelId = null;
    },
  };
  const guild = {
    members: { me: { permissions: { has: () => false } }, fetch: async () => ({ voice }) },
    channels: {
      cache: new Map([
        [c, { id: c, type: 2, name: "회의실", permissionsFor: () => ({ has: () => allowed }) }],
      ]),
    },
    voiceStates: {
      cache: new Map([
        [a, { channelId: c }],
        [b, voice],
      ]),
    },
  };
  const client = { isReady: () => true, guilds: { cache: new Map([["g", guild]]) }, on() {}, once() {} };
  connectCivic(
    client,
    { discordGuildId: "g", origin: "https://example.org", bindings: { TNB_EVENT_CHANNELS: c } },
    store,
  );
  const send = (action, key) =>
    store.civicApi.run(a, {
      action,
      key,
      price: catalog.find((x) => x.key === key)?.price,
      requestId: randomUUID(),
      target: b,
    });
  await assert.rejects(send("buy", "mute"), /음소거/);
  await assert.rejects(send("use", "kick"), /이동/);
  assert.equal(free(a), 1000);
  allowed = true;
  await send("use", "mute");
  assert.deepEqual(events, [true]);
  tick(31000);
  await send("attendance");
  assert.deepEqual(events, [true, false]);
  tick(121000);
  await send("use", "mute");
  voice.channelId = null;
  tick(31000);
  await send("buy", "shield");
  assert.equal(voice.serverMute, true);
  voice.channelId = c;
  await send("buy", "shield");
  assert.equal(voice.serverMute, false);
  assert.deepEqual(events, [true, false, true, false]);
  tick(121000);
  voice.serverMute = true;
  const before = free(a);
  await assert.rejects(send("use", "mute"), /기존 제재/);
  assert.equal(free(a), before);
  assert.equal(voice.serverMute, true);
  tick(121000);
  await send("use", "kick");
  assert.deepEqual(events, [true, false, true, false, "disconnect"]);
});
test("청문회 소명, 질의, 반론 대기열에서 동의한 청중만 제한하고 발언자는 복구", (t) => {
  const { p, consent, use, tick, run } = setup(t);
  [a, b, c].forEach(consent);
  const muted = () =>
    p
      .view(a)
      .effects.filter((x) => x.key === "mute")
      .map((x) => x.target)
      .sort();
  use(a, "hearing", { channel: "event", audience: [a, b, c, d], title: "확인", content: "의견", target: b });
  assert.deepEqual(muted(), [b, c]);
  tick(61000);
  assert.deepEqual(muted(), [a, c]);
  tick(80000);
  assert.deepEqual(muted(), [b, c]);
  use(c, "rebut");
  run(a, "end");
  assert.deepEqual(muted(), [a, b]);
  run(e, "panic");
  assert.deepEqual(muted(), []);
});
test("역할·채널을 한 번만 생성하고 권한을 받은 뒤 나머지 시설을 구성", async (t) => {
  const { store } = setup(t);
  const { prepareShop } = await import("./src/discordShop.js");
  const { Collection } = await import("discord.js");
  let allowed = false;
  const createManager = () => {
    const cache = new Collection();
    return {
      cache,
      create: async (opts) => {
        const resource = { ...opts, id: randomUUID(), editable: true, permissions: { bitfield: 0n } };
        cache.set(resource.id, resource);
        return resource;
      },
    };
  };
  const guild = {
    id: a,
    members: { me: { id: b, permissions: { has: (perm) => perm === "ManageRoles" || allowed } } },
    roles: createManager(),
    channels: createManager(),
  };
  const env = { TNB_SETUP_SHOP: "1" };
  await prepareShop(guild, store.db, env);
  assert.equal(guild.roles.cache.size, 2);
  assert.equal(guild.channels.cache.size, 0);
  allowed = true;
  await prepareShop(guild, store.db, env);
  const restored = { TNB_SETUP_SHOP: "1" };
  await prepareShop(guild, store.db, restored);
  assert.deepEqual(restored, env);
  assert.equal(guild.roles.cache.size, 2);
  assert.equal(guild.channels.cache.size, 5);
  assert.equal(guild.channels.cache.get(env.TNB_VIP_CHANNEL).permissionOverwrites[2].id, env.TNB_VIP_ROLE);
});
test("독방·유배 복귀, 강제 전보·채널 작명, 역할·집무실 만료와 출입 통제", async (t) => {
  const { store, consent, tick, run, free } = setup(t);
  consent(a);
  consent(b);
  const channels = new Map(),
    roles = new Map(),
    members = new Map(),
    states = new Map();
  const room = (id, type = 2, parentId) => {
    const rules = new Map();
    const ch = {
      id,
      type,
      name: id,
      parentId,
      permissionsFor: () => ({ has: () => true }),
      permissionOverwrites: {
        cache: rules,
        edit: async (m) => rules.set(m.id, true),
        delete: async (m) => rules.delete(m.id),
      },
      setName: async (name) => {
        ch.name = name;
      },
      setUserLimit: async (n) => {
        ch.limit = n;
      },
      delete: async () => channels.delete(id),
    };
    channels.set(id, ch);
    return ch;
  };
  room(c);
  room(d);
  room("cell");
  room("exile");
  room("category", 4);
  const role = (id, name) => {
    const r = {
      id,
      name,
      editable: true,
      permissions: { bitfield: 0n },
      delete: async () => roles.delete(id),
    };
    roles.set(id, r);
    return r;
  };
  role("vip", "VIP");
  role("demote", "좌천");
  for (const id of [a, b]) {
    const cache = new Map();
    const voice = {
      id,
      channelId: c,
      async setChannel(dest) {
        this.channelId = dest.id;
      },
    };
    states.set(id, voice);
    members.set(id, {
      id,
      voice,
      displayName: id,
      roles: { cache, add: async (r) => cache.set(r.id, r), remove: async (key) => cache.delete(key) },
    });
  }
  const guild = {
    id: "g",
    members: { me: { permissions: { has: () => true } }, fetch: async (id) => members.get(id.user || id) },
    channels: { cache: channels, create: async (settings) => room("private", 2, settings.parent) },
    roles: { cache: roles, create: async (settings) => role(settings.name, settings.name) },
    voiceStates: { cache: states },
  };
  const client = {
    isReady: () => true,
    user: { id: "bot" },
    guilds: { cache: new Map([["g", guild]]) },
    on() {},
    once() {},
  };
  connectCivic(
    client,
    {
      discordGuildId: "g",
      origin: "https://example.org",
      bindings: {
        TNB_EVENT_CHANNELS: [c, d].join(","),
        TNB_CELL_CHANNEL: "cell",
        TNB_EXILE_CHANNEL: "exile",
        TNB_OFFICE_CATEGORY: "category",
        TNB_VIP_ROLE: "vip",
        TNB_DEMOTE_ROLE: "demote",
      },
    },
    store,
  );
  const send = async (key, extra = {}) => {
    const product = catalog.find((p) => p.key === key);
    run(e, "configure", key, { price: 1, seconds: product.seconds, cooldown: 0, limit: 10, delay: 1 });
    return store.civicApi.run(a, { action: "use", requestId: randomUUID(), key, price: 1, ...extra });
  };
  await send("cell", { target: b });
  assert.equal(states.get(b).channelId, "cell");
  tick(61000);
  await assert.rejects(send("exile", { target: b }), /같은 이벤트/);
  await send("office");
  assert.equal(states.get(b).channelId, c);
  await send("exile", { target: b });
  assert.equal(states.get(b).channelId, "exile");
  await send("door", { target: b });
  assert.ok(channels.get("private").permissionOverwrites.cache.has(b));
  await send("door", { target: b });
  assert.equal(channels.get("private").permissionOverwrites.cache.has(b), false);
  tick(301000);
  await send("limit", { content: "4" });
  assert.equal(channels.get("private").limit, 4);
  assert.equal(states.get(b).channelId, c);
  await send("move", { target: b, channel: d });
  assert.equal(states.get(b).channelId, d);
  await send("rename", { content: "회의" });
  assert.equal(channels.get(c).name, "회의");
  await send("vip");
  assert.ok(members.get(a).roles.cache.has("vip"));
  tick(2000);
  await send("demote", { target: b });
  assert.ok(members.get(b).roles.cache.has("demote"));
  await send("color", { content: "#123456" });
  await send("title", { content: "테스트" });
  assert.equal(roles.size, 4);
  tick(31 * day);
  await send("shield");
  assert.ok(!channels.has("private"));
  assert.equal(channels.get(c).name, c);
  assert.equal(roles.size, 2);
  assert.equal(members.get(a).roles.cache.has("vip"), false);
  assert.equal(members.get(b).roles.cache.has("demote"), false);
  assert.equal(free(a), 987);
});

test("기존 civic JSON을 원본 보관 후 한 번만 이관하고 재시작 후 예치금과 작업을 보존", async (t) => {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "tnb-civic-"));
  const path = join(dir, "legacy.sqlite");
  const clock = () => Date.UTC(2026, 11, 30, 4);
  let store = treasury(path, [], clock);
  t.after(() => {
    if (store.db.open) store.db.close();
    rmSync(dir, { recursive: true });
  });
  store.register({ id: a, name: "A" });
  store.portal.execute(a, { requestId: randomUUID(), action: "bid", key: "ceo", amount: 100 });
  const legacy = store.portal.load();
  delete legacy.version;
  legacy.log = Array.from({ length: 105 }, (_, i) => ({ id: "entry" + i, actor: a, key: "kick" }));
  legacy.effects = [{ id: "closed", end: 1 }, { id: "recover", end: 1, remote: true }];
  legacy.jobs = [{ id: "sent", sent: true }, { id: "waiting" }];
  legacy.polls = [{ id: "poll", result: "가결", voters: [a], cast: [], counts: [1, 0, 0] }];
  legacy.positions = [{ id: a, term: "first", end: 1 }, { id: a, term: "second", end: 2 }];
  const body = JSON.stringify(legacy);
  store.db.exec("DELETE FROM civic_backup_v1; DELETE FROM civic_bids");
  store.db.prepare("UPDATE civic_state SET body=?").run(body);
  const ledger = store.db.prepare("SELECT * FROM ledger ORDER BY seq").all();
  store.db.close();

  // A failed ledger audit must roll back both the migration and its version marker.
  const invalid = JSON.stringify({ ...legacy, bids: [] });
  const fixture = new Database(path);
  fixture.prepare("UPDATE civic_state SET body=?").run(invalid);
  assert.throws(() => treasury(path, [], clock), /경매 예치 불일치/);
  assert.equal(fixture.prepare("SELECT body FROM civic_state").get().body, invalid);
  assert.equal(fixture.prepare("SELECT COUNT(*) AS n FROM civic_log").get().n, 0);
  assert.equal(fixture.prepare("SELECT COUNT(*) AS n FROM civic_backup_v1").get().n, 0);
  fixture.prepare("UPDATE civic_state SET body=?").run(body);
  fixture.close();

  for (let pass = 0; pass < 2; pass++) {
    store = treasury(path, [], clock);
    assert.equal(store.db.prepare("SELECT body FROM civic_backup_v1").get().body, body);
    assert.deepEqual(store.db.prepare("SELECT * FROM ledger ORDER BY seq").all(), ledger);
    assert.equal(store.wallet(a).held, 100);
    assert.equal(store.wallet(a).ranking[0].total, 1000);
    const view = store.portal.view(a);
    assert.equal(view.log.length, 100);
    assert.equal(view.log[0].id, "entry104");
    assert.equal(view.polls[0].result, "가결");
    assert.equal(view.positions.length, 2);
    const pending = store.portal.tick();
    assert.deepEqual(pending.effects.map((x) => x.id), ["recover"]);
    assert.deepEqual(pending.jobs.map((x) => x.id), ["waiting"]);
    assert.equal(store.portal.get("log", "entry0").actor, a);
    store.audit();
    store.db.close();
  }
});
