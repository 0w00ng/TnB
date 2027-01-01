import { useState } from "react";

const duration = (n) =>
  n >= 86400 ? n / 86400 + "일" : n >= 3600 ? n / 3600 + "시간" : n ? n + "초" : "즉시 / 1회";
export const date = (t) => new Date(t).toLocaleString("ko-KR");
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
export function Product({ p, wallet, v, send, name, remain, label }) {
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
export function Settings({ v, send }) {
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
