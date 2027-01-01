// Notifications share the transaction that committed the underlying event.
export function notifications(db, clock) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS member_notices (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, member TEXT NOT NULL, event TEXT NOT NULL,
      kind TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL,
      ref TEXT NOT NULL, at INTEGER NOT NULL, seen INTEGER NOT NULL DEFAULT 0,
      UNIQUE(member, event)
    );
    CREATE INDEX IF NOT EXISTS notice_list ON member_notices(member, seq);
    CREATE INDEX IF NOT EXISTS notice_unread ON member_notices(member) WHERE seen=0;
  `);
  const insert = db.prepare(`
    INSERT INTO member_notices(member,event,kind,title,detail,ref,at)
    VALUES(?,?,?,?,?,?,?) ON CONFLICT(member,event) DO NOTHING
  `);
  function send(ids, event, kind, title, detail, ref) {
    const now = clock();
    for (const id of new Set(ids)) insert.run(id, event, kind, title, detail, ref, now);
  }
  function contract(c, previous) {
    const people = c.people.map((p) => p.id);
    const alert = (ids, key, title) => send(ids, c.id + "/" + key, "contract", title, c.title, c.id);
    if (c.state === "open" && c.roster && c.version === 1)
      alert(c.roster.filter((id) => id !== c.owner), "invite", "게임 내기 초대");
    if (c.state === "open" && c.target) alert([c.target], "invite", "새 계약 제안");
    if (c.state === "cancelled") {
      if (c.target) people.push(c.target);
      if (c.roster) people.push(...c.roster);
      alert(people, "closed", c.reason === "모집 만료" ? "모집 마감 · 계약 만료" : "계약 취소 · " + c.reason);
    }
    if (c.state === "running" && previous.state !== c.state) alert(people, "start", "모집 마감 · 계약 시작");
    c.units.forEach((u, i) => {
      if (u.state === previous.units[i]?.state || u.state === "pending") return;
      const parties = c.people.filter((p) => p.role === "payer" || p.id === u.worker).map((p) => p.id);
      const suffix = c.units.length > 1 ? " · " + (i + 1) + "번" : "";
      if (u.state === "confirm") {
        alert(parties.filter((id) => !u.votes.includes(id)), "confirm" + i, "결과 확인 요청" + suffix);
      } else if (u.state === "review") {
        alert(parties, "review" + i, "분쟁 검토 시작" + suffix);
      } else if (u.state === "paid" || u.state === "refunded") {
        alert(parties, "settled" + i, (u.state === "paid" ? "정산 완료" : "예치금 반환") + suffix);
      }
    });
  }
  const unread = (id) => db.prepare("SELECT COUNT(*) AS n FROM member_notices WHERE member=? AND seen=0").get(id).n;
  function list(id, before) {
    const rows = db.prepare(`
      SELECT seq,kind,title,detail,ref,at,seen FROM member_notices
      WHERE member=? AND seq<? ORDER BY seq DESC LIMIT 26
    `).all(id, Number(before) || Number.MAX_SAFE_INTEGER);
    const notices = rows.slice(0, 25);
    return { notices, next: rows.length > notices.length ? notices.at(-1).seq : undefined };
  }
  function read(id, seq, all) {
    // A new notification arriving after the user opened the inbox must stay unread.
    db.prepare(`UPDATE member_notices SET seen=1 WHERE member=? AND seen=0 AND seq ${all ? "<=" : "="} ?`)
      .run(id, seq);
    return { unread: unread(id) };
  }
  return { send, contract, unread, list, read };
}
