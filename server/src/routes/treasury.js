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
  router.use((_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  });
  router.get("/archive", (_req, res) => res.json(store.archive()));
  router.get("/login", (req, res) => {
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
      check(state && state === req.query.state && typeof req.query.code === "string");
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
      store.register(await verify(config, user.id));
      const sid = random();
      const ttl = 12 * 3600000;
      db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(hash(sid), user.id, Date.now() + ttl);
      res.cookie("treasury", sid, { ...options, maxAge: ttl });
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
  router.get("/wallet", (req, res) => res.json(store.wallet(req.member)));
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
