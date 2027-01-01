import { useEffect, useState, useRef } from "react";
import QuickBet, { Teams } from "./QuickBet";
import Civic from "./Civic";
import Profile from "./Profile";
import Season from "./Season";
import Inbox from "./Inbox";
import { request, base } from "./api/treasury";
import "./treasury.css";
import { types, states, date, money, member, roleName, link, summary, canSubmit, canConfirm, invited } from "./contractUtils";
import WalletLists from "./WalletLists";
import { useWallet } from "./useWallet";

function Share({ message, label = "모집글 복사" }) {
  const [status, set] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(message);
      set("복사했습니다.");
    } catch {
      window.prompt("아래 내용을 복사하세요.", message);
    }
  }
  return (
    <>
      <button type="button" disabled={!message} onClick={copy}>
        {label}
      </button>{" "}
      <small role="status">{status}</small>
    </>
  );
}
function terms(c) {
  return [
    c.game && c.game + " · " + c.rounds + "판 · 다시하기 제외, 기한 내 대체",
    c.rule,
    c.kind === "bet" && !c.teams && "공동 1위 균등 배분, 나머지는 참여 순서대로 1 TBC씩 지급",
    c.kind === "promise" &&
      "본인이 완료를 신고하고 상대가 확인하면 보증금이 본인에게 돌아옵니다. 실패 시 별도 몰수는 없습니다.",
    c.kind === "physical" && "실물 이행만 기록합니다. TBC로 교환할 수 없습니다.",
  ]
    .filter(Boolean)
    .join("\n");
}
function shareText(c) {
  return [
    "[T&B " + types[c.kind] + "] " + c.title,
    summary(c),
    "모집 마감 " + date(c.close) + " / 이행 기한 " + date(c.due),
    terms(c),
    c.id ? link(c) : "사전 합의용 초안 · 자동 정산 없음",
  ].join("\n");
}
function Composer({ wallet, send }) {
  const [v, set] = useState({
    kind: "hire",
    title: "",
    rule: "",
    count: 4,
    workers: 1,
    amount: 100,
    game: "",
    rounds: 1,
    close: "",
    due: "",
    target: "",
  });
  const personal = ["direct", "promise"].includes(v.kind);
  const physical = v.kind === "physical";
  const c = {
    ...v,
    count: personal ? 1 : +v.count,
    workers: personal ? 1 : v.kind === "hire" ? +v.workers : 0,
    amount: physical ? 0 : +v.amount,
    close: Date.parse(v.close),
    due: Date.parse(v.due),
  };
  const update = (k, value) => set({
    ...v, [k]: value,
    ...(k === "kind" && value === "hire" && v.count + v.workers > 8 && { count: 8 - v.workers }),
  });
  const input = (k, label, min, max, placeholder) => (
    <label>
      {label}
      <input
        type={min ? "number" : ["close", "due"].includes(k) ? "datetime-local" : "text"}
        required
        min={min}
        max={max}
        maxLength={k === "title" ? 80 : k === "game" ? 60 : 500}
        placeholder={placeholder}
        value={v[k]}
        onChange={(e) => update(k, min ? Number(e.target.value) || "" : e.target.value)}
      />
    </label>
  );
  const valid =
    c.title.trim() &&
    c.rule.trim() &&
    c.close > Date.now() &&
    c.due > c.close &&
    c.count && c.count + c.workers <= 8 &&
    (physical || c.amount) &&
    (c.kind !== "bet" || c.game.trim());
  const cost = c.amount * Math.max(1, c.workers);
  const key = useRef(null);
  return (
    <form
      className="grid gap-5 lg:grid-cols-[1.4fr_1fr]"
      onChange={() => (key.current = null)}
      onSubmit={(e) => {
        e.preventDefault();
        if (
          wallet &&
          valid &&
          window.confirm("게시하면 " + money(cost) + "가 예치됩니다. 조건을 확정할까요?")
        )
          send({ ...c, requestId: (key.current ??= crypto.randomUUID()), action: "create" });
      }}
    >
      <div className="paper space-y-4">
        <h2>새 계약 작성</h2>
        <label>
          계약 유형
          <select value={v.kind} onChange={(e) => update("kind", e.target.value)}>
            {Object.entries(types).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        {!personal && <p className="text-sm text-stone-600">본인을 포함해 최대 8명까지 모집할 수 있습니다.</p>}
        {input("title", "제목", null, null, "예시 · 오늘 5인큐 마지막 한 자리")}
        {personal && (
          <label>
            상대 멤버
            <select required value={v.target} onChange={(e) => update("target", e.target.value)}>
              <option value="">지갑을 개설한 멤버 선택</option>
              {wallet?.ranking
                .filter((m) => m.id !== wallet.id)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} · {m.id}
                  </option>
                ))}
            </select>
          </label>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          {v.kind === "bet" && (
            <>
              {input("game", "게임", null, null, "칼바람 나락")}
              {input("rounds", "판수", 1, 100)}
            </>
          )}
          {!personal &&
            input(
              "count",
              c.workers ? "부담 인원 (본인 포함)" : "참가 인원 (본인 포함)",
              v.kind === "hire" ? 1 : 2,
              v.kind === "hire" ? 8 - v.workers : 8,
            )}
          {v.kind === "hire" && input("workers", "모집할 수행자 수", 1, 8 - v.count)}
          {!physical &&
            input("amount", v.kind === "hire" ? "수행자 한 명당 각자 낼 TBC" : "인당 TBC", 1, 100000)}
          {input("close", "모집 마감")}
          {input("due", "이행 기한")}
        </div>
        <label>
          {physical ? "실물 품목과 이행 조건" : "일정, 이행 조건과 판정 기준"}
          <textarea
            rows={4}
            required
            maxLength={500}
            placeholder="시작 시간과 판수, 비교할 지표 또는 완료 기준을 적어 주세요."
            value={v.rule}
            onChange={(e) => update("rule", e.target.value)}
          />
        </label>
      </div>
      <aside className="ink self-start space-y-4">
        <h2>게시 전 확인</h2>
        <p className="text-xl font-bold">{summary(c)}</p>
        {!physical && (
          <p>
            내 예치액 {money(cost)} {c.workers > 0 && " · 1인 보상 " + money(c.amount * c.count)}
          </p>
        )}
        <p className="whitespace-pre-wrap">
          {valid ? shareText(c) : "제목과 조건을 입력하고 모집 마감보다 늦은 이행 기한을 선택하세요."}
        </p>
        <Share message={valid ? shareText(c) : ""} />
        {wallet && (
          <button className="primary w-full" disabled={!valid || cost > wallet.free}>
            {cost > wallet.free ? "잔액 부족" : "조건에 동의하고 게시"}
          </button>
        )}
      </aside>
    </form>
  );
}

