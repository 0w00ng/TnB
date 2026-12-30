import { useEffect, useState } from "react";
import { request } from "./api/treasury";

const duration = (n) =>
  n >= 86400 ? n / 86400 + "일" : n >= 3600 ? n / 3600 + "시간" : n ? n + "초" : "즉시 / 1회";
const date = (t) => new Date(t).toLocaleString("ko-KR");
const targets = [
  "kick",
  "move",
  "mute",
  "cell",
  "nick",
  "exile",
  "demote",
  "impeach",
  "audit",
  "pardon",
  "lawyer",
  "witness",
  "hearing",
  "door",
];
const long = ["impeach", "meeting", "bill", "early", "hearing", "address"];
const fields = {
  nick: "새 닉네임",
  title: "가상 직책명",
  color: "색상 코드 #RRGGBB",
  limit: "집무실 정원 (0~99)",
  rename: "새 채널명",
  emoji: "신청 사유와 자료",
  sound: "신청 사유와 자료",
  audit: "감사 요청 사유",
};
function Member({ wallet, values }) {
  return (
    <label>
      대상 멤버
      <select name="target" required>
        <option value="">멤버 선택</option>
        {wallet.ranking
          .filter((m) => m.id !== wallet.id && (!values || values.includes(m.id)))
          .map((m) => (
            <option key={m.id} value={m.id}>
              {m.name} · {m.id.slice(-4)}
            </option>
          ))}
      </select>
    </label>
  );
}
function Product({ p, wallet, v, send, name, remain, label }) {
  const k = p.key;
  const refs = ["veto", "retrial"].includes(k)
    ? v.polls.filter((x) => x.key === (k === "veto" ? "meeting" : "hearing"))
    : ["revenge", "forgive"].includes(k)
      ? v.log.filter((x) => x.target === wallet.id && !x.forgiven && !x.failed)
      : null;
  const data = { key: k, price: p.price };
  return (
    <article className="rounded-2xl bg-white border border-stone-200 p-5 space-y-3">
      <div className="flex items-center justify-between">
        <b className="text-sky-800">
          {p.icon}　{p.grade}
        </b>
        <b>{p.price.toLocaleString()} TBC</b>
      </div>
      <h3 className="text-lg font-extrabold">{p.name}</h3>
      <p>{p.description}</p>
      {p.blocked && <p className="text-sm font-semibold text-amber-900">판매 대기 · {p.blocked}</p>}
      <small className="block">
        대상 ·{" "}
        {targets.includes(k)
          ? "지정 멤버"
          : p.group === "발언권" || ["disband", "martial"].includes(k)
            ? "이벤트 참여자"
            : refs
              ? "관련 사건"
              : "본인 / 안건"}
        <br />
        {duration(p.seconds)} · 대기 {p.cooldown}초 · 보유 {p.quantity}/{p.limit}
      </small>
      <details>
        <summary className="cursor-pointer font-bold text-sky-900">사용 조건 및 신청</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const input = Object.fromEntries(new FormData(e.currentTarget));
            send({ ...data, ...input, fun: input.fun === "on", action: "use" });
          }}
        >
          {targets.includes(k) && <Member wallet={wallet} />}
          {long.includes(k) && (
            <label>
              제목 / 사유
              <input name="title" required maxLength={80} />
            </label>
          )}
          {(long.includes(k) || fields[k]) && (
            <label>
              {fields[k] || "상세 내용"}
              <textarea name="content" required maxLength={500} />
            </label>
          )}
          {k === "impeach" && (
            <label>
              참고 자료 (선택)
              <input name="source" maxLength={200} />
            </label>
          )}
          {k === "meeting" && (
            <>
              <label>
                복수 선택 항목 (쉼표 구분, 비우면 찬반)
                <input name="options" />
              </label>
              <label>
                <input className="!w-auto !inline" type="checkbox" name="fun" /> 오락 안건 · 안전 및 운영 규칙
                제외
              </label>
            </>
          )}
          {k === "move" && (
            <label>
              이동할 채널
              <select required name="channel">
                {v.channels.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {refs && (
            <label>
              사건 / 안건
              <select required name="ref">
                {refs.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.title || label(x.key) + " · " + name(x.actor) + " · " + date(x.at)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p className="my-3 text-sm">
            직책 혜택, 보관함 순으로 사용합니다. 남은 이용권이 없으면 표시 가격으로 결제합니다.
          </p>
          <button className="primary" disabled={!!p.blocked || p.ready > v.now}>
            {p.ready > v.now ? remain(p.ready) : "사용 신청"}
          </button>
        </form>
      </details>
      {k !== "lift" && (
        <button
          type="button"
          disabled={!!p.blocked || p.quantity >= p.limit}
          onClick={() => send({ ...data, action: "buy" })}
        >
          보관함에 구매
        </button>
      )}
    </article>
  );
}
function Settings({ v, send }) {
  const [key, set] = useState(v.catalog[0].key);
  const p = v.catalog.find((x) => x.key === key);
  return (
    <details className="rounded-xl border p-4">
      <summary className="font-bold cursor-pointer">관리자 · 가격, 기간 및 사용 제한</summary>
      <select value={key} onChange={(e) => set(e.target.value)}>
        {v.catalog.map((x) => (
          <option key={x.key} value={x.key}>
            {x.name}
          </option>
        ))}
      </select>
      <form
        key={key}
        onSubmit={(e) => {
          e.preventDefault();
          send({
            action: "configure",
            key,
            ...Object.fromEntries([...new FormData(e.currentTarget)].map(([k, v]) => [k, Number(v)])),
          });
        }}
      >
        <div className="grid gap-2 sm:grid-cols-3">
          {Object.entries({
            price: "가격 / 최저 입찰액",
            seconds: "기간(초)",
            cooldown: "재사용 대기(초)",
            limit: "보유 한도",
            delay: "공통 반복 공격 제한(초)",
          }).map(([k, l]) => (
            <label key={k}>
              {l}
              <input required name={k} type="number" min="0" defaultValue={p[k] ?? v.targetDelay} />
            </label>
          ))}
        </div>
        <button>설정 저장</button>
      </form>
    </details>
  );
}
export default function Civic({ tab, wallet, name, refresh }) {
  const [v, set] = useState(null),
    [msg, notify] = useState(""),
    [busy, lock] = useState(false),
    [group, filter] = useState("공격권"),
    [now, time] = useState(Date.now());
  useEffect(() => {
    let alive = true;
    const read = () =>
      request("/civic")
        .then((x) => {
          if (alive) set(x);
        })
        .catch(() => {
          if (alive) {
            set(null);
            notify("포털 연결을 확인하세요.");
          }
        });
    const refreshVisible = () => {
      if (!document.hidden) read();
    };
    refreshVisible();
    document.addEventListener("visibilitychange", refreshVisible);
    const timer = setInterval(refreshVisible, 12000),
      second = setInterval(() => time(Date.now()), 1000);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", refreshVisible);
      clearInterval(timer);
      clearInterval(second);
    };
  }, []);
  async function send(b) {
    if (busy) return;
    if (
      ["buy", "use", "bid", "panic", "configure"].includes(b.action) &&
      !window.confirm("선택한 조건으로 진행할까요?")
    )
      return;
    lock(true);
    notify("");
    try {
      const x = await request("/civic", b);
      set(x);
      notify(
        b.action === "use" && x.log.find((l) => l.actor === wallet.id)?.failed
          ? "실행 실패 · 환불 처리했습니다."
          : "처리했습니다.",
      );
      await refresh();
    } catch (e) {
      notify(e.message);
    } finally {
      lock(false);
    }
  }
  if (!v) return <p>{msg || "사내 포털에 접속 중입니다."}</p>;
  const label = (k) => v.catalog.find((x) => x.key === k)?.name || k;
  const remain = (t) => {
    const n = Math.max(0, Math.ceil((t - now) / 1000));
    return (
      Math.floor(n / 86400) +
      "일 " +
      [Math.floor(n / 3600) % 24, Math.floor(n / 60) % 60, n % 60]
        .map((x) => String(x).padStart(2, "0"))
        .join(":")
    );
  };
  const approve = (x) =>
    v.admin &&
    x.result === "승인 대기" && (
      <div>
        {[true, false].map((flag) => (
          <button key={String(flag)} onClick={() => send({ action: "approve", approve: flag, ref: x.id })}>
            {flag ? "승인" : "반려"}
          </button>
        ))}
      </div>
    );
  const journal = (title, list) => (
    <details className="rounded-2xl border border-stone-300 p-4">
      <summary className="font-bold cursor-pointer">
        {title} · {list.length}건
      </summary>
      {list.map((x) => (
        <p key={x.id || x.term} className="py-2">
          {date(x.at || x.start)} · {name(x.actor || x.id)} · {label(x.key)}{" "}
          {x.target && "→ " + name(x.target)}{" "}
          {x.failed
            ? "실패 · 환불"
            : x.blocked
              ? "방어"
              : x.forgiven
                ? "용서 완료"
                : x.reflected
                  ? "반사"
                  : ""}
        </p>
      ))}
    </details>
  );
  return (
    <fieldset disabled={busy} className="paper min-w-0 space-y-5">
      <div className="h-1 rounded-full bg-linear-to-r from-red-400 via-yellow-300 to-indigo-400" />
      <div>
        <small className="text-sky-800 tracking-widest">T&B　/　사내 전자정부</small>
        <h2>{tab}</h2>
      </div>
      <div className="flex gap-2 flex-wrap">
        <button className="primary" disabled={v.attendance} onClick={() => send({ action: "attendance" })}>
          {v.attendance ? "오늘 출석 완료" : "출석 +10 TBC"}
        </button>
        <button onClick={() => send({ action: "consent", enabled: !v.consent })}>
          {v.consent ? "참여 해제 및 내 효과 종료" : "공격·발언 제한 이벤트 참여 동의"}
        </button>
        {!v.consent && (
          <button onClick={() => send({ action: "consent", enabled: false })}>내 효과 종료</button>
        )}
        {v.admin && (
          <button className="text-red-800" onClick={() => send({ action: "panic" })}>
            전체 긴급 해제
          </button>
        )}
      </div>
      <p className="text-sm">
        음성 활동 1시간당 20 TBC · 한국 시간 하루 최대 100 TBC. 이벤트 참여와 해제는 무료입니다.
      </p>
      {v.channels.length ? (
        <p className="text-sm">
          참여 음성방 · {v.channels.map((c) => c.name).join(" / ")}
          <br />
          강제 퇴근은 음성 연결만 종료합니다. 묵언수행은 서버 마이크를 끕니다. 공격과 발언 제한은 동의한
          멤버에게만 적용됩니다.
        </p>
      ) : (
        <p>이벤트 전용 채널 미설정 · 음성 효과 사용 불가</p>
      )}
      {!v.announcements && <p>공식 공지 채널 미설정 · 공고가 필요한 안건은 사용할 수 없습니다.</p>}
      {msg && (
        <p role="status" className="sticky top-24 z-10 bg-sky-100 rounded-xl p-4">
          {msg}
        </p>
      )}
      {v.effects.map((x) => (
        <p key={x.key + x.target}>
          적용 중 · {name(x.target)} · {label(x.key)} {x.until && remain(x.until)}
        </p>
      ))}
      {tab === "권한 상점" ? (
        <>
          {v.admin && <Settings {...{ v, send }} />}
          <nav className="flex flex-wrap gap-2">
            {[...new Set(v.catalog.map((x) => x.group)), "보관함"].map((x) => (
              <button aria-pressed={group === x} key={x} onClick={() => filter(x)}>
                {x}
              </button>
            ))}
          </nav>
          {group === "기간제직책" && <p>기간제 직책은 사내 정치 탭의 직책 경매에서 입찰하세요.</p>}
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {v.catalog
              .filter(
                (p) => p.group !== "기간제직책" && (group === "보관함" ? p.quantity : p.group === group),
              )
              .map((p) => (
                <Product key={p.key} {...{ p, wallet, v, send, name, remain, label }} />
              ))}
          </div>
        </>
      ) : (
        <>
          <h2>집행부 · 직책 경매</h2>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {v.bids.map((b) => {
              const job = v.positions.find((x) => !x.end && x.key === b.key),
                p = v.catalog.find((x) => x.key === b.key);
              return (
                <article key={b.key} className="rounded-xl bg-white p-4 space-y-2">
                  <b>
                    {p.name}　{job ? name(job.id) : "공석"}
                  </b>
                  <p className="text-sm">{p.description}</p>
                  {job && <small>임기 {remain(job.until)}</small>}
                  <p>
                    최고가 {b.amount} TBC · {b.id ? name(b.id) : "첫 입찰 대기"}
                  </p>
                  <small>마감 {remain(b.until)}</small>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      send({
                        action: "bid",
                        key: b.key,
                        amount: Number(e.currentTarget.elements.amount.value),
                      });
                    }}
                  >
                    <input
                      aria-label={p.name + " 입찰액"}
                      name="amount"
                      type="number"
                      required
                      min={Math.max(b.amount + 1, p.price)}
                      placeholder={"최소 " + Math.max(b.amount + 1, p.price) + " TBC"}
                    />
                    <button>예치하고 입찰</button>
                  </form>
                </article>
              );
            })}
          </div>
          <h2>계엄 · 청문회 · 발언 현황</h2>
          {!v.events.length && <p>진행 중인 행사가 없습니다.</p>}
          {v.events.map((e) => (
            <article key={e.id} className="border rounded-xl p-4 space-y-2">
              <b>
                {e.key === "martial" ? "계엄 포고문" : e.title} · {e.phase} {remain(e.until)}
              </b>
              <p>{e.content}</p>
              <p>
                발언자 {name(e.floor)} · 종료 요청 {e.exit.length}/{e.members.length}
              </p>
              {e.actor === wallet.id &&
                e.key === "martial" &&
                e.members.map((target) => (
                  <button key={target} onClick={() => send({ action: "floor", target })}>
                    {name(target)} 발언
                  </button>
                ))}
              {e.members.includes(wallet.id) && (
                <button onClick={() => send({ action: "end" })}>
                  {e.actor === wallet.id ? "발언 종료" : "종료 투표"}
                </button>
              )}
            </article>
          ))}
          {v.invitations.map((x) => (
            <button key={x.id} onClick={() => send({ action: "accept", ref: x.id })}>
              {label(x.key)} 수락
            </button>
          ))}
          <h2>국회 공고 · 전자 투표</h2>
          {v.polls.length === 0 && <p>등록된 안건이 없습니다.</p>}
          {[...v.polls].reverse().map((x) => (
            <article key={x.id} className="bg-white p-5 border-t-4 border-sky-900 space-y-3">
              <small>
                국회 공고 제{x.id.slice(0, 8)}호 · {label(x.key)}
              </small>
              <h3 className="text-xl font-bold">{x.title}</h3>
              <p>
                발의 {name(x.actor)} {x.target && " · 대상 " + name(x.target)}
              </p>
              <p className="whitespace-pre-wrap">{x.content}</p>
              <small>{x.source}</small>
              <progress className="w-full" max={x.total} value={x.turnout} />
              <p>
                {x.turnout}/{x.total}명 참여 · {x.result || remain(x.until)} · {date(x.until)}
              </p>
              {x.result ? (
                <p>
                  {x.labels.map((l, i) => l + " " + x.counts[i] + "표").join(" / ")} {x.winners?.join(", ")}
                </p>
              ) : (
                x.eligible && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      send({
                        action: "vote",
                        ref: x.id,
                        choices: new FormData(e.currentTarget).getAll("choice").map(Number),
                      });
                    }}
                  >
                    {x.labels.map((l, i) => (
                      <label key={i}>
                        <input
                          className="!inline !w-auto"
                          type={x.multiple ? "checkbox" : "radio"}
                          name="choice"
                          value={i}
                        />{" "}
                        {l}
                      </label>
                    ))}
                    <button>무기명 투표</button>
                  </form>
                )
              )}
              {approve(x)}
            </article>
          ))}
          {v.requests.map((x) => (
            <article key={x.id}>
              <b>
                {label(x.key)} · {x.result}
              </b>
              <p>{x.content}</p>
              {approve(x)}
            </article>
          ))}
          {journal(
            "역대 대표이사",
            v.positions.filter((x) => x.key === "ceo"),
          )}
          {journal(
            "탄핵 및 사면 기록",
            v.log.filter((x) => ["impeach", "pardon", "forgive"].includes(x.key)),
          )}
        </>
      )}
      {journal("공개 권한 사용 기록", v.log)}
    </fieldset>
  );
}
