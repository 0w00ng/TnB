import { gzipSync } from "node:zlib";
import { Miniflare, Response, WebSocketPair } from "miniflare";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";

const guild = "111111111111111111",
  bot = "222222222222222222",
  a = "333333333333333333",
  b = "444444444444444444";
const origin = "https://tnb.example";
const user = (id) => ({ id, username: "member" + id[0], discriminator: "0", bot: id === bot });
const member = (id) => ({ user: user(id), roles: [], joined_at: new Date().toISOString() });
let socket,
  seq = 0;
const send = (t, d) => socket.send(JSON.stringify({ op: 0, t, d, s: ++seq }));
const commands = [];
let privateReply = false,
  loginCode;
async function discord(req) {
  const url = new URL(req.url),
    path = url.pathname.replace("/api/v10", "");
  if (url.hostname === "gateway.example") {
    const pair = new WebSocketPair();
    socket = pair[1];
    socket.accept();
    socket.addEventListener("message", ({ data }) => {
      const { op } = JSON.parse(data);
      if (op === 1) socket.send(JSON.stringify({ op: 11, d: null }));
      if (op !== 2) return;
      send("READY", {
        v: 10,
        user: user(bot),
        application: { id: bot, flags: 0 },
        guilds: [{ id: guild, unavailable: true }],
        session_id: "test",
        resume_gateway_url: "wss://gateway.example",
      });
      send("GUILD_CREATE", {
        id: guild,
        name: "test",
        owner_id: a,
        member_count: 3,
        roles: [{ id: guild, name: "@everyone", permissions: "1049600", position: 0 }],
        emojis: [],
        channels: ["555555555555555555", "666666666666666666"].map((id, i) => ({
          type: 2,
          id,
          name: "방" + i,
          permission_overwrites: [],
        })),
        members: [a, b, bot].map(member),
        voice_states: [],
        features: [],
        presences: [],
        threads: [],
        stickers: [],
      });
    });
    socket.send(JSON.stringify({ op: 10, d: { heartbeat_interval: 41000 } }));
    return new Response(null, { status: 101, webSocket: pair[0] });
  }
  if (path === "/gateway/bot")
    return Response.json({
      url: "wss://gateway.example",
      shards: 1,
      session_start_limit: { remaining: 999, total: 1000, reset_after: 86400000, max_concurrency: 1 },
    });
  if (path.startsWith("/interactions/")) {
    privateReply = (await req.json()).data.flags === 64;
    return new Response(null, { status: 204 });
  }
  if (path.startsWith("/webhooks/")) {
    const { content } = await req.json();
    loginCode = content.split("`")[1];
    return Response.json({
      id: "888888888888888888",
      channel_id: "555555555555555555",
      author: user(bot),
      content,
    });
  }
  if (path.endsWith("/commands")) {
    if (req.method === "GET") return Response.json([]);
    const cmd = await req.json();
    commands.push(cmd.name);
    return Response.json({
      ...cmd,
      id: String(commands.length),
      application_id: bot,
      guild_id: guild,
      version: "1",
    });
  }
  if (path === "/oauth2/token")
    return Response.json({ access_token: new URLSearchParams(await req.text()).get("code") });
  if (path === "/users/@me") return Response.json(user(req.headers.get("authorization").split(" ")[1]));
  if (path.includes("/members/")) return Response.json(member(path.split("/").at(-1)));
  console.error("unexpected", path);
  return new Response(null, { status: 404 });
}
const old = {
  guild_id: guild,
  user_id: a,
  username: "이전 이름",
  channel_id: "555555555555555555",
  channel_name: "이전 방",
  joined_at: "2026-01-01T00:00:00Z",
  left_at: "2026-01-01T00:02:00Z",
  duration_seconds: 120,
  interrupted: 0,
  created_at: "2026-01-01T00:02:00Z",
};
const history = gzipSync(
  JSON.stringify({
    sessions: [old, old],
    aliases: [{ user_id: a, display_name: "별칭", updated_at: old.created_at }],
  }),
).toString("base64");
const mf = new Miniflare({
  workers: [
    {
      name: "tnb",
      modules: [{ type: "ESModule", path: ".wrangler/out/worker.js" }],
      compatibilityDate: "2026-06-01",
      compatibilityFlags: ["nodejs_compat", "enable_nodejs_http_server_modules"],
      durableObjects: { PORTAL: { className: "Portal", useSQLite: true } },
      bindings: {
        VOICE_BOOTSTRAP: history,
        DISCORD_BOT_TOKEN: "test",
        TNB_BOT_LOGIN: "1",
        TNB_EVENT_CHANNELS: "555555555555555555,666666666666666666",
        TNB_SETUP_SHOP: "1",
        TREASURY_ADMIN_IDS: a,
        DISCORD_GUILD_ID: guild,
        DISCORD_CLIENT_ID: bot,
        DISCORD_CLIENT_SECRET: "test",
        TREASURY_ORIGIN: origin,
      },
      outboundService: discord,
    },
  ],
});
const api = (path, cookie = "", data) =>
  mf.dispatchFetch(origin + "/api/" + path, {
    redirect: "manual",
    headers: { origin, cookie, "content-type": "application/json" },
    method: data ? "POST" : "GET",
    body: JSON.stringify(data),
  });
