import express from "express";
import { createHash, randomBytes } from "node:crypto";
import { check, TreasuryError } from "../treasury.js";

const random = () => randomBytes(32).toString("hex");
const hash = (s) => createHash("sha256").update(s).digest("hex");
const cookie = (req, key) =>
  req.headers.cookie
    ?.split(/;\s*/)
    .find((v) => v.startsWith(key + "="))
    ?.slice(key.length + 1);
const api = "https://discord.com/api/v10";

async function discord(path, options) {
  const response = await fetch(api + path, { ...options, signal: AbortSignal.timeout(8000) });
  if (!response.ok) {
    if (response.status === 404 && (await response.json()).code === 10007)
      throw new TreasuryError("T&B 서버 멤버만 사용할 수 있습니다.");
    throw new Error("Discord unavailable");
  }
  return response.json();
}
export async function guildMember(config, id) {
  check(/^\d{16,20}$/.test(id));
  const m = await discord("/guilds/" + config.discordGuildId + "/members/" + id, {
    headers: { Authorization: "Bot " + config.discordBotToken },
  });
  check(!m.pending && !m.user.bot && m.user.id === id, "멤버 인증이 필요합니다.");
  return { id, name: m.nick || m.user.global_name || m.user.username };
}

export function issueLoginCode(db, member) {
  const code = randomBytes(18).toString("base64url");
  db.transaction(() => {
    db.prepare("DELETE FROM sessions WHERE member=? AND token LIKE 'code:%'").run(member);
    db.prepare("INSERT INTO sessions VALUES(?,?,?)").run("code:" + hash(code), member, Date.now() + 180000);
  })();
  return code;
}

export function treasuryRouter(store, config, verify = guildMember) {
  const router = express.Router();
  const { origin, clientId, clientSecret } = config;
  const redirect_uri = origin + "/api/treasury/callback";
  const options = {
    httpOnly: true,
    sameSite: "lax",
    secure: origin.startsWith("https:"),
    path: "/api/treasury",
  };
  const { db } = store;
  function session(res, member) {
    store.register(member);
    const sid = random();
    const ttl = 12 * 3600000;
    db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(hash(sid), member.id, Date.now() + ttl);
    res.cookie("treasury", sid, { ...options, maxAge: ttl });
  }
  router.use((_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  });
  router.get("/archive", (_req, res) => res.json(store.archive()));
  router.get("/methods", (_req, res) =>
    res.json({ bot: !!config.botLogin, oauth: !!(clientId && clientSecret) }),
  );
  if (config.botLogin) {
    router.post("/code", express.json({ limit: "1kb" }), async (req, res) => {
      check(req.headers.origin === origin && req.is("application/json"));
      const code = req.body?.code;
      check(typeof code === "string" && /^[\w-]{24}$/.test(code), "로그인 코드를 확인하세요.");
      const row = db
        .prepare("DELETE FROM sessions WHERE token=? AND expires>? RETURNING member")
        .get("code:" + hash(code), Date.now());
      check(row, "코드가 만료되었거나 이미 사용됐습니다. /로그인으로 다시 발급받으세요.");
      session(res, await verify(config, row.member));
      res.json({ ok: true });
    });
  }
  router.get("/login", (req, res) => {
    check(clientId && clientSecret, "디스코드에서 /로그인을 사용하세요.");
    const state = random();
    const contract = /^[a-f0-9-]{36}$/.test(req.query.contract) ? req.query.contract : "";
    res.cookie("oauth", state + "." + contract, { ...options, maxAge: 600000 });
    res.redirect(
      "https://discord.com/oauth2/authorize?" +
        new URLSearchParams({
          client_id: clientId,
          scope: "identify",
          response_type: "code",
          redirect_uri,
          state,
        }),
    );
  });
  router.get("/callback", async (req, res) => {
    const [state, contract] = (cookie(req, "oauth") || "").split(".");
    res.clearCookie("oauth", options);
    try {
      check(clientId && clientSecret && state && state === req.query.state && typeof req.query.code === "string");
      const token = await discord("/oauth2/token", {
        method: "POST",
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: "authorization_code",
          code: req.query.code,
          redirect_uri,
        }),
      });
      const user = await discord("/users/@me", {
        headers: { Authorization: "Bearer " + token.access_token },
      });
      session(res, await verify(config, user.id));
      res.redirect("/systems/treasury" + (contract ? "?contract=" + encodeURIComponent(contract) : ""));
    } catch {
      res.redirect("/systems/treasury?auth=failed");
    }
  });
  router.use(async (req, res, next) => {
    if (req.method !== "GET" && (req.headers.origin !== origin || !req.is("application/json")))
      return res.status(403).json({ error: "요청 출처를 확인하세요." });
    const token = hash(cookie(req, "treasury") || "");
    if (req.method === "POST" && req.path === "/logout") {
      db.prepare("DELETE FROM sessions WHERE token=?").run(token);
      res.clearCookie("treasury", options);
      return res.json({});
    }
    const session = db
      .prepare("SELECT member FROM sessions WHERE token=? AND expires>?")
      .get(token, Date.now());
    if (!session) return res.status(401).json({ error: "디스코드 로그인이 필요합니다." });
    req.member = session.member;
    await verify(config, req.member);
    next();
  });
  router.use(express.json({ limit: "1500kb" }));
  router.get("/civic", (req, res) => res.json(store.civicApi.view(req.member)));
  router.post("/civic", async (req, res) => res.json(await store.civicApi.run(req.member, req.body)));
  router.post("/notifications/read", (req, res) => {
    const { seq, all = false } = req.body || {};
    check(Number.isSafeInteger(seq) && seq > 0 && typeof all === "boolean");
    res.json(store.inbox.read(req.member, seq, all));
  });
  router.get("/wallet", (req, res) => {
    const { scope, before, contract } = req.query;
    if (scope !== undefined)
      check(["home", "open", "mine", "admin", "history", "ranking", "detail", "summary", "profile", "season", "notifications"].includes(scope));
    if (before !== undefined)
      check(typeof before === "string" && /^\d+$/.test(before) && Number.isSafeInteger(+before) && +before > 0);
    if (scope === "detail") check(typeof contract === "string" && contract.length <= 36);
    res.json(store.wallet(req.member, { scope, before, contract }));
  });
  router.get("/contracts", (req, res) => res.json(store.wallet(req.member).contracts));
  router.get("/contracts/:id/evidence/:index", (req, res) =>
    res.json(store.evidence(req.member, req.params.id, Number(req.params.index))),
  );
  router.post("/contracts", (req, res) =>
    res.json({ id: store.execute(req.member, { ...req.body, action: "create" }) }),
  );
  router.post("/contracts/:id/actions", (req, res) => {
    check(req.body?.action !== "create");
    res.json({ id: store.execute(req.member, { ...req.body, id: req.params.id }) });
  });
  router.use((e, _req, res, _next) => {
    if (e instanceof TreasuryError) return res.status(403).json({ error: e.message });
    console.error("Treasury API", e.code || e.name);
    res.status(503).json({ error: "멤버 인증 또는 계약 처리에 실패했습니다. 잠시 후 다시 시도하세요." });
  });
  return router;
}
