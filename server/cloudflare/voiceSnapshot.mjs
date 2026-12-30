import Database from "better-sqlite3";
import { gzipSync } from "node:zlib";

if (!process.argv[2] || process.stdout.isTTY)
  throw new Error("Pipe snapshot directly to Wrangler secret put");
const db = new Database(process.argv[2], { readonly: true, fileMustExist: true });
const snapshot = db.transaction(() => ({
  sessions: db.prepare("SELECT * FROM voice_sessions").all(),
  aliases: db.prepare("SELECT * FROM member_aliases").all(),
}))();
db.close();
if (new Set(snapshot.sessions.map((row) => row.guild_id)).size !== 1)
  throw new Error("Expected a single guild");
const payload = gzipSync(JSON.stringify(snapshot)).toString("base64");
if (payload.length > 5000) throw new Error("Voice history exceeds the bootstrap secret size");
process.stdout.write(payload);
