import Operations from "./Operations";
import { types, states, date, money, member, summary, needs } from "./contractUtils";

export default function WalletLists({ wallet, tab, name, navigate, refresh, loading }) {
  const rows = (list, empty) => (
    <div className="grid gap-3 md:grid-cols-2">
      {list.length ? (
        list.map((c) => (
          <button key={c.id} className="listing" onClick={() => navigate(tab, c.id)}>
            <span>
              {types[c.kind]} ·{" "}
              {c.units.some((u) => u.state === "review")
                ? "분쟁 검토"
                : needs(c, wallet.id)
                  ? "확인 필요"
                  : states[c.state]}
            </span>
            <strong>{c.title}</strong>
            <span>{summary(c)}</span>
            <small>
              {name(c.owner)} · {c.state === "open" ? "마감 " + date(c.close) : "기한 " + date(c.due)}
            </small>
          </button>
        ))
      ) : (
        <p className="py-4 text-stone-400">{empty}</p>
      )}
    </div>
  );
  const mine = wallet?.contracts.filter((c) => member(c, wallet.id) || c.target === wallet.id || c.former);
  const review = wallet?.contracts.filter(
    (c) => c.units.some((u) => u.state === "review") && !member(c, wallet.id),
  );
  return (
    <>
      {tab === "홈" && (
        <>
          <h2>내 확인이 필요한 계약</h2>
          {rows(
            mine.filter((c) => needs(c, wallet.id)),
            "지금 확인할 요청이 없습니다.",
          )}
        </>
      )}
      {["홈", "모집 중"].includes(tab) && (
        <>
          <h2>모집 중</h2>
          {rows(
            wallet.contracts.filter((c) => c.state === "open" && !c.target),
            "모집 중인 글이 없습니다.",
          )}
        </>
      )}
      {tab === "내 계약" && rows(mine, "참여한 계약이 없습니다.")}
      {tab === "관리자" && wallet.stats && (
        <>
          {wallet.operations && <Operations wallet={wallet} />}
          <section className="paper">
            <h2>누적 운영 현황</h2>
            <p>
              참여 {wallet.stats.participants}명 · 재참여 {wallet.stats.repeat}명 · 정산 완료{" "}
              {wallet.stats.completed}건
            </p>
            {Object.entries(wallet.stats.reasons).map(([reason, n]) => (
              <p key={reason}>
                {reason} {n}건
              </p>
            ))}
          </section>
          <h2>분쟁 검토</h2>
          {rows(review, "검토할 분쟁이 없습니다.")}
          <h2>지급 정정</h2>
          {rows(
            wallet.contracts.filter((c) => c.payments?.length),
            "지급 내역이 없습니다.",
          )}
        </>
      )}
      {tab === "자산 랭킹" && (
        <section className="paper">
          <h2>총자산 · 예치액 포함</h2>
          {wallet.ranking.map((m, i) => {
            const games = mine.filter(
              (c) => c.kind === "bet" && c.units[0]?.state === "paid" && c.units[0].ranks?.[m.id],
            );
            const results = games.map((c) => c.units[0].ranks[wallet.id] - c.units[0].ranks[m.id]);
            return (
              <div className="line" key={m.id}>
                <span>
                  {i + 1}　{name(m.id)}
                  {m.id !== wallet.id && !!games.length && (
                    <small className="block">
                      내 상대 전적 · {results.filter((r) => r < 0).length}승{" "}
                      {results.filter((r) => !r).length}무 {results.filter((r) => r > 0).length}패
                    </small>
                  )}
                </span>
                <b>{money(m.total)}</b>
              </div>
            );
          })}
        </section>
      )}
      {tab === "내 지갑" && (
        <section className="paper">
          <h2>거래 내역</h2>
          {wallet.history.map((h) => (
            <button
              className="line"
              key={h.seq}
              disabled={!h.contract}
              onClick={() => navigate(tab, h.contract)}
            >
              <span>
                {h.reason} ·{" "}
                {h.bucket === "held" ? "예치" : h.bucket === "auction" ? "경매 예치" : "사용 가능"}
                <br />
                <small>{date(h.at)}</small>
              </span>
              <span>
                {h.delta > 0 ? "+" : ""}
                {money(h.delta)}
                <br />
                <small>잔액 {money(h.balance)}</small>
              </span>
            </button>
          ))}
        </section>
      )}
      {wallet.next && (
        <button className="w-full" disabled={loading} onClick={() => refresh(wallet.next)}>
          {loading ? "불러오는 중…" : tab === "내 지갑" ? "거래 내역 더 보기" : "계약 더 보기"}
        </button>
      )}
    </>
  );
}
