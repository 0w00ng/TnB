import { setInterval } from "node:timers";
import { treasury, TreasuryError } from "./treasury.js";
import { treasuryRouter, guildMember } from "./routes/treasury.js";
import { treasuryBot } from "./treasuryBot.js";
import { connectCivic } from "./civicDiscord.js";

export function installTreasury(app, client, config) {
  const origin = process.env.TREASURY_ORIGIN;
  const clientId = process.env.DISCORD_CLIENT_ID;
  const clientSecret = process.env.DISCORD_CLIENT_SECRET;
  const unavailable = (_req, res) => res.status(503).json({ error: "작성기 전용 모드입니다." });
  const botLogin = process.env.TNB_BOT_LOGIN === "1";
  if (!origin || (!botLogin && (!clientId || !clientSecret))) return app.use("/api/treasury", unavailable);
  try {
    if (new URL(origin).origin !== origin || !/^(https:\/\/|http:\/\/localhost:)/.test(origin))
      throw new Error("Invalid TREASURY_ORIGIN");
    const settings = { ...config, origin, clientId, clientSecret, botLogin };
    const admins = (process.env.TREASURY_ADMIN_IDS || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (admins.some((id) => !/^\d{16,20}$/.test(id))) throw new Error("Invalid TREASURY_ADMIN_IDS");
    const available = [...admins];
    const store = treasury(
      config.storage || process.env.TREASURY_DB_PATH || config.sqliteDbPath + ".treasury.sqlite",
      available,
    );
    let running = false;
    let lastAudit = Date.now();
    async function maintain() {
      if (running || store.disabled) return;
      running = true;
      try {
        const eligible = [];
        for (const id of admins) {
          try {
            await guildMember(config, id);
            eligible.push(id);
          } catch (e) {
            if (!(e instanceof TreasuryError)) throw e;
          }
        }
        available.splice(0, available.length, ...eligible);
      } catch {
        // A Discord outage is not evidence that the moderators left.
        available.splice(0, available.length, ...admins);
        console.error("Treasury moderator verification unavailable");
      } finally {
        running = false;
      }
      try {
        // The initial audit runs in treasury(). Limit full scans on metered storage.
        if (!config.storage || Date.now() - lastAudit >= 3600000) {
          store.audit();
          lastAudit = Date.now();
        }
        store.sweep();
      } catch (e) {
        store.disabled = true;
        console.error("Treasury disabled", e.message);
      }
    }
    void maintain();
    setInterval(maintain, 60000).unref();
    connectCivic(client, settings, store);
    const router = treasuryRouter(store, settings);
    app.use("/api/treasury", (req, res, next) =>
      store.disabled ? unavailable(req, res) : router(req, res, next),
    );
    treasuryBot(client, settings, store);
    return store;
  } catch (e) {
    console.error("Treasury disabled", e.message);
    app.use("/api/treasury", unavailable);
  }
}