const json = async (...args) => {
  const r = await api(...args);
  const v = await r.json();
  assert.equal(r.status, 200, JSON.stringify(v));
  return v;
};
async function login(id) {
  const r = await api("treasury/login");
  const state = new URL(r.headers.get("location")).searchParams.get("state");
  const auth = await api(
    "treasury/callback?state=" + state + "&code=" + id,
    r.headers.get("set-cookie").split(";")[0],
  );
  assert.equal(auth.headers.get("location"), "/systems/treasury");
  return auth.headers
    .getSetCookie()
    .find((c) => c.startsWith("treasury="))
    .split(";")[0];
}
try {
  assert.equal((await json("health")).treasury, true);
  assert.equal((await api("treasury/wallet")).status, 401);
  const recent = await json("voice/sessions/recent");
  assert.equal(recent.length, 1);
  assert.equal(recent[0].displayName, "별칭");
  const stream = await api("voice/events");
  const reader = stream.body.getReader();
  assert.match(new TextDecoder().decode((await reader.read()).value), /event: connected/);
  const first = await login(a),
    second = await login(b);
  const wallet = (who) => json("treasury/wallet", who);
  assert.equal((await wallet(await login(a))).free, 1000);
  const { id } = await json("treasury/contracts", first, {
    requestId: crypto.randomUUID(),
    kind: "bet",
    game: "롤",
    rounds: 1,
    count: 2,
    title: "내기",
    rule: "승리",
    amount: 100,
    close: Date.now() + 60000,
    due: Date.now() + 120000,
  });
  const act = async (who, action, extra = {}) => {
    const { version } = (await wallet(who)).contracts.find((c) => c.id === id);
    const data = { action, version, requestId: crypto.randomUUID(), index: 0, note: "확인", ...extra };
    const path = "treasury/contracts/" + id + "/actions";
    await Promise.all([json(path, who, data), json(path, who, data)]);
  };
  await act(second, "join", { role: "payer" });
  await act(second, "submit", { ranks: { [a]: 1, [b]: 2 } });
  await act(first, "confirm");
  assert.equal((await wallet(first)).free, 1100);
  assert.equal((await wallet(first)).admin, true);
  assert.equal((await wallet(second)).admin, false);
  assert.equal((await wallet(second)).free, 900);
  for (const scope of ["home", "open", "history", "summary", "admin", "ranking", "mine", "detail", "season", "profile", "notifications"]) {
    const page = await json("treasury/wallet?scope=" + scope + "&contract=" + id, first);
    assert.equal(page.free, 1100);
    assert.equal(page.contracts.length, ["ranking", "mine", "detail"].includes(scope) ? 1 : 0);
  }
  const results = await json("treasury/wallet?scope=ranking", first);
  assert.equal(results.matches.opponents[0].net, 100);
  assert.equal(results.matches.opponents[0].id, b);
  assert.deepEqual((await json("treasury/wallet?scope=season", second)).season.club, {});
  assert.ok(Array.isArray((await json("treasury/wallet?scope=home", first)).today.leaders));
  const inbox = await json("treasury/wallet?scope=notifications", first);
  assert.ok(inbox.unread > 0);
  assert.equal((await json("treasury/notifications/read", first, { seq: inbox.notices[0].seq, all: true })).unread, 0);
  assert.ok((await json("treasury/wallet?scope=notifications", second)).unread > 0);
  assert.equal((await json("treasury/wallet?scope=profile", first)).profile.record.wins, 1);
  assert.equal((await json("treasury/wallet?scope=admin", first)).operations.issued, 2000);
  assert.equal((await json("treasury/wallet?scope=admin", second)).operations, undefined);
  console.log("OAuth, membership, concurrent settlement, dashboard and notifications OK");
  for (let i = 0; i < 100 && commands.length < 28; i++) await wait(50);
  assert.ok((await json("health")).discord);
  assert.equal(new Set(commands).size, 28);
  assert.ok(commands.includes("로그인"));
  send("INTERACTION_CREATE", {
    type: 2,
    id: "999999999999999999",
    application_id: bot,
    guild_id: guild,
    channel_id: "555555555555555555",
    member: member(a),
    app_permissions: "0",
    authorizing_integration_owners: { 0: guild },
    context: 0,
    channel: { id: "555555555555555555", type: 2, guild_id: guild },
    token: "test",
    version: 1,
    data: { name: "로그인", type: 1, id: "777777777777777777" },
    locale: "ko",
    entitlements: [],
  });
  for (let i = 0; i < 60 && !loginCode; i++) await wait(50);
  assert.ok(privateReply && loginCode);
  const requests = await Promise.all([1, 2].map(() => api("treasury/code", "", { code: loginCode })));
  assert.deepEqual(requests.map((r) => r.status).sort(), [200, 403]);
  assert.equal(
    (
      await wallet(
        requests
          .find((r) => r.ok)
          .headers.get("set-cookie")
          .split(";")[0],
      )
    ).free,
    1100,
  );
  assert.ok(commands.includes("내기"));
  const shop = await json("treasury/civic", first);
  assert.equal(shop.channels.length, 2);
  assert.match(shop.catalog.find((p) => p.key === "mute").blocked, /음소거/);
  const voice = async (channel_id, name) => {
    send("VOICE_STATE_UPDATE", {
      guild_id: guild,
      user_id: a,
      member: member(a),
      channel_id,
      session_id: "voice",
      mute: false,
      deaf: false,
      self_mute: false,
      self_deaf: false,
    });
    for (let i = 0; i < 30; i++) {
      const rows = await json("voice/active");
      if (rows.length === (name ? 1 : 0) && rows[0]?.channelName === name) return;
      await wait(50);
    }
    assert.fail("Voice transition missing: " + name);
  };
  await voice("555555555555555555", "방0");
  assert.match(new TextDecoder().decode((await reader.read()).value), /voice-ledger-update/);
  await reader.cancel();
  await voice("666666666666666666", "방1");
  await voice(null);
  assert.equal((await json("voice/sessions/recent")).length, 3);
  assert.equal((await json("voice/summary")).activeSessionCount, 0);
  for (const route of ["ranking", "channels", "sessions/recent"])
    assert.ok(Array.isArray(await json("voice/" + route)));
  console.log("28 commands, single-use login, civic, voice join/move/leave, SSE and statistics OK");
} finally {
  await mf.dispose();
}
