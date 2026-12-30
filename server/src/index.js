import { createApp } from "./app.js";
import dayjs from "dayjs";
import { loadConfig } from "./config.js";
import { initializeDatabase, interruptActiveSessions } from "./db.js";
import { createDiscordClient } from "./discordClient.js";

async function main() {
  let config;

  try {
    config = loadConfig();
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }

  initializeDatabase(config.sqliteDbPath);
  const interruptedCount = interruptActiveSessions(dayjs().toISOString());

  if (interruptedCount > 0) {
    console.log(`Closed ${interruptedCount} interrupted voice session(s).`);
  }

  const client = createDiscordClient(config);
  const app = createApp(client, config);
  app.listen(config.apiPort, () => {
    console.log(`Voice Ledger API listening on http://localhost:${config.apiPort}`);
  });

  await client.login(config.discordBotToken);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
