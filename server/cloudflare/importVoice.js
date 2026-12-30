import { gunzipSync } from "node:zlib";
import { Buffer } from "node:buffer";

// Optional, private bootstrap data. Never accept a database upload via HTTP.
export function importVoice(db, guild, snapshot) {
  if (!snapshot) return;
  db.transaction(() => {
    const { sessions, aliases } = JSON.parse(gunzipSync(Buffer.from(snapshot, "base64")).toString());
    const insert = db.prepare(`
      INSERT INTO voice_sessions
        (guild_id,user_id,username,channel_id,channel_name,joined_at,left_at,duration_seconds,interrupted,created_at)
      SELECT ?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS
        (SELECT 1 FROM voice_sessions WHERE guild_id=? AND user_id=? AND joined_at=? AND channel_id=?)
    `);
    for (const row of sessions) {
      if (row.guild_id !== guild || !row.left_at) throw new Error("Invalid voice history");
      insert.run(
        guild,
        row.user_id,
        row.username,
        row.channel_id,
        row.channel_name,
        row.joined_at,
        row.left_at,
        row.duration_seconds,
        row.interrupted,
        row.created_at,
        guild,
        row.user_id,
        row.joined_at,
        row.channel_id,
      );
    }
    const alias = db.prepare(
      "INSERT OR IGNORE INTO member_aliases(user_id,display_name,updated_at) VALUES(?,?,?)",
    );
    for (const row of aliases) alias.run(row.user_id, row.display_name, row.updated_at);
  })();
}
