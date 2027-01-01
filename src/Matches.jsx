import { useState } from "react";
import { date, money } from "./contractUtils";

const signed = (v) => (v > 0 ? "+" : "") + money(v);
const run = (n) => n === 0 ? "연속 기록 없음" : n > 0 ? n + "연승" : -n + "연패";
const result = (r) => r.wins + "승 " + r.ties + "무 " + r.losses + "패";

export function Rivals({ wallet, name, navigate, rematch }) {
  const { opponents, overall } = wallet.matches;
  const [choice, pick] = useState(null);
  const rival = opponents.find((p) => p.id === choice) || opponents[0];
  if (!rival) return (
    <div className="paper space-y-4">
      <h2>상대 전적</h2>
      <p>첫 게임 내기를 정산하면 상대 전적과 손익을 볼 수 있습니다.</p>
      <button className="primary" onClick={() => navigate("빠른 내기")}>첫 내기 시작</button>
    </div>
  );
  const top = (key) => {
    const value = Math.max(...opponents.map((p) => p[key]));
    return value ? opponents.filter((p) => p[key] === value).map((p) => name(p.id)).join(", ") : "없음";
  };
  const last = wallet.contracts.find((c) => c.id === rival.recent[0].id);
  return (
    <>
      <section className="ink grid gap-4 md:grid-cols-3">
        <div><small>나의 라이벌 · 최다 대결</small><h2>{top("count")}</h2></div>
        <div><small>나의 천적 · 최다 패배</small><h2>{top("losses")}</h2></div>
        <div><small>전체 게임 · {signed(overall.net)}</small><h2>{run(overall.run)}</h2>
          <p className="text-sm">최고 {overall.best}연승 · 최장 {overall.worst}연패</p></div>
      </section>
      <section className="paper space-y-4">
        <h2>상대 전적</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {opponents.map((peer) => <button className="!px-2" key={peer.id} aria-pressed={rival.id === peer.id}
            onClick={() => pick(peer.id)}>{name(peer.id)} · {peer.count}전</button>)}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-teal-50 p-4 text-teal-950">
          <div><strong className="text-lg">{result(rival)} · 승률 {Math.round(rival.wins / rival.count * 100)}%</strong>
            <p>{run(rival.run)} · 손익 {signed(rival.net)}</p></div>
          {last && last.count <= 8 && <button className="primary" onClick={() => rematch(last)}>복수전</button>}
        </div>
        <p className="text-sm text-stone-600">같은 팀은 제외합니다. 손익은 이 상대와 겨룬 경기에서 내 지갑에 생긴 순변동입니다.</p>
        <h3 className="font-bold">최근 대결</h3>
        {rival.recent.map((g) => (
          <button className="line" key={g.id} onClick={() => navigate("상대 전적", g.id)}>
            <span>{g.game}<small className="block">{date(g.at)}</small></span>
            <strong>{g.outcome > 0 ? "승" : g.outcome < 0 ? "패" : "무"} · {signed(g.amount)} ›</strong>
          </button>
        ))}
      </section>
    </>
  );
}

export function Recap({ season, month, name }) {
  const mine = season.recap[month];
  const club = Object.entries(season.club[month] || {});
  const partner = Object.entries(mine?.partners || {}).sort((a, b) => b[1] - a[1]);
  function best(key, sign, suffix) {
    const n = Math.max(0, ...club.map(([, m]) => m[key] * sign));
    if (!n) return "기록 없음";
    return club.filter(([, m]) => m[key] * sign === n).map(([id]) => name(id)).join(", ") + " · " + (sign * n) + suffix;
  }
  return (
    <section className="paper space-y-4">
      <h2>{Number(month.slice(-2))}월 게임 결산</h2>
      {mine ? (
        <div className="grid gap-3 md:grid-cols-3">
          <div><small>내 전적 · 개인전 공동 1위는 무승부</small><p className="font-bold">{result(mine)}</p></div>
          <div><small>내 순손익</small><p className="font-bold">{signed(mine.net)}</p></div>
          <div><small>가장 많이 함께한 멤버</small><p className="font-bold">
            {partner.filter((p) => p[1] === partner[0][1]).map(([id]) => name(id)).join(", ")} · {partner[0]?.[1]}회
          </p></div>
        </div>
      ) : <p>이번 달 정산한 게임 내기가 없습니다.</p>}
      <p className="text-sm text-stone-600">멤버 기록은 전원이 결과 공개에 동의한 경기만 집계합니다.</p>
      {!!club.length && <div className="grid gap-3 sm:grid-cols-2">
        {[["최다 승리", best("wins", 1, "승")], ["최장 연승", best("best", 1, "연승")],
          ["최대 수익", best("net", 1, " TBC")], ["최대 손실", best("net", -1, " TBC")]].map(([label, value]) => (
          <div key={label} className="rounded-xl bg-stone-100 p-4"><small>{label}</small><p className="font-bold">{value}</p></div>
        ))}
      </div>}
    </section>
  );
}
