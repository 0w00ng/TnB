import express from "express";
import cors from "cors";
import { createVoiceStatsRouter } from "./routes/voiceStats.js";
import { handleVoiceLedgerEvents } from "./voiceEvents.js";
import { installTreasury } from "./installTreasury.js";

function isAllowedOrigin(origin, allowedOrigins) {
  if (!origin) {
    return true;
  }

  if (allowedOrigins.includes(origin)) {
    return true;
  }

  try {
    const url = new URL(origin);
    return (
      url.protocol === "https:" &&
      (url.hostname === "vercel.app" || url.hostname.endsWith(".vercel.app"))
    );
  } catch {
    return false;
  }
}

export function createApp(client, config) {
  const app = express();
  app.locals.treasury = installTreasury(app, client, config);

  app.use(
    cors({
      origin(origin, callback) {
        const developmentOrigins = new Set([
          ...config.allowedOrigins,
          "http://localhost:5173",
          "http://127.0.0.1:5173",
        ]);

        if (isAllowedOrigin(origin, [...developmentOrigins])) {
          callback(null, true);
          return;
        }

        callback(null, false);
      },
    }),
  );
  app.use(express.json());

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      service: "T&B Voice Presence Ledger API",
    });
  });

  app.get("/api/voice/events", handleVoiceLedgerEvents);
  app.use("/api/voice", createVoiceStatsRouter(config));

  app.use((error, _req, res, _next) => {
    console.error(error.message);
    res.status(500).json({ error: "Internal server error" });
  });

  return app;
}
