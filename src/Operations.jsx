import { money } from "./contractUtils";

export default function Operations({ wallet }) {
  const o = wallet.operations;
  const supply = o.issued - o.burned + o.refunded;
  const deposited = o.held + o.auction;
  const difference = supply - o.free - deposited;
  const groups = [
    ["사용 가능", o.free, "bg-teal-300"],
    ["계약 예치", o.held, "bg-amber-200"],
    ["경매 예치", o.auction, "bg-sky-300"],
  ];
  return (
    <section className="space-y-4">
      <div className="ink">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2>TBC 운영 대시보드</h2>
          <span className={difference ? "text-rose-200" : "text-teal-200"}>
            {difference ? "수급 차이 " + money(difference) : "발행·소각·보유 합계 일치"}
          </span>
        </div>
        <dl className="mt-6 grid grid-cols-2 gap-5 md:grid-cols-4">
          {[["유통량", supply], ["누적 발행", o.issued], ["순소각", o.burned - o.refunded], ["예치 합계", deposited]]
            .map(([title, n]) => <div key={title}><dt className="text-sm text-slate-300">{title}</dt>
              <dd className="mt-1 text-xl font-bold tabular-nums">{money(n)}</dd></div>)}
        </dl>
        <div className="mt-6 flex h-3 overflow-hidden rounded-full bg-white/15">
          {groups.map(([label, n, color]) => <div key={label} className={color} style={{ width: (supply ? n / supply * 100 : 0) + "%" }} />)}
        </div>
        <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
          {groups.map(([label, n, color]) => <span key={label}>
            <i className={"mr-2 inline-block size-2.5 rounded-full " + color} />{label}　{money(n)}</span>)}
        </div>
        <p className="mt-4 text-sm text-slate-300">총소각 {money(o.burned)}에서 실행 실패 환불 {money(o.refunded)}를 차감했습니다.</p>
      </div>
      <div className="paper">
        <h2>Discord 처리 현황</h2>
        <dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[["공지 대기", o.pending], ["효과 복구 대기", o.restoring], ["공지 실패 누적", o.failedJobs], ["권한 실행 실패 누적", o.failedActions]]
            .map(([label, n]) => <div key={label} className="flex justify-between gap-2 rounded-xl bg-stone-200/60 p-3">
              <dt>{label}</dt><dd className={n ? "font-bold text-amber-900" : "text-stone-600"}>{n}건</dd></div>)}
        </dl>
      </div>
    </section>
  );
}
