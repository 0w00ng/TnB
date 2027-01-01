import { useState } from "react";

const label = (month) => month.slice(0, 4) + "년 " + Number(month.slice(-2)) + "월";
const points = (n) => n.toLocaleString("ko-KR") + "점";

export default function Season({ wallet, name, navigate }) {
  const { months, current } = wallet.season;
  const [choice, choose] = useState(null);
  const selected = months[choice] ? choice : current;
  const rows = months[selected];
  const past = Object.keys(months).filter((month) => month !== current);
  const own = rows.find((row) => row.id === wallet.id);
  const top = rows[0]?.score || 0;
  const [search, filter] = useState("");
  const matches = rows.filter((row) => name(row.id).toLowerCase().includes(search.trim().toLowerCase()));
  function select(month) {
    choose(month);
    filter("");
  }
  return (
    <>
      <section className="ink grid items-center gap-6 md:grid-cols-[1.2fr_1fr]">
        <div>
          <small className="font-bold tracking-[.18em] text-amber-200">T&B　/　{selected === current ? "진행 중" : "종료된 시즌"}</small>
          <div className="mt-2 flex flex-wrap items-center gap-4">
            <h2 className="!text-3xl">{label(selected)} 시즌</h2>
            <select aria-label="시즌 선택" className="!m-0 !w-auto !rounded-full !bg-slate-800 !py-2 !text-sm"
              value={selected} onChange={(e) => select(e.target.value)}>
              {Object.keys(months).map((m) => <option key={m} value={m}>{label(m)}</option>)}
            </select>
          </div>
          <p className="mt-4 text-sm leading-6 text-slate-300">
            출석과 음성 활동으로 받은 1 TBC가 1점입니다.<br />
            매월 1일 0시(한국 시간)에 새 시즌이 시작되며 지갑 잔액은 유지됩니다.
          </p>
        </div>
        <div className="rounded-2xl border border-white/15 bg-white/5 p-5">
          <div className="flex items-center justify-between">
            <span>내 순위　<b>{own ? own.rank + "위" : "기록 없음"}</b></span>
            <strong className="text-2xl text-teal-200">{points(own?.score || 0)}</strong>
          </div>
          <div className="my-3 h-2 overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-teal-300" style={{ width: (own ? own.score / top * 100 : 0) + "%" }} />
          </div>
          <div className="flex justify-between text-sm text-slate-300">
            <span>참여 {rows.length}명</span>
            {top > 0 && <span>{own?.rank === 1 ? (selected === current ? "현재 1위" : "최종 1위") : "1위까지 " + points(top - (own?.score || 0))}</span>}
          </div>
        </div>
      </section>
      <div className="grid items-start gap-4 lg:grid-cols-[1.5fr_1fr]">
        <section className="paper">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2>월간 랭킹</h2>
            <input className="!m-0 !w-40 !max-w-full !py-2" type="search" placeholder="멤버 검색"
              aria-label="시즌 멤버 검색" value={search} onChange={(e) => filter(e.target.value)} />
          </div>
          {!rows.length && <div className="py-8 text-center">
            <p className="mb-4 text-stone-600">이번 달에는 아직 활동 기록이 없습니다.</p>
            <button className="primary" onClick={() => navigate("사내 정치")}>출석하러 가기</button>
          </div>}
          {rows.length > 0 && !matches.length && <p className="my-5">일치하는 멤버가 없습니다.</p>}
          {matches.map(({ rank, id, score }) => (
            <div key={id} className="mt-3 flex items-center gap-3 border-t border-stone-200 pt-3">
              <span className={`grid size-9 shrink-0 place-items-center rounded-full font-bold ${rank === 1 ? "bg-amber-200" : rank <= 3 ? "bg-stone-200" : ""}`}>{rank}</span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{name(id)} {id === wallet.id && <small className="text-teal-800">· 나</small>}</p>
                <div className="mt-2 h-1 rounded-full bg-stone-200">
                  <div className="h-full rounded-full bg-teal-700" style={{ width: (score / top * 100) + "%" }} />
                </div>
              </div>
              <strong className="tabular-nums">{points(score)}</strong>
            </div>
          ))}
        </section>
        <section className="paper">
          <div className="flex items-center gap-3">
            <svg width="36" height="36" viewBox="0 0 48 48" fill="none" stroke="#976115" strokeWidth="2.4" aria-hidden="true">
              <path d="M13 10H5q0 14 12 14m18-14h8q0 14-12 14M24 30v10M14 42h20" />
              <path fill="#ffe0a3" d="M12 6h24q0 24-12 24T12 6Z" />
              <path fill="#976115" stroke="none" d="m24 10 2 4 5 1-4 3 1 5-4-2-4 2 1-5-4-3 5-1Z" />
            </svg>
            <h2>명예의 전당</h2>
          </div>
          <p className="mt-3 text-sm text-stone-600">지난 시즌의 1위와 공동 1위를 기록합니다.</p>
          {!past.length && <p className="mt-5">첫 시즌이 끝나면 이곳에 이름이 올라옵니다.</p>}
          {past.map((month) => {
            const leaders = months[month].filter((row) => row.rank === 1);
            return (
              <button key={month} className="line" onClick={() => select(month)}>
                <span className="min-w-0 flex-1"><small className="block text-stone-600">{label(month)} · {leaders.length > 1 ? "공동 1위" : "1위"}</small>
                  {leaders.map((row) => name(row.id)).join(", ")}</span>
                <strong className="text-amber-900">{points(leaders[0].score)} ›</strong>
              </button>
            );
          })}
        </section>
      </div>
    </>
  );
}
