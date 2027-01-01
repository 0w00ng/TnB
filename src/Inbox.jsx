import { useState } from "react";
import { date } from "./contractUtils";

export default function Inbox({ wallet, readNotice, navigate, loading, refresh }) {
  const [saving, setSaving] = useState(false);
  const [error, warn] = useState("");
  const [onlyNew, filter] = useState(false);
  const items = wallet.notices.filter((x) => !onlyNew || !x.seen);
  async function open(item, all = false) {
    setSaving(true);
    warn("");
    try {
      if (!item.seen || all) await readNotice(item.seq, all);
      if (!all) {
        if (item.kind === "contract") navigate("알림", item.ref);
        else navigate("사내 정치", null, item.ref);
      }
    } catch {
      warn("읽음 상태를 저장하지 못했습니다. 새로고침 후 다시 시도하세요.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="paper">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2>알림센터　<span className="text-base text-teal-800">안 읽은 알림 {wallet.unread}건</span></h2>
        <div className="flex flex-wrap gap-2">
          <button aria-pressed={onlyNew} onClick={() => filter(!onlyNew)}>안 읽은 알림만</button>
          <button disabled={saving || loading || !wallet.unread || !wallet.notices.length}
            onClick={() => open(wallet.notices[0], true)}>모두 읽음</button>
        </div>
      </div>
      {error && <p role="alert" className="my-2 text-rose-800">{error}</p>}
      {!items.length && <p className="py-8 text-center text-stone-600">
        {onlyNew && wallet.next && wallet.unread ? "이전 알림을 더 불러와 주세요." : onlyNew ? "모든 알림을 읽었습니다." : "아직 도착한 알림이 없습니다."}
      </p>}
      {items.map((item) => (
        <button className="line" key={item.seq} onClick={() => open(item)} disabled={saving || loading}>
          <span className="flex min-w-0 flex-1 items-start gap-3">
            <span className={`mt-2 size-2 shrink-0 rounded-full ${item.seen ? "bg-stone-300" : "bg-teal-700"}`}>
              <span className="sr-only">{item.seen ? "읽음" : "안 읽음"}</span>
            </span>
            <span>
              <strong className={item.seen ? "font-medium text-stone-600" : "text-teal-900"}>{item.title}</strong>
              <span className="mt-1 block font-medium">{item.detail}</span>
              <small className="text-stone-600">{date(item.at)}</small>
            </span>
          </span>
          <span aria-hidden="true" className="pr-1 text-xl text-stone-500">›</span>
        </button>
      ))}
      {wallet.next && <button className="mt-4 w-full" disabled={saving || loading} onClick={() => refresh(wallet.next)}>이전 알림 더 보기</button>}
    </section>
  );
}