function Report({ c, u, index, act, name, id }) {
  const [mode, set] = useState("");
  const [error, warn] = useState("");
  const review = u.state === "review" && u.dispute?.admin === id && !member(c, id);
  async function submit(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const file = data.get("image");
    if (file.size > 1024 * 1024) return warn("1MB 이하 이미지를 선택하세요.");
    let image;
    if (file.size) {
      const reader = new FileReader();
      try {
        image = await new Promise((resolve, reject) => {
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
      } catch {
        return warn("이미지를 읽을 수 없습니다.");
      }
    }
    const ranks = Object.fromEntries(c.people.map((p) => [p.id, Number(data.get(p.id))]));
    if (c.teams && data.get("winner")) {
      c.teams.forEach((team, i) => {
        for (const peer of team) ranks[peer] = +data.get("winner") === i ? 1 : team.length + 1;
      });
    }
    act(mode, {
      index,
      note: data.get("note"),
      proof: data.get("proof"),
      decision: data.get("decision"),
      ranks,
      image,
    });
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {review ? (
          <button onClick={() => set("resolve")}>분쟁 판정</button>
        ) : (
          member(c, id) &&
          u.state !== "review" && (
            <>
              {canSubmit(c, u, id) && <button onClick={() => set("submit")}>결과 등록</button>}
              {canConfirm(c, u, id) && (
                <button className="primary" onClick={() => act("confirm", { index })}>
                  결과 동의
                </button>
              )}
              <button onClick={() => set("dispute")}>이의 제기</button>
            </>
          )
        )}
      </div>
      {mode && (
        <form onSubmit={submit} className="space-y-3">
          {["submit", "resolve"].includes(mode) &&
            c.teams && (
              <label>승리 팀
                <select name="winner" required={mode === "submit"} defaultValue="">
                  <option value="">선택하세요</option>
                  <option value="0">A팀</option><option value="1">B팀</option>
                </select>
              </label>
            )}
          {["submit", "resolve"].includes(mode) && !u.worker && !c.teams &&
            c.people.map((p) => (
              <label key={p.id}>
                {name(p.id)} 순위 {mode === "resolve" && "(지급 시 필수)"}
                <input
                  name={p.id}
                  defaultValue={u.ranks?.[p.id]}
                  required={mode === "submit"}
                  type="number"
                  min="1"
                  max={c.count}
                />
              </label>
            ))}
          {mode === "resolve" && (
            <>
              <label>
                판정
                <select name="decision">
                  <option value="refund">예치 반환</option>
                  <option value="pay">지급</option>
                </select>
              </label>
              <label>
                증빙 검토 기록
                <input required name="proof" maxLength={500} />
              </label>
            </>
          )}
          <label>
            {mode === "submit" ? "결과표 및 이행 내용" : "사유"}
            <textarea required name="note" maxLength={500} />
          </label>
          <label>
            증빙 이미지 (선택 · 1MB 이하)
            <input type="file" name="image" accept="image/png,image/jpeg,image/webp" />
          </label>
          <small>{error}</small>
          <button className="primary">제출</button>{" "}
          <button type="button" onClick={() => set("")}>
            닫기
          </button>
        </form>
      )}
    </div>
  );
}
function Detail({ c, wallet, send, name, back, rematch }) {
  const { id, admin } = wallet;
  const me = member(c, id);
  const [images, set] = useState({});
  const act = (action, data = {}) => send({ action, id: c.id, version: c.version, ...data });
  async function evidence(i) {
    try {
      set({ ...images, [i]: await request("/contracts/" + c.id + "/evidence/" + i) });
    } catch {
      set({ ...images, [i]: [] });
    }
  }
  return (
    <article className="paper space-y-5">
      <button onClick={back}>← 목록</button>
      <p>
        {types[c.kind]} · {states[c.state]} {c.reason}
      </p>
      <h2>{c.title}</h2>
      <p className="font-bold">{summary(c)}</p>
      <p>
        모집 마감 {date(c.close)} · 이행 기한 {date(c.due)}
      </p>
      <p className="whitespace-pre-wrap">{terms(c)}</p>
      {c.kind !== "physical" && (
        <p>
          인당 예치 {money(c.amount * Math.max(1, c.workers))}{" "}
          {c.workers > 0 && " · 한 명당 지급 " + money(c.amount * c.count)}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {c.people.map((p) => (
          <span className="pill" key={p.id} title={date(p.agreed)}>
            {name(p.id)} · {roleName(c, p.role)} 동의 {c.cancel.includes(p.id) && " / 취소 요청"}
          </span>
        ))}
      </div>
      {c.teams && <Teams teams={c.teams} name={name} />}
      {c.roster && c.state === "open" && <p>수락 대기 · {c.roster.filter((peer) => !member(c, peer)).map(name).join(", ")}</p>}
      {c.target && <p>지정 상대 · {name(c.target)}</p>}
      {c.state === "open" && (
        <div className="flex flex-wrap gap-2">
          {me ? (
            <button onClick={() => window.confirm("모집을 취소하거나 참여를 철회할까요?") && act("withdraw")}>
              {id === c.owner ? "모집 취소" : "참여 철회"}
            </button>
          ) : (
            (!c.target || c.target === id) &&
            ["payer", "worker"].map(
              (role) =>
                c.people.filter((p) => p.role === role).length < (role === "payer" ? c.count : c.workers) && (
                  <button key={role} className="primary" onClick={() => act("join", { role })}>
                    {roleName(c, role)}로 동의하고 참여
                  </button>
                ),
            )
          )}
          {invited(c, id) && <button onClick={() => (!c.roster || window.confirm("거절하면 모집이 취소되고 전원에게 예치금이 반환됩니다. 거절할까요?")) && act("decline")}>거절</button>}
          <Share message={shareText(c)} />
        </div>
      )}
      {c.units.map((u, i) => (
        <section key={i} className="space-y-3 rounded-2xl bg-stone-100 p-4">
          <h3 className="font-bold">
            {u.worker ? name(u.worker) : "승부"} · {states[u.state]}
          </h3>
          {u.result && (
            <p className="whitespace-pre-wrap">
              {name(u.by)} 제출 · {u.result}
            </p>
          )}
          {u.ranks && c.teams && <p>승리 팀 · {u.ranks[c.teams[0][0]] === 1 ? "A팀" : "B팀"}</p>}
          {u.ranks && !c.teams && <p>{c.people.map((p) => name(p.id) + " " + u.ranks[p.id] + "위").join(" / ")}</p>}
          {u.winners?.length > 0 && <p>확정 · {u.winners.map(name).join(", ")}</p>}
          {u.state === "confirm" && u.votes && (
            <p>
              확인한 멤버 {u.votes.map(name).join(", ")} · {date(u.submitted + 86400000)}까지
            </p>
          )}
          {u.dispute && (
            <p>
              검토 사유 · {u.dispute.reason} {u.dispute.note} {u.dispute.proof}
            </p>
          )}
          {me && u.state === "review" && (
            <p className="text-sm leading-6 text-stone-700">
              {u.result && "모두 기존 결과에 동의하면 정산합니다. "}
              전원이 취소하면 남은 예치금이 반환됩니다.
              {u.refundAt && <strong className="block">비참여 관리자가 없어 {date(u.refundAt)}까지 미해결 시 자동 반환됩니다.</strong>}
            </p>
          )}
          {me && u.state === "review" && u.result && (
            <button disabled={u.dispute.agreed?.includes(id)} onClick={() => act("agree", { index: i })}>
              기존 결과로 합의 ({u.dispute.agreed?.length || 0}/{c.people.length})
            </button>
          )}
          {(me || u.dispute?.admin === id) && <button onClick={() => evidence(i)}>증빙 보기</button>}
          {images[i]?.length === 0 && <small>열람 가능한 이미지가 없습니다.</small>}
          {images[i]?.map((img, j) => (
            <img
              key={j}
              className="max-h-96 object-contain"
              src={img.data}
              alt={name(img.author) + " 증빙"}
            />
          ))}
          {admin &&
            !me &&
            u.state === "review" &&
            !u.dispute &&
            (u.assigned ? (
              <p>다른 운영자가 담당 중입니다.</p>
            ) : (
              <button onClick={() => act("claim", { index: i })}>담당 신청 · 24시간 열람</button>
            ))}
          {["pending", "confirm", "review"].includes(u.state) && (
            <Report {...{ c, u, index: i, act, name, id }} />
          )}
        </section>
      ))}
      {c.state === "running" && me && (
        <button disabled={c.cancel.includes(id)} onClick={() => act("cancel")}>
          미결액 전원 합의 취소 ({c.cancel.length}/{c.people.length})
        </button>
      )}
      {me && c.kind === "bet" && c.units[0]?.state === "paid" && c.count <= 8 && (
        <button className="primary" onClick={() => rematch(c)}>같은 조건으로 복수전</button>
      )}{" "}
      {c.state === "done" && me && (
        <button
          disabled={c.published.includes(id)}
          onClick={() =>
            window.confirm("전원 동의 시 제목, 유형, 인원, 완료일을 사이트에 공개합니다." +
              (c.kind === "bet" ? " 멤버용 MVP와 월간 결산에 승패와 손익을 포함합니다." : "") + " 동의할까요?") &&
            act("publish", { clubResults: c.kind === "bet" })
          }
        >
          기록보관소 공개 동의 ({c.published.length}/{c.people.length})
        </button>
      )}
      {c.corrections?.map((x) => (
        <p key={x.tx}>
          정정 · {name(x.to)} · {x.note}
        </p>
      ))}
      {c.payments?.map(
        (p) =>
          !c.corrections?.some((x) => x.tx === p.tx) && (
            <details key={p.tx}>
              <summary>
                지급 정정 · {name(p.account)} {money(p.delta)} · {p.tx.slice(0, 8)}
              </summary>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = new FormData(e.currentTarget);
                  if (window.confirm("정정 거래를 추가할까요?"))
                    act("correct", { tx: p.tx, to: form.get("to"), note: form.get("note") });
                }}
              >
                <label>
                  새 수령인
                  <select name="to">
                    {c.people
                      .filter((m) => m.id !== p.account)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {name(m.id)}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  정정 사유
                  <input name="note" required maxLength={500} />
                </label>
                <button>정정 기록</button>
              </form>
            </details>
          ),
      )}
    </article>
  );
}

const params = () => new URLSearchParams(location.search);
const play = ["빠른 내기", "모집 중", "내 계약", "새 글"];
const personal = ["내 프로필", "내 지갑", "상대 전적", "자산 랭킹", "시즌"];
const destinations = { quick: "빠른 내기", open: "모집 중", mine: "내 계약", new: "새 글", history: "내 지갑",
  rivals: "상대 전적", ranking: "자산 랭킹", civic: "사내 정치", shop: "권한 상점", profile: "내 프로필", season: "시즌", alerts: "알림" };
export default function Treasury() {
  const [tab, select] = useState(() => {
    const key = params().get("tab");
    return Object.hasOwn(destinations, key) ? destinations[key] : "홈";
  });
  const [previous, replay] = useState(null);
  const group = play.includes(tab) ? play : personal.includes(tab) ? personal : null;
  const [focus, highlight] = useState(null);
  const [selected, open] = useState(params().get("contract"));
  const [busy, lock] = useState(false);
  const [error, warn] = useState("");
  const { wallet, ready, login, status, notify, refresh, loading, readNotice } = useWallet(tab, selected);
  function navigate(next, key = null, ref = null) {
    replay(null);
    highlight(ref);
    select(next);
    open(key);
    warn("");
    const target = Object.keys(destinations).find((k) => destinations[k] === next);
    const query = key ? "?contract=" + encodeURIComponent(key) : target ? "?tab=" + target : "";
    history.replaceState(null, "", location.pathname + query);
    window.scrollTo(0, 0);
  }
  function rematch(c) {
    navigate("빠른 내기");
    replay(c);
  }
  async function attend() {
    if (busy) return;
    lock(true);
    warn("");
    try { await request("/civic", { action: "attendance" }); }
    catch (e) { warn(e.message); }
    finally { await refresh(); lock(false); }
  }
  async function send(data) {
    if (busy) return;
    lock(true);
    warn("");
    try {
      const result = await request(
        data.action === "create" ? "/contracts" : "/contracts/" + data.id + "/actions",
        data,
      );
      navigate(data.action === "create" ? "내 계약" : tab, result.id);
      if (result.id === selected) await refresh();
    } catch (e) {
      warn(e.status ? e.message : "처리 결과를 확인할 수 없습니다. 새로고침 후 내 계약을 확인하세요.");
      await refresh();
    } finally {
      lock(false);
    }
  }
  const names = new Map(wallet?.ranking.map((m) => [m.id, m.name]));
  const name = (id) => {
    const label = names.get(id);
    if (!label) return "멤버 · " + id.slice(-4);
    return wallet.ranking.some((other) => other.id !== id && other.name === label)
      ? label + " · " + id.slice(-4) : label;
  };
  const detail = wallet?.contracts.find((c) => c.id === selected);
  return (
    <main className="treasury mx-auto max-w-6xl px-4 py-8 md:py-12">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="mb-3 h-1 w-28 rounded-full bg-linear-to-r from-rose-400 via-amber-200 to-sky-400" />
          <small className="tracking-[.2em] text-amber-200">T&B / TREASURY</small>
          <h1 className="mt-1 text-3xl font-black md:text-4xl">내기·계약</h1>
        </div>
        {wallet ? (
          <div className="treasury-actions flex flex-wrap gap-2">
            <button className="inline-flex items-center justify-center gap-1.5" aria-pressed={tab === "알림" && !selected} onClick={() => navigate("알림")}>
              <svg width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" fill="none" aria-hidden="true">
                <path d="M18 9a6 6 0 0 0-12 0c0 6-3 6-3 8h18c0-2-3-2-3-8ZM10 20q2 3 4 0" />
              </svg>
              알림
              {wallet.unread > 0 && <span className="rounded-full bg-rose-700 px-2 py-0.5 text-xs text-white">{wallet.unread > 99 ? "99+" : wallet.unread}</span>}
            </button>
            {wallet.admin && <button aria-pressed={tab === "관리자"} onClick={() => navigate("관리자")}>관리자</button>}
            <button disabled={loading || busy} onClick={() => refresh()}>새로고침</button>
            <button
              onClick={async () => {
                try {
                  await request("/logout", {});
                  location.replace(location.pathname);
                } catch {
                  warn("로그아웃 실패");
                }
              }}
            >
              로그아웃
            </button>
          </div>
        ) : (
          login?.oauth && (
            <a
              className="primary"
              href={base + "/login" + (selected ? "?contract=" + encodeURIComponent(selected) : "")}
            >
              Discord 로그인
            </a>
          )
        )}
      </div>
      {status && <p className="mb-5">{status}</p>}
      {login?.bot && !wallet && (
        <form
          className="paper mb-5"
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy) return;
            const code = new FormData(event.currentTarget).get("code").trim();
            event.currentTarget.reset();
            lock(true);
            try {
              await request("/code", { code });
              await refresh();
            } catch (e) {
              notify(e.status ? e.message : "연결을 확인하고 다시 시도하세요.");
            } finally {
              lock(false);
            }
          }}
        >
          <h2>Discord 로그인</h2>
          <p className="my-3">
            T&B 서버에서 <strong>/로그인</strong>을 입력하고 본인에게만 보이는 코드를 3분 안에 붙여넣으세요.
          </p>
          <div className="flex flex-wrap gap-2">
            <input
              className="min-w-0 flex-1"
              aria-label="일회용 로그인 코드"
              name="code"
              type="password"
              placeholder="일회용 로그인 코드"
              autoComplete="one-time-code"
              required
              maxLength={64}
            />
            <button className="primary" disabled={busy}>
              로그인
            </button>
          </div>
        </form>
      )}
      {!wallet && (
        <div className="paper mb-5">
          <h2>멤버 전용 사내 포털</h2>
          <p className="mt-2">
            Discord 인증 후 내 지갑, 권한 상점, 직책 경매와 사내 정치에 참여할 수 있습니다.
          </p>
          <p className="mt-2 text-sm">
            이벤트 참여는 선택 사항입니다. 로그인 전에는 모집 문구만 작성할 수 있습니다.
          </p>
        </div>
      )}
      {error && (
        <p className="sticky top-24 z-10 mb-4 rounded-xl bg-rose-100 p-4 text-rose-900" role="alert">
          {error}
        </p>
      )}
      <fieldset disabled={busy} className="min-w-0 space-y-5">
        {wallet && (
          <>
            <div className="ink flex flex-wrap items-center justify-between gap-2 text-sm sm:text-base">
              <b className="w-full sm:w-auto">{name(wallet.id)}</b>
              <span>
                사용 가능 <b>{money(wallet.free)}</b>
              </span>
              <span>
                예치 중 <b>{money(wallet.held)}</b>
              </span>
            </div>
            <nav aria-label="내기·계약 메뉴" className="treasury-tabs flex flex-wrap gap-2">
              {[["홈", "홈"], ["내기·계약", play[0]], ["권한 상점", "권한 상점"], ["사내 정치", "사내 정치"], ["내 정보", personal[0]]].map(([label, t]) => (
                <button key={t} aria-pressed={tab === t || group?.[0] === t || false} onClick={() => navigate(t)}>{label}</button>
              ))}
            </nav>
            {group && !selected && (
              <nav className="flex flex-wrap gap-2" aria-label="세부 메뉴">
                {group.map((t) => <button key={t} aria-pressed={tab === t} onClick={() => navigate(t)}>{t}</button>)}
              </nav>
            )}
            {!ready ? (
              <p role="status">불러오는 중…</p>
            ) : selected ? (
              detail ? (
                <Detail
                  key={selected + detail.version}
                  {...{ wallet, send, name, rematch, c: detail, back: () => navigate(tab) }}
                />
              ) : (
                <p>종료되었거나 접근 권한이 없는 계약입니다.</p>
              )
            ) : (
              <>
                {["권한 상점", "사내 정치"].includes(tab) && <Civic {...{ tab, wallet, refresh, name, focus }} />}
                {tab === "빠른 내기" && <QuickBet key={previous?.id || "new"} {...{ wallet, name, send, previous, navigate }} />}
                {tab === "내 프로필" && <Profile {...{ wallet, name, navigate }} />}
                {tab === "시즌" && <Season {...{ wallet, name, navigate }} />}
                {tab === "알림" && <Inbox {...{ wallet, readNotice, navigate, loading, refresh }} />}
                {["홈", "모집 중", "내 계약", "내 지갑", "자산 랭킹", "상대 전적", "관리자"].includes(tab) && (
                  <WalletLists {...{ wallet, tab, name, navigate, refresh, loading, attend, rematch }} />
                )}
              </>
            )}
          </>
        )}
        {(!wallet || tab === "새 글") && <Composer {...{ wallet, send }} />}
      </fieldset>
    </main>
  );
}

export function TreasuryArchive() {
  const [items, set] = useState([]);
  useEffect(() => {
    request("/archive")
      .then(set)
      .catch(() => set([]));
  }, []);
  return (
    items.length > 0 && (
      <section className="mt-12 space-y-4">
        <h2 className="text-2xl font-bold">멤버 공개 계약</h2>
        {items.map((c, i) => (
          <p key={i} className="break-words rounded-xl border border-white/20 p-4">
            {c.title} · {types[c.kind]} · {c.count}명 · {date(c.finished)}
          </p>
        ))}
      </section>
    )
  );
}
