import express from "express";
import dayjs from "dayjs";
import utc from "dayjs/plugin/utc.js";
import timezone from "dayjs/plugin/timezone.js";
import { getDb } from "../db.js";
import { formatDuration } from "../utils/formatDuration.js";

dayjs.extend(utc);
dayjs.extend(timezone);

// Both active and completed sessions count only whole seconds inside the selected window.
function voiceWindow(config, range, now = dayjs()) {
  const local = now.tz(config.timezone);
  const start = range === "total" ? null : range === "today"
    ? local.startOf("day").toISOString()
    : local.subtract(range === "week" ? 7 : 30, "day").toISOString();
  const guild = config.discordGuildId;
  const columns = "user_id, username, channel_id, channel_name, joined_at";
  const sql = `
    WITH spans AS (
      SELECT ${columns}, left_at, duration_seconds
      FROM voice_sessions
      WHERE guild_id = ? AND interrupted = 0 ${start ? "AND left_at > ?" : ""}
      UNION ALL
      SELECT ${columns}, ?, NULL FROM active_voice_sessions WHERE guild_id = ?
    ), timed AS (
      SELECT *, CASE WHEN duration_seconds IS NOT NULL AND joined_at >= ? THEN duration_seconds
        ELSE CAST(ROUND((julianday(left_at) - julianday(MAX(joined_at, ?))) * 86400000) AS INTEGER) / 1000
      END AS seconds FROM spans
    ), sessions AS (SELECT * FROM timed WHERE seconds >= ?) `;
  const params = [guild, ...(start ? [start] : []), now.toISOString(), guild, start || "", start || "",
    config.minStatDurationSeconds ?? 60];
  const db = getDb();
  return {
    all: (query, ...args) => db.prepare(sql + query).all(...params, ...args),
    total: () => db.prepare(sql + "SELECT COALESCE(SUM(seconds), 0) AS total FROM sessions").get(...params).total,
  };
}

function getDisplayName(row) {
  return row.display_name || row.username;
}

export function createVoiceStatsRouter(config) {
  const router = express.Router();

  router.get("/summary", (_req, res) => {
    const now = dayjs();
    const todayTotal = voiceWindow(config, "today", now).total();
    const week = voiceWindow(config, "week", now);
    const members = week.all(`
      SELECT s.username, ma.display_name, SUM(s.seconds) AS total
      FROM sessions s LEFT JOIN member_aliases ma ON ma.user_id = s.user_id
      GROUP BY s.user_id ORDER BY total DESC`);
    const weekTotal = members.reduce((sum, row) => sum + row.total, 0);
    const [channel] = week.all(`
      SELECT channel_name FROM sessions GROUP BY channel_id ORDER BY SUM(seconds) DESC LIMIT 1`);
    const activeSessionCount = getDb().prepare("SELECT COUNT(*) AS count FROM active_voice_sessions WHERE guild_id = ?")
      .get(config.discordGuildId).count;
    res.json({
      todayTotalSeconds: todayTotal,
      todayTotalLabel: formatDuration(todayTotal),
      weekTotalSeconds: weekTotal,
      weekTotalLabel: formatDuration(weekTotal),
      mostActiveMember: members.length ? getDisplayName(members[0]) : "기록 없음",
      mostOccupiedChannel: channel?.channel_name || "기록 없음",
      activeSessionCount,
      lastUpdatedAt: now.tz(config.timezone).format(),
    });
  });

  router.get("/ranking", (req, res) => {
    const range = ["today", "week", "month", "total"].includes(req.query.range) ? req.query.range : "today";
    const rows = voiceWindow(config, range).all(`
      , by_channel AS (
        SELECT user_id, username, channel_name, channel_id, SUM(seconds) AS duration, COUNT(*) AS visits
        FROM sessions GROUP BY user_id, channel_id
      ), ranked AS (
        SELECT *, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY duration DESC, channel_id) AS position,
          SUM(duration) OVER (PARTITION BY user_id) AS totalSeconds,
          SUM(visits) OVER (PARTITION BY user_id) AS sessionCount
        FROM by_channel
      )
      SELECT r.user_id AS userId, r.username, ma.display_name, r.totalSeconds, r.sessionCount,
        r.channel_name AS mainChannel, avs.user_id AS activeUserId
      FROM ranked r
      LEFT JOIN member_aliases ma ON ma.user_id = r.user_id
      LEFT JOIN active_voice_sessions avs ON avs.user_id = r.user_id AND avs.guild_id = ?
      WHERE r.position = 1 ORDER BY totalSeconds DESC, r.user_id LIMIT 50`, config.discordGuildId);

    res.json(rows.map((row, index) => ({
      rank: index + 1,
      userId: row.userId,
      username: row.username,
      displayName: getDisplayName(row),
      totalSeconds: row.totalSeconds,
      totalTimeLabel: formatDuration(row.totalSeconds),
      sessionCount: row.sessionCount,
      mainChannel: row.mainChannel,
      status: row.activeUserId ? "활동 중" : "기록됨",
    })));
  });

  router.get("/sessions/recent", (_req, res) => {
    const db = getDb();
    const rows = db.prepare(`
      SELECT vs.*, ma.display_name
      FROM voice_sessions vs
      LEFT JOIN member_aliases ma ON ma.user_id = vs.user_id
      WHERE vs.guild_id = ?
      ORDER BY vs.left_at DESC
      LIMIT 20
    `).all(config.discordGuildId);

    res.json(rows.map((row) => ({
      id: row.id,
      username: row.username,
      displayName: getDisplayName(row),
      channelName: row.channel_name,
      joinedAt: row.joined_at,
      leftAt: row.left_at,
      durationSeconds: row.duration_seconds,
      durationLabel: formatDuration(row.duration_seconds),
      interrupted: Boolean(row.interrupted),
    })));
  });

  router.get("/active", (_req, res) => {
    const db = getDb();
    const now = dayjs();
    const rows = db.prepare(`
      SELECT avs.*, ma.display_name
      FROM active_voice_sessions avs
      LEFT JOIN member_aliases ma ON ma.user_id = avs.user_id
      WHERE avs.guild_id = ?
      ORDER BY avs.joined_at ASC
    `).all(config.discordGuildId);

    res.json(rows.map((row) => {
      const currentDurationSeconds = Math.max(0, now.diff(dayjs(row.joined_at), "second"));
      return {
        username: row.username,
        displayName: getDisplayName(row),
        channelName: row.channel_name,
        joinedAt: row.joined_at,
        currentDurationSeconds,
        currentDurationLabel: formatDuration(currentDurationSeconds),
      };
    }));
  });

  router.get("/channels", (req, res) => {
    const range = ["today", "week", "month", "total"].includes(req.query.range) ? req.query.range : "week";
    const rows = voiceWindow(config, range).all(`
      SELECT channel_name AS channelName, SUM(seconds) AS totalSeconds, COUNT(*) AS sessionCount
      FROM sessions GROUP BY channel_id ORDER BY totalSeconds DESC, channel_id LIMIT 20`);
    res.json(rows.map((row) => ({ channelName: row.channelName, totalSeconds: row.totalSeconds, totalTimeLabel: formatDuration(row.totalSeconds), sessionCount: row.sessionCount })));
  });

  return router;
}
