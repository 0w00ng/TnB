import { importVoice } from "./importVoice.js";
import { DurableObject } from "cloudflare:workers";
import { handleAsNodeRequest } from "cloudflare:node";
import { createApp } from "../src/app.js";
import { initializeDatabase, interruptActiveSessions } from "../src/db.js";
import { createDiscordClient } from "../src/discordClient.js";

const portal = (env) => env.PORTAL.getByName("tnb");
export default {
  fetch(request, env) {
    if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_GUILD_ID) return new Response(null, { status: 503 });
    const path = new URL(request.url).pathname;
    if (!/^\/api\/(health$|voice\/|treasury\/)/.test(path)) return new Response(null, { status: 404 });
    return portal(env).fetch(request);
  },
  async scheduled(_, env) {
    if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_GUILD_ID) return;
    await portal(env).wake();
  },
};

export class Portal extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    if (!env.DISCORD_GUILD_ID || !env.DISCORD_BOT_TOKEN) throw new Error("Discord configuration missing");
    const config = {
      discordBotToken: env.DISCORD_BOT_TOKEN,
      discordGuildId: env.DISCORD_GUILD_ID,
      allowedOrigins: [env.TREASURY_ORIGIN].filter(Boolean),
      storage: ctx.storage,
      bindings: env,
      timezone: "Asia/Seoul",
      minStatDurationSeconds: 60,
    };
    const db = initializeDatabase(ctx.storage);
    importVoice(db, config.discordGuildId, env.VOICE_BOOTSTRAP);
    const verifiedMs = typeof TNB_VOICE_VERIFIED_MS === "number" ? TNB_VOICE_VERIFIED_MS : undefined;
    interruptActiveSessions(undefined, verifiedMs);
    this.client = createDiscordClient(config);
    this.client.rest.options.makeRequest = (url, init) => fetch(url, init);
    this.app = createApp(this.client, config);
    this.server = this.app.listen(4000);

    this.nextLogin = 0;
  }
  async wake() {
    // discord.js handles normal reconnects. Recover a stuck client on the next cron tick.
    if (this.client.isReady()) {
      this.disconnectedAt = null;
      return;
    }
    this.disconnectedAt ??= Date.now();
    if (this.connecting && Date.now() - this.disconnectedAt > 120000)
      this.ctx.abort("Discord gateway stalled");
    if (!this.connecting && Date.now() >= this.nextLogin) {
      this.nextLogin = Date.now() + 60000;
      this.connecting = this.client.login(this.env.DISCORD_BOT_TOKEN).catch(() => {
        console.error("Discord connection failed");
        this.connecting = null;
        this.disconnectedAt = null;
      });
      this.ctx.waitUntil(this.connecting);
    }
  }
  async fetch(request) {
    await this.wake();
    if (new URL(request.url).pathname === "/api/health") {
      return Response.json({
        ok: true,
        discord: this.client.isReady(),
        treasury: !!this.app.locals.treasury && !this.app.locals.treasury.disabled,
      });
    }
    return handleAsNodeRequest(4000, request);
  }
}
