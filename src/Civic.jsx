import { useEffect, useRef, useState } from "react";
import { request } from "./api/treasury";
import { Product, Settings, date } from "./CivicShop";

export default function Civic({ tab, wallet, name, refresh, focus }) {
  const [v, set] = useState(null),
    [msg, notify] = useState(""),
    [busy, lock] = useState(false),
    [category, filter] = useState(null),
    [now, time] = useState(Date.now());
  const reading = useRef(null);
  const sending = useRef(false);
  useEffect(() => {
    const refreshVisible = async () => {
      if (document.hidden || sending.current || reading.current) return;
      const controller = new AbortController();
      reading.current = controller;
      try {
        const data = await request("/civic", undefined, controller.signal);
        if (!controller.signal.aborted) {
          set(data);
          notify((msg) => msg === "포털 연결을 확인하세요." ? "" : msg);
        }
      } catch {
        if (!controller.signal.aborted) {
          set(null);
          notify("포털 연결을 확인하세요.");
        }
      } finally {
        if (reading.current === controller) reading.current = null;
      }
    };
    refreshVisible();
    document.addEventListener("visibilitychange", refreshVisible);
    const timer = setInterval(refreshVisible, 12000),
      second = setInterval(() => { if (!document.hidden) time(Date.now()); }, 1000);
    return () => {
      reading.current?.abort();
      reading.current = null;
      sending.current = false;
      document.removeEventListener("visibilitychange", refreshVisible);
      clearInterval(timer);
      clearInterval(second);
    };
  }, []);
  async function send(b) {
    if (sending.current) return;
    if (
      ["buy", "use", "bid", "panic", "configure"].includes(b.action) &&
      !window.confirm("선택한 조건으로 진행할까요?")
    )
      return;
    sending.current = true;
    reading.current?.abort();
    lock(true);
    notify("");
    try {
      const x = await request("/civic", b);
      if (!sending.current) return;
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
      sending.current = false;
      lock(false);
    }
  }
  const loaded = Boolean(v);
  useEffect(() => {
    if (loaded && focus) document.getElementById("civic-" + focus)?.scrollIntoView({ block: "center" });
  }, [focus, loaded]);
  if (!v) return <p>{msg || "사내 포털에 접속 중입니다."}</p>;
  const usage = new Map();
  for (const item of v.log.slice(0, 100)) {
    if (item.actor === wallet.id && !item.failed)
      usage.set(item.key, (usage.get(item.key) || 0) + 1);
  }
  const favorites = v.catalog.filter((p) => p.group !== "기간제직책" && usage.has(p.key))
    .sort((a, b) => usage.get(b.key) - usage.get(a.key)).slice(0, 3);
  const group = category === "자주 사용" && !favorites.length ? "공격권"
    : category ?? (favorites.length ? "자주 사용" : "공격권");
  const products = group === "자주 사용" ? favorites : v.catalog.filter(
    (p) => p.group !== "기간제직책" && (group === "보관함" ? p.quantity : p.group === group),
  );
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
            {[...(favorites.length ? ["자주 사용"] : []), ...new Set(v.catalog.map((x) => x.group)), "보관함"].map((x) => (
              <button aria-pressed={group === x} key={x} onClick={() => filter(x)}>
                {x}
              </button>
            ))}
          </nav>
          {group === "기간제직책" && <p>기간제 직책은 사내 정치 탭의 직책 경매에서 입찰하세요.</p>}
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {products.map((p) => (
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
                <article key={b.key} id={"civic-" + b.key} data-notice={b.key === focus} className="rounded-xl bg-white p-4 space-y-2">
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
            <article key={x.id} id={"civic-" + x.id} data-notice={x.id === focus} className="bg-white p-5 border-t-4 border-sky-900 space-y-3">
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
