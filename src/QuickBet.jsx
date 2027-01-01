import { useRef, useState } from "react";
import { date, money } from "./contractUtils";

function shuffle(ids) {
  const list = [...ids];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

export function Teams({ teams, name }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {teams.map((team, i) => (
        <div key={i} className={`min-w-0 rounded-2xl p-4 ${i ? "bg-orange-100 text-orange-950" : "bg-teal-100 text-teal-950"}`}>
          <strong>{i ? "B" : "A"}팀</strong>
          {team.map((id) => <p key={id} className="mt-1 text-sm">{name(id)}</p>)}
        </div>
      ))}
    </div>
  );
}

export default function QuickBet({ wallet, send, name, previous, navigate }) {
  const [count, size] = useState(previous?.count ?? 2);
  const [picked, choose] = useState(previous?.roster ?? previous?.people.map((p) => p.id) ?? [wallet.id]);
  const [amount, price] = useState(previous?.amount ?? 100);
  const [game, title] = useState(previous?.game ?? "");
  const [minutes, duration] = useState(30);
  const [start, reset] = useState(Date.now);
  const key = useRef(null);
  const complete = picked.length === count;
  const teams = previous ? previous.teams : complete ? [picked.slice(0, count / 2), picked.slice(count / 2)] : null;
  const close = start + minutes * 60000;
  const due = close + 24 * 3600000;
  const rule = previous?.rule ?? "승리한 팀이 예치금 전액을 균등하게 나눕니다.";
  function change(list) {
    key.current = null;
    choose(list);
  }
  function submit(e) {
    e.preventDefault();
    if (Date.now() >= close) {
      reset(Date.now());
      key.current = null;
      window.alert("모집 마감이 지나 기한을 갱신했습니다. 다시 확인하세요.");
      return;
    }
    if (!window.confirm("내 지갑에서 " + money(amount) + "를 예치하고 초대를 보낼까요?")) return;
    send({
      action: "create", kind: "bet", count, amount, game, rule, close, due, roster: picked, teams,
      title: previous?.title ?? game.trim() + " · " + count / 2 + " 대 " + count / 2,
      rounds: previous?.rounds ?? 1, requestId: key.current ??= crypto.randomUUID(),
    });
  }
  return (
    <form onSubmit={submit} onChange={() => (key.current = null)} className="grid items-start gap-4 lg:grid-cols-[1.25fr_1fr]">
      <section className="paper space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2>{previous ? "복수전" : "빠른 내기"}</h2>
          {previous && <button type="button" onClick={() => navigate("빠른 내기")}>새로 구성</button>}
        </div>
        {previous ? (
          <p>이전 경기의 멤버와 조건을 그대로 불러왔습니다. 모두 다시 동의해야 시작합니다.</p>
        ) : (
          <div className="grid grid-cols-4 gap-1">
            {[1, 2, 3, 4].map((n) => (
              <button key={n} type="button" className="!px-1" aria-pressed={count === n * 2}
                onClick={() => { size(n * 2); change(picked.slice(0, n * 2)); }}>{n} 대 {n}</button>
            ))}
          </div>
        )}
        <label>게임
          <input required maxLength={60} value={game} readOnly={!!previous} placeholder="게임 이름" onChange={(e) => title(e.target.value)} />
        </label>
        {!previous && <>
          <h3 className="font-bold">함께할 멤버 · 본인 포함 {picked.length}/{count}명</h3>
          {wallet.ranking.length < count && <p className="text-sm text-stone-600">
            지갑을 개설한 멤버가 {count - wallet.ranking.length}명 더 필요합니다. Discord에서 /내기를 실행하면 지갑이 열립니다.
          </p>}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {wallet.ranking.filter((m) => m.id !== wallet.id).map(({ id }) => (
              <button type="button" className="!px-2" key={id} aria-pressed={picked.includes(id)} disabled={complete && !picked.includes(id)}
                onClick={() => change(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id])}>{name(id)}</button>
            ))}
          </div>
        </>}
        {teams ? <Teams {...{ teams, name }} /> : previous && <p>{picked.map(name).join(" / ")}</p>}
        {!previous && count > 2 && <button type="button" disabled={!complete} onClick={() => change(shuffle(picked))}>무작위 팀 편성</button>}
      </section>
      <section className="paper space-y-4">
        <label>인당 TBC
          <input type="number" required min="1" max="100000" value={amount} readOnly={!!previous}
            onChange={(e) => price(Number(e.target.value) || "")} />
        </label>
        {!previous && <div className="flex flex-wrap gap-2">
          {[50, 100, 200].map((n) => <button type="button" key={n} aria-pressed={amount === n}
            onClick={() => { price(n); key.current = null; }}>{n} TBC</button>)}
        </div>}
        <label>모집 마감
          <select value={minutes} onChange={(e) => { duration(+e.target.value); reset(Date.now()); }}>
            {[10, 30, 60, 180].map((n) => <option key={n} value={n}>{n}분 후</option>)}
          </select>
        </label>
        <p className="text-sm leading-6">{previous?.rounds ?? 1}판 · {rule}<br />다시 하기는 제외하고 기한 내 재경기합니다.
          {teams && <><br />무승부는 전원 취소로 반환합니다.</>}<br />마감 {date(close)}<br />결과 제출 {date(due)}까지</p>
        <div className="ink"><p>전체 예치 예정액</p><b className="text-2xl">{money(amount * count)}</b></div>
        <p className="text-sm text-stone-600">초대받은 멤버는 수락 시 예치합니다. 모집이 만료되거나 누군가 거절하면 전액 반환됩니다.</p>
        <button className="primary w-full" disabled={!complete || !amount || !game.trim() || amount > wallet.free}>
          {amount > wallet.free ? "잔액 부족" : money(amount || 0) + " 예치하고 초대"}
        </button>
      </section>
    </form>
  );
}
