import { useState } from "react";
import { money, date } from "./contractUtils";

function AssetChart({ trend, change }) {
  const [index, select] = useState(trend.length - 1);
  const values = trend.map((t) => t.value);
  const low = Math.min(...values), high = Math.max(...values);
  const x = (i) => 10 + (i * 580) / (trend.length - 1);
  const y = (v) => high === low ? 74 : 133 - ((v - low) * 118) / (high - low);
  const line = trend.map(({ value }, i) => x(i) + "," + y(value)).join(" ");
  const point = trend[index];
  return (
    <section className="ink relative overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2>총자산 추이</h2>
        <span className="text-sm text-slate-300">최근 30일　<b>{change > 0 ? "+" : ""}{money(change)}</b></span>
      </div>
      <div className="mt-5 flex items-baseline gap-3">
        <strong className="text-3xl tabular-nums">{money(point.value)}</strong>
        <small className="text-slate-300">{point.date} · 한국 시간</small>
      </div>
      <div className="relative mt-3 rounded-lg focus-within:ring-2 focus-within:ring-amber-200">
        <svg className="h-40 w-full" viewBox="0 0 600 150" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="asset-fill" x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="#69dbc1" stopOpacity=".38" />
              <stop offset="1" stopColor="#69dbc1" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[15, 74, 133].map((v) => <path key={v} d={`M10 ${v}H590`} stroke="#ffffff27" strokeDasharray="4 5" />)}
          <polygon points={`10,150 ${line} 590,150`} fill="url(#asset-fill)" />
          <polyline points={line} stroke="#79e4ce" vectorEffect="non-scaling-stroke" strokeWidth="2.5" fill="none" />
          <path d={`M${x(index)} 0V150`} stroke="#ffe3a6" strokeDasharray="3 4" />
          <circle cx={x(index)} cy={y(point.value)} r="6" stroke="#131d2d" strokeWidth="2" fill="#ffe3a6" />
        </svg>
        <input type="range" min="0" max={trend.length - 1} value={index} aria-label="총자산 조회 날짜"
          aria-valuetext={point.date + " " + money(point.value)}
          onChange={(e) => select(+e.target.value)} className="absolute inset-0 !m-0 h-full cursor-ew-resize !p-0 opacity-0" />
      </div>
      <div className="flex justify-between text-xs text-slate-300">
        <span>{trend[0].date.slice(5)}</span><span>좌우로 움직여 날짜 선택</span><span>오늘</span>
      </div>
    </section>
  );
}

function Achievements({ profile: p }) {
  const badges = [
    ["첫 출석", "출석", p.attendance, 1, "일"],
    ["꾸준한 발걸음", "누적 출석", p.attendance, 7, "일"],
    ["대화의 중심", "음성 보상 인정", p.hours, 10, "시간"],
    ["약속 이행", "계약 정산", p.completed, 1, "건"],
    ["첫 승리", "개인전 단독 1위 또는 팀 승리", p.record.wins, 1, "회"],
    ["첫 취임", "직책 낙찰", p.terms, 1, "회"],
  ];
  const earned = badges.filter(([, , n, goal]) => n >= goal).length;
  return (
    <section className="paper">
      <div className="flex items-center justify-between">
        <h2>내 업적</h2><span className="text-sm font-bold text-teal-800">{earned} / {badges.length} 달성</span>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {badges.map(([title, label, n, goal, unit]) => (
          <article key={title} className={`rounded-2xl border p-4 ${n >= goal ? "border-amber-300 bg-amber-50" : "border-stone-200 bg-white/50"}`}>
            <div className="flex items-center gap-3">
              <svg viewBox="0 0 40 48" width="35" height="42" aria-hidden="true" className={n >= goal ? "text-amber-600" : "text-stone-300"}>
                <path d="M10 26L5 47l10-5 5 5 5-5 10 5-5-21" fill={n >= goal ? "#245c55" : "#d6d3d1"} />
                <circle cx="20" cy="19" r="17" fill="currentColor" />
                <circle cx="20" cy="19" r="14" fill="none" stroke="white" />
                <path d="M20 8l3.3 7 7.7 1-5.6 5.4 1.4 7.6-6.8-3.7-6.8 3.7 1.4-7.6L9 16l7.7-1Z" fill="#fff7e5" />
              </svg>
              <div><strong>{title}</strong><p className="text-sm text-stone-600">{label} {goal}{unit}</p></div>
            </div>
            <div className="mt-3 flex items-center gap-3 text-xs font-bold">
              <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={goal} aria-valuenow={Math.min(n, goal)}
                className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-stone-200">
                <div className="h-full bg-teal-700" style={{ width: Math.min(n / goal * 100, 100) + "%" }} />
              </div>
              {n >= goal ? "달성" : n + " / " + goal}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

export default function Profile({ wallet, name, navigate }) {
  const p = wallet.profile;
  const rank = 1 + wallet.ranking.filter((m) => m.total > wallet.free + wallet.held).length;
  return (
    <>
      <div className="grid gap-4 lg:grid-cols-[2fr_3fr]">
        <section className="paper">
          <small className="font-bold tracking-widest text-teal-800">MEMBER　/　내 프로필</small>
          <h2 className="mt-3">{name(wallet.id)}</h2>
          <p className="mt-1 text-sm text-stone-600">
            {p.office ? p.office.name + " · " + date(p.office.until) + "까지" : "일반 멤버"} · 자산 {rank}위
          </p>
          <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-stone-300 pt-5">
            {[["출석", p.attendance + "일"], ["음성 보상 인정", p.hours + "시간"], ["정산한 계약", p.completed + "건"],
              ["직책 낙찰", p.terms + "회"]].map(([k, v]) => <div key={k}><dt className="text-sm text-stone-600">{k}</dt><dd className="text-xl font-bold">{v}</dd></div>)}
          </dl>
          <p className="mt-5 text-sm">게임 내기　<b>{p.record.wins}승 · 공동 1위 {p.record.ties}회 · {p.record.losses}패</b></p>
        </section>
        <AssetChart trend={p.trend} change={p.change} />
      </div>
      <Achievements profile={p} />
      <section className="paper">
        <div className="flex items-center justify-between"><h2>최근 지갑 활동</h2><button onClick={() => navigate("내 지갑")}>전체 보기</button></div>
        {p.recent.map((x, i) => (
          <div className="line" key={i}>
            <span>{x.reason}
              <small className="block text-stone-600">{date(x.at)}</small></span>
            {x.delta === 0 ? <strong className="text-stone-600">계정 내 이동 · {money(x.amount)}</strong> :
              <strong className={x.delta > 0 ? "text-teal-800" : "text-rose-800"}>{x.delta > 0 ? "+" : ""}{money(x.delta)}</strong>}
          </div>
        ))}
      </section>
    </>
  );
}
