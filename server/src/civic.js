import { activityRates } from "./activity.js";
import { civicStore } from "./civicStore.js";
import { randomUUID, createHash } from "node:crypto";
import { catalog } from "./catalog.js";
import { check } from "./treasury.js";
const day = 86400000,
  kst = 32400000;
const date = (t) => Math.floor((t + kst) / day);
const upcoming = (t) => (date(t) + 7 - ((date(t) + 3) % 7)) * day - kst;
const text = (x, max = 300) => {
  check(typeof x === "string" && x.trim() && x.length <= max, "내용을 확인하세요.");
  return x.trim();
};
const num = (x, min, max) => {
  check(Number.isSafeInteger(x) && x >= min && x <= max, "숫자 범위를 확인하세요.");
  return x;
};
const snapshot = (s) => catalog.map((p) => ({ ...p, ...s.settings[p.key] }));
const current = (s, id) => s.positions.find((x) => x.id === id && !x.end);
const active = (s, id, keys) => s.effects.find((x) => x.target === id && !x.end && keys.includes(x.key));
const attacks = catalog.filter((p) => p.group === "공격권").map((p) => p.key);
const roles = catalog.filter((p) => p.group === "기간제직책").map((p) => p.key);
const events = ["solo", "speech", "filibuster", "martial", "hearing"];
const voterKey = (p, id) =>
  createHash("sha256")
    .update(p.id + ":" + id)
    .digest("hex");
const stop = (x, t) => {
  x.end ??= t;
};
const makePoll = (x, voters, options = []) => {
  const labels = options.length ? [...options, "기권"] : ["찬성", "반대", "기권"];
  return {
    ...x,
    voters,
    labels,
    multiple: !!options.length,
    counts: labels.map(() => 0),
    cast: [],
    result: null,
  };
};
function finish(s, e, t) {
  stop(e, t);
  for (const x of s.effects.filter((x) => x.event === e.id)) stop(x, t);
  const next = e.queue.shift();
  if (next && !e.abort)
    s.events.push({
      ...next,
      entry: next.entry ?? e.entry ?? e.id,
      id: randomUUID(),
      members: e.members,
      channel: e.channel,
      queue: e.queue,
      start: t,
      until: t + next.seconds * 1000,
      exit: [],
      floor: next.actor,
    });
}
function notice(s, title, body, t, entry) {
  s.jobs.push({ id: randomUUID(), key: "notice", title, body, created: t, entry });
}
function decide(s, p, t) {
  const [yes, no] = p.counts,
    im = p.key === "impeach";
  const ok =
    p.cast.length * 2 > p.voters.length &&
    (p.multiple
      ? Math.max(...p.counts.slice(0, -1)) > 0
      : im
        ? yes > 0 && yes * 3 >= 2 * (yes + no)
        : yes > no);
  p.result = ok ? (p.key === "bill" ? "승인 대기" : "가결") : "부결";
  if (p.multiple && ok)
    p.winners = p.labels.slice(0, -1).filter((_, i) => p.counts[i] === Math.max(...p.counts.slice(0, -1)));
  if (im || p.key === "early") {
    const office = current(s, p.target);
    if (ok && office && office.term === p.term) {
      stop(office, t);
      s.bids.find((b) => b.key === office.key).until = t + day;
      if (im) s.ban[office.key + p.target] = t + 3 * day;
    }
    if (!ok && im) s.ban["petition" + p.target] = t + 3 * day;
  }
  notice(
    s,
    "중앙선거관리위원회 · " + p.result,
    p.title + "\n" + p.labels.map((x, i) => x + " " + p.counts[i] + "표").join(" · "),
    t,
  );
}
export function civic({ db, move, admins, clock, inbox }) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS civic_state(id INTEGER PRIMARY KEY CHECK(id=1),body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS civic_requests(id TEXT PRIMARY KEY,actor TEXT,digest TEXT);
 CREATE TABLE IF NOT EXISTS civic_rewards(member TEXT,day INTEGER,kind TEXT,units INTEGER,PRIMARY KEY(member,day,kind));
 CREATE TABLE IF NOT EXISTS civic_active(member TEXT PRIMARY KEY,seen INTEGER NOT NULL);
 `);
  db.prepare("INSERT OR IGNORE INTO civic_state VALUES(1,?)").run(
    JSON.stringify({
      settings: {},
      inventory: [],
      consent: [],
      effects: [],
      log: [],
      polls: [],
      positions: [],
      bids: [],
      spent: {},
      ban: {},
      cool: {},
      invitations: [],
      jobs: [],
      events: [],
      requests: [],
      targetDelay: 120,
    }),
  );
  const { load, update, lookup, get, history, log, failed } = civicStore(db, clock);
  const seen = (id) => db.prepare("INSERT OR REPLACE INTO civic_active VALUES(?,?)").run(id, clock());
  const names = () =>
    Object.fromEntries(
      db
        .prepare("SELECT id,name FROM members")
        .all()
        .map((x) => [x.id, x.name]),
    );
  const people = (t) =>
    db
      .prepare("SELECT member FROM civic_active WHERE seen>=?")
      .all(t - 30 * day)
      .map((x) => x.member);
  function reward(id, kind, d, n) {
    const prior =
      db.prepare("SELECT units FROM civic_rewards WHERE member=? AND day=? AND kind=?").get(id, d, kind)
        ?.units || 0;
    if (n <= prior) return false;
    db.prepare("INSERT OR REPLACE INTO civic_rewards VALUES(?,?,?,?)").run(id, d, kind, n);
    move("mint", "issue", id, "free", (n - prior) * activityRates[kind], null, kind, "system");
    return true;
  }
  const voice = db.transaction((source, guild) => {
    const t = clock(),
      d = date(t);
    for (const i of [d - 1, d]) {
      const from = i * day - kst,
        to = Math.min(from + day, t),
        end = new Date(to).toISOString();
      const spans = source
        .prepare(
          `SELECT user_id,joined_at,left_at FROM voice_sessions WHERE guild_id=? AND interrupted=0 AND left_at>? AND joined_at<?
       UNION ALL SELECT user_id,joined_at,? FROM active_voice_sessions WHERE guild_id=? AND joined_at<? ORDER BY joined_at`,
        )
        .all(guild, new Date(from).toISOString(), end, end, guild, end);
      const totals = new Map();
      for (const row of spans) {
        const a = totals.get(row.user_id) || { ms: 0, last: from };
        const until = Math.min(to, Date.parse(row.left_at));
        a.ms += Math.max(0, until - Math.max(a.last, Date.parse(row.joined_at)));
        a.last = Math.max(a.last, until);
        totals.set(row.user_id, a);
      }
      for (const [id, a] of totals)
        if (db.prepare("SELECT 1 FROM members WHERE id=?").get(id))
          reward(id, "음성 활동", i, Math.min(5, Math.floor(a.ms / 3600000)));
    }
  }).immediate;
  function release(b) {
    if (b.id) move(b.id, "auction", b.id, "free", b.amount, null, "입찰 반환", "system");
    b.id = null;
    b.amount = 0;
  }
  function openPoll(s, poll) {
    s.polls.push(poll);
    inbox.send(poll.voters, "poll/" + poll.id, "poll", "새 투표", poll.title, poll.id);
  }
  function advance(s, t) {
    for (const x of [...s.positions, ...s.effects]) if (!x.end && x.until && x.until <= t) stop(x, t);
    for (const e of s.events) {
      if (e.end) continue;
      if (e.until <= t) {
        finish(s, e, t);
        continue;
      }
      if (e.key === "hearing") {
        const f = (t - e.start) / (e.until - e.start);
        e.phase = f < 0.2 ? "사건 설명" : f < 0.45 ? "대상자 소명" : f < 0.75 ? "질의응답" : "최종 투표";
        if (!(e.floorUntil > t)) e.floor = f >= 0.2 && f < 0.45 ? e.target : e.actor;
        if (f >= 0.75 && !s.polls.some((x) => x.id === e.id))
          openPoll(s,
            makePoll(
              {
                id: e.id,
                key: e.key,
                title: e.title,
                content: e.content,
                actor: e.actor,
                start: t,
                until: e.until,
              },
              [...e.members],
            ),
          );
      }
    }
    for (const p of s.polls) {
      if (p.result || p.until > t) continue;
      decide(s, p, t);
      inbox.send([...p.voters, p.actor], "result/" + p.id, "poll", "투표 종료 · " + p.result, p.title, p.id);
    }
    for (const p of snapshot(s).filter((x) => roles.includes(x.key))) {
      const b = s.bids.find((x) => x.key === p.key);
      if (!b) {
        s.bids.push({ key: p.key, amount: 0, until: upcoming(t) });
        continue;
      }
      if (b.until > t) continue;
      const holder = s.positions.find((x) => x.key === p.key && !x.end);
      if (holder) {
        b.until = holder.until;
        continue;
      }
      if (b.id) {
        if (current(s, b.id) || s.ban[b.key + b.id] > t) release(b);
        else {
          move(b.id, "auction", "mint", "burn", b.amount, null, "직책 낙찰 소각", b.id);
          const until = t + p.seconds * 1000;
          const term = randomUUID();
          inbox.send([b.id], "office/" + term, "office", "직책 낙찰", p.name + " · " + b.amount + " TBC", p.key);
          s.positions.push({ id: b.id, key: b.key, term, start: t, until, amount: b.amount });
          notice(s, "인사위원회 · 임명장", names()[b.id] + " 님을 " + p.name + " 직책에 임명합니다.", t);
          Object.assign(b, { id: null, amount: 0, until });
          continue;
        }
      }
      b.until = upcoming(t);
    }
  }
  function pay(s, id, p, t, use) {
    const job = current(s, id);
    const daily = {
      ceo: [2, ...attacks, "shield", "reflect", "escape", "wall", "reset", "immune"],
      hr: [2, "nick"],
      security: [3, "move"],
      legal: [1, "pardon"],
      speaker: [100, "hearing", "speech", "solo"],
    }[job?.key];
    const quota = job?.term + ":" + date(t);
    if (use && daily?.includes(p.key) && (s.spent[quota] || 0) < daily[0]) {
      s.spent[quota] = (s.spent[quota] || 0) + 1;
      return { paid: 0, quota };
    }
    const i = s.inventory.findIndex((x) => x.id === id && x.key === p.key);
    if (use && i >= 0) return s.inventory.splice(i, 1)[0];
    move(id, "free", "mint", "burn", p.price, null, p.name + " 소각", id);
    return { paid: p.price, id, key: p.key };
  }
  function act(s, t, id, b) {
    const n = names(),
      admin = admins.includes(id);
    check(Object.hasOwn(n, id));
    const items = snapshot(s),
      p = items.find((x) => x.key === b.key),
      target = b.target,
      k = b.key;
    const member = () =>
      check(
        typeof target === "string" && Object.hasOwn(n, target) && target !== id,
        "다른 멤버를 선택하세요.",
      );
    const poll = lookup(s, "polls", b.ref),
      event = s.events.find((x) => !x.end && x.members.includes(id));
    if (b.action === "attendance")
      return check(reward(id, "출석", date(t), 1), "오늘은 이미 출석했습니다.");
    if (b.action === "consent" || b.action === "panic") {
      const all = b.action === "panic";
      if (all) check(admin);
      else if (b.enabled === true) {
        if (!s.consent.includes(id)) s.consent.push(id);
        return;
      }
      s.consent = all ? [] : s.consent.filter((x) => x !== id);
      for (const e of s.events.filter((x) => !x.end)) {
        e.members = e.members.filter((m) => m !== id);
        e.queue = e.queue.filter((m) => m.actor !== id);
        if (all || e.actor === id || e.target === id) {
          e.abort = true;
          finish(s, e, t);
        }
      }
      for (const x of s.effects) if (all || x.target === id || x.actor === id) stop(x, t);
      return;
    }
    if (b.action === "configure") {
      check(admin && p);
      const max =
        {
          mute: 300,
          solo: 300,
          extend: 300,
          order: 300,
          rebut: 300,
          exile: 300,
          martial: 300,
          hearing: 300,
          speech: 300,
          filibuster: 300,
        }[k] || 31536000;
      s.settings[k] = {
        price: k === "lift" ? 0 : num(b.price, roles.includes(k) ? 1 : 0, 1000000),
        seconds: num(b.seconds, p.seconds ? 1 : 0, max),
        cooldown: num(b.cooldown, 0, 604800),
        limit: num(b.limit, 1, 100),
      };
      s.targetDelay = num(b.delay, 1, 86400);
      return;
    }
    if (b.action === "bid") {
      const lot = s.bids.find((x) => x.key === k);
      check(
        p && lot && !current(s, id) && !s.bids.some((x) => x.id === id && x !== lot) && !(s.ban[k + id] > t),
        "겸직·중복 입찰 또는 출마 제한입니다.",
      );
      num(b.amount, Math.max(p.price, lot.amount + 1), 100000000);
      release(lot);
      move(id, "free", id, "auction", b.amount, null, "입찰 예치", id);
      Object.assign(lot, { amount: b.amount, id });
      return;
    }
    if (b.action === "vote") {
      check(
        poll && !poll.result && poll.until > t && poll.voters.includes(id),
        "투표 자격이나 기한을 확인하세요.",
      );
      const hash = voterKey(poll, id),
        choices = b.choices;
      check(!poll.cast.includes(hash), "이미 투표했습니다.");
      check(Array.isArray(choices) && choices.length && new Set(choices).size === choices.length);
      check(choices.length === 1 || (poll.multiple && !choices.includes(poll.labels.length - 1)));
      for (const choice of choices) poll.counts[num(choice, 0, poll.labels.length - 1)]++;
      poll.cast.push(hash);
      return;
    }
    if (b.action === "approve") {
      check(admin);
      const x = poll || s.requests.find((x) => x.id === b.ref);
      check(x?.result === "승인 대기");
      x.result = b.approve === true ? "승인" : "반려";
      x.reviewer = id;
      return;
    }
    if (b.action === "accept") {
      const invite = s.invitations.find(
        (x) => x.id === b.ref && !x.accepted && x.target === id && x.event === event?.id,
      );
      check(invite && event?.key === "hearing" && event.until - t > 30000);
      invite.accepted = t;
      event.floor = id;
      event.floorUntil = t + 30000;
      return;
    }
    if (b.action === "floor") {
      check(event?.actor === id && event.key === "martial" && event.members.includes(target));
      event.floor = target;
      return;
    }
    if (b.action === "end" || k === "lift") {
      check(event && (!k || event.key === "martial"));
      if (event.actor === id && b.action === "end") finish(s, event, t);
      else {
        check(["martial", "filibuster", "speech"].includes(event.key) && !event.exit.includes(id));
        event.exit.push(id);
        if (event.exit.length * 2 > event.members.length) finish(s, event, t);
      }
      return;
    }
    check(p && !roles.includes(k));
    check(b.price === p.price, "가격이 변경되었습니다. 다시 확인하세요.");
    if (b.action === "buy") {
      check(
        s.inventory.filter((x) => x.id === id && x.key === k).length < p.limit,
        "보유 한도를 초과했습니다.",
      );
      s.inventory.push(pay(s, id, p, t, false));
      return;
    }
    check(b.action === "use" && !(s.cool[id + k] > t), "재사용 대기 중입니다.");
    const payment = pay(s, id, p, t, true);
    const entry = {
      id: randomUUID(),
      requestId: b.requestId,
      actor: id,
      key: k,
      at: t,
      target: null,
      payment,
    };
    const until = p.seconds ? t + p.seconds * 1000 : null;
    const effect = (key, to, extra = {}) => {
      check(!active(s, to, [key]), "이미 적용 중입니다.");
      const x = { id: randomUUID(), actor: id, target: to, key, until, at: t, entry: entry.id, ...extra };
      s.effects.push(x);
      return x;
    };
    const attack = (key, to) => {
      check(
        s.consent.includes(id) && s.consent.includes(to) && to !== id,
        "양쪽 모두 이벤트 참여 동의가 필요합니다.",
      );
      check(!(s.cool["target" + to] > t), "반복 공격 보호 중입니다.");
      s.cool["target" + to] = t + s.targetDelay * 1000;
      const reflect = active(s, to, ["reflect"]);
      if (reflect) {
        stop(reflect, t);
        to = id;
        entry.reflected = true;
      }
      entry.target = to;
      const guard = active(s, to, ["wall", "immune"]) || active(s, to, ["shield"]);
      if (guard) {
        if (guard.key === "shield") stop(guard, t);
        entry.blocked = true;
        return;
      }
      const actual = items.find((x) => x.key === key);
      const extra = {
        until: actual.seconds ? t + actual.seconds * 1000 : null,
        remote: true,
        value: key === "nick" ? text(b.content, 32) : b.channel,
      };
      if (key === "move") check(typeof b.channel === "string");
      if (["cell", "exile", "move"].includes(key)) check(!active(s, to, ["cell", "exile", "move"]));
      effect(key, to, extra);
    };
    if (k === "disband") {
      check(s.consent.includes(id) && b.audience?.some((m) => m !== id && s.consent.includes(m)));
      for (const to of b.audience.filter((m) => m !== id && s.consent.includes(m))) attack(k, to);
    } else if (attacks.includes(k)) {
      member();
      attack(k, target);
    } else if (["shield", "reflect", "wall", "immune"].includes(k)) effect(k, id);
    else if (["reset", "escape", "pardon"].includes(k)) {
      if (k === "pardon") member();
      const to = k === "pardon" ? target : id,
        keys = k === "pardon" ? attacks : k === "reset" ? ["nick", "demote"] : ["cell", "exile"];
      const affected = s.effects.filter((x) => !x.end && x.target === to && keys.includes(x.key));
      check(affected.length, "해제할 효과가 없습니다.");
      affected.forEach((x) => stop(x, t));
      entry.target = to;
      if (k === "pardon")
        notice(s, "특별사면장", n[id] + " 님이 " + n[to] + " 님의 이벤트 제재를 해제했습니다.", t);
    } else if (k === "forgive" || k === "revenge") {
      const incident = lookup(s, "log", b.ref);
      check(
        incident && incident.target === id && attacks.includes(incident.key) &&
          !incident.blocked && !incident.failed && !incident.forgiven,
        "본인이 당한 유효 사건을 선택하세요.",
      );
      if (k === "forgive") {
        incident.forgiven = t;
        notice(
          s,
          "대통령실 공식 발표",
          n[id] + " 님이 " + n[incident.actor] + " 님을 용서했습니다. 복수권은 소멸합니다.",
          t,
        );
      } else {
        check(incident.at + p.seconds * 1000 > t && !incident.revenged && incident.key !== "disband");
        incident.revenged = t;
        entry.incident = incident.id;
        attack(incident.key, incident.actor);
      }
    } else if (["impeach", "meeting", "bill", "early", "veto", "retrial"].includes(k)) {
      const replay = k === "veto" || k === "retrial";
      if (replay) {
        check(poll && ["가결", "부결"].includes(poll.result) && !poll.replay && !poll.repeated);
        check(
          k === "veto"
            ? poll.key === "meeting" && poll.result === "가결" && poll.fun
            : poll.key === "hearing",
        );
        poll.repeated = true;
        entry.revote = { id: poll.id, previous: poll.result };
        poll.result = "재투표";
      }
      const office =
        k === "early"
          ? s.positions.find((x) => x.key === "ceo" && !x.end)
          : k === "impeach"
            ? current(s, target)
            : null;
      if (k === "impeach" || k === "early") {
        check(
          office &&
            !(s.ban["petition" + office.id] > t) &&
            !s.polls.some((x) => x.term === office.term && !x.result),
          "현직자 또는 재발의 기한을 확인하세요.",
        );
        if (k === "impeach") member();
      }
      const options = replay
        ? poll.multiple
          ? poll.labels.slice(0, -1)
          : []
        : k === "meeting" && b.options
          ? text(b.options)
              .split(",")
              .map((x) => text(x, 40))
          : [];
      check(
        !options.length ||
          (options.length >= 2 && options.length <= 8 && new Set(options).size === options.length),
      );
      const voters = people(t).filter((m) => k !== "impeach" || m !== target);
      check(voters.length);
      const proposal = makePoll(
        {
          id: entry.id,
          key: replay ? poll.key : k,
          actor: id,
          title: replay ? poll.title : text(b.title, 80),
          content: replay ? poll.content : text(b.content, 500),
          source: b.source ? text(b.source, 200) : "",
          target: office?.id,
          term: office?.term,
          start: t,
          until: replay ? t + day : until,
          fun: k === "meeting" && b.fun === true,
          replay,
        },
        voters,
        options,
      );
      openPoll(s, proposal);
      notice(
        s,
        "국회 공고 · " + p.name,
        (office ? n[office.id] + " · " : "") +
          proposal.title +
          "\n" +
          proposal.content +
          "\n발의자 " +
          n[id] +
          " · <t:" +
          Math.floor(proposal.until / 1000) +
          ":R>",
        t,
        entry.id,
      );
    } else if (events.includes(k)) {
      check(s.consent.includes(id) && !event && b.audience?.includes(id), "지정 이벤트 채널에 참여하세요.");
      const members = b.audience.filter((m) => s.consent.includes(m));
      check(!s.events.some((e) => !e.end && e.channel === b.channel));
      if (k === "hearing") {
        member();
        check(members.includes(target));
      }
      const e = {
        id: entry.id,
        key: k,
        actor: id,
        target: k === "hearing" ? target : null,
        title: k === "hearing" ? text(b.title, 80) : p.name,
        content: k === "hearing" ? text(b.content) : "",
        channel: b.channel,
        members,
        start: t,
        until,
        exit: [],
        queue: [],
        floor: id,
      };
      s.events.push(e);
      notice(
        s,
        k === "martial" ? "계엄 포고문" : "국회의사당",
        n[id] + " · " + e.title + " · 종료 <t:" + Math.floor(until / 1000) + ":R>",
        t,
        entry.id,
      );
    } else if (k === "extend") {
      check(event?.key === "solo" && event.actor === id && !event.extended);
      event.extended = true;
      event.until += p.seconds * 1000;
      for (const x of s.effects.filter((x) => x.event === event.id && !x.end)) x.until = event.until;
    } else if (["order", "rebut"].includes(k)) {
      check(event && event.actor !== id && !event.queue.some((x) => x.actor === id));
      event.queue.unshift({
        actor: id,
        key: k,
        seconds: p.seconds,
        title: p.name,
        floor: id,
        entry: entry.id,
      });
    } else if (["lawyer", "witness"].includes(k)) {
      member();
      check(event?.key === "hearing" && event.members.includes(target));
      s.invitations.push({ ...entry, target, event: event.id });
    } else if (k === "address") {
      notice(
        s,
        "대국민 담화 · " + text(b.title, 60),
        text(b.content, 500) +
          "\n" +
          n[id] +
          " · " +
          (items.find((p) => p.key === current(s, id)?.key)?.name || "사원") +
          " · <t:" +
          Math.floor(t / 1000) +
          ":D>",
        t,
        entry.id,
      );
    } else if (["emoji", "sound", "audit"].includes(k)) {
      if (k === "audit") {
        member();
        check(current(s, target));
      }
      s.requests.push({
        ...entry,
        target: k === "audit" ? target : null,
        content: text(b.content),
        result: "승인 대기",
      });
    } else {
      if (k === "door") member();
      if (["door", "limit"].includes(k))
        check(active(s, id, ["office"])?.before?.resource, "개인 집무실이 필요합니다.");
      const value = ["title", "rename", "color", "limit"].includes(k) ? text(b.content, 32) : null;
      if (k === "color") check(/^#[0-9a-f]{6}$/i.test(value));
      if (k === "limit") num(Number(value), 0, 99);
      effect(k, id, { remote: true, value, guest: k === "door" ? target : null });
    }
    s.cool[id + k] = t + p.cooldown * 1000;
    s.log.push(entry);
  }

  function syncFloor(s, t) {
    for (const e of s.events.filter((e) => !e.end)) {
      if (e.lastFloor === e.floor) continue;
      e.lastFloor = e.floor;
      for (const x of s.effects) if (x.event === e.id && x.target === e.floor) stop(x, t);
      for (const target of e.members) {
        if (target === e.floor || !s.consent.includes(target) || active(s, target, ["mute"])) continue;
        s.effects.push({
          id: randomUUID(),
          actor: e.actor,
          target,
          key: "mute",
          at: t,
          until: e.until,
          entry: e.entry ?? e.id,
          event: e.id,
          source: e.channel,
          remote: true,
        });
      }
    }
  }
  const tick = () =>
    update((s, t) => {
      advance(s, t);
      syncFloor(s, t);
      return { ...s };
    });
  const execute = (id, b) =>
    update((s, t) => {
      advance(s, t);
      const token = text(b.requestId, 100);
      const digest = createHash("sha256")
        .update(JSON.stringify({ ...b, audience: undefined, choices: undefined }))
        .digest("hex");
      const r = db.prepare("SELECT * FROM civic_requests WHERE id=?").get(token);
      if (r) {
        check(r.actor === id && r.digest === digest);
        return;
      }
      db.prepare("INSERT INTO civic_requests VALUES(?,?,?)").run(token, id, digest);
      seen(id);
      act(s, t, id, b);
      syncFloor(s, t);
    });
  function view(id) {
    const s = tick(),
      t = clock(),
      admin = admins.includes(id),
      inspector = current(s, id)?.key === "inspector";
    return {
      now: t,
      admin,
      consent: s.consent.includes(id),
      targetDelay: s.targetDelay,
      attendance: !!db
        .prepare("SELECT 1 FROM civic_rewards WHERE member=? AND day=? AND kind='출석'")
        .get(id, date(t)),
      catalog: snapshot(s).map((p) => ({
        ...p,
        quantity: s.inventory.filter((i) => i.id === id && i.key === p.key).length,
        ready: s.cool[id + p.key],
      })),
      effects: s.effects.filter((x) => !x.end).map(({ key, target, until }) => ({ key, target, until })),
      positions: history("positions"),
      bids: s.bids,
      events: s.events.filter((x) => !x.end),
      invitations: s.invitations.filter(
        (x) => x.target === id && !x.accepted && s.events.some((e) => e.id === x.event && !e.end),
      ),
      log: log(admin || inspector).map(({ payment, requestId, ...x }) => x),
      requests: s.requests.filter((x) => admin || x.actor === id || (inspector && x.key === "audit")),
      polls: history("polls").map(({ cast, voters, ...p }) => ({
        ...p,
        counts: p.result ? p.counts : null,
        total: voters.length,
        turnout: cast.length,
        eligible: voters.includes(id) && !cast.includes(voterKey(p, id)),
      })),
    };
  }
  function fail(s, entry, t) {
    const x = lookup(s, "log", entry);
    if (!x || x.failed) return;
    x.failed = t;
    if (x.payment.quota) s.spent[x.payment.quota]--;
    else move("mint", "burn", x.actor, "free", x.payment.paid, null, "실행 실패 환불", "system");
    delete s.cool[x.actor + x.key];
    if (x.incident) {
      const incident = lookup(s, "log", x.incident);
      if (incident) delete incident.revenged;
    }
    if (x.revote) {
      const original = lookup(s, "polls", x.revote.id);
      if (original) {
        original.result = x.revote.previous;
        delete original.repeated;
      }
    }
    for (const y of s.effects.filter((y) => y.entry === entry)) stop(y, t);
    for (const y of s.events.filter((y) => y.id === entry)) {
      y.abort = true;
      stop(y, t);
    }
    const poll = lookup(s, "polls", entry);
    if (poll && !poll.result) {
      poll.result = "공고 실패";
      db.prepare("DELETE FROM member_notices WHERE event=?").run("poll/" + poll.id);
    }
  }
  function audit(balances) {
    const { bids } = load();
    for (const { id, auction } of balances)
      check(auction === (bids.find((b) => b.id === id)?.amount || 0), "경매 예치 불일치");
  }
  return { execute, view, tick, seen, voice, load, update, get, lookup, failed, fail, audit };
}
