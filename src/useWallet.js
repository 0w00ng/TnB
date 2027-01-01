import { useCallback, useEffect, useRef, useState } from "react";
import { request } from "./api/treasury";

const scopes = {
  홈: "home", "모집 중": "open", "내 계약": "mine", "내 지갑": "history",
  "상대 전적": "ranking", "자산 랭킹": "ranking", 관리자: "admin", "내 프로필": "profile", 시즌: "season", 알림: "notifications",
};

export function useWallet(tab, selected) {
  const scope = selected ? "detail" : scopes[tab] || "summary";
  const path = "/wallet?scope=" + scope + (selected ? "&contract=" + encodeURIComponent(selected) : "");
  const [page, setPage] = useState(null);
  const [login, allow] = useState(null);
  const [status, notify] = useState("인증 상태를 확인하고 있습니다.");
  const [loading, setLoading] = useState(false);
  const active = useRef(null);

  const refresh = useCallback(async (before) => {
    if (active.current?.path === path && active.current.before === before) return;
    active.current?.controller.abort();
    const controller = new AbortController();
    const { signal } = controller;
    active.current = { path, before, controller };
    setLoading(true);
    try {
      const wallet = await request(path + (before ? "&before=" + before : ""), undefined, signal);
      if (signal.aborted) return;
      setPage((previous) => {
        if (!before || previous?.path !== path || previous.wallet.id !== wallet.id) return { path, wallet };
        return {
          path,
          wallet: {
            ...wallet,
            contracts: [...previous.wallet.contracts, ...wallet.contracts],
            history: [...previous.wallet.history, ...wallet.history],
            notices: wallet.notices && [...previous.wallet.notices, ...wallet.notices],
          },
        };
      });
      notify("");
      allow(false);
    } catch (e) {
      if (signal.aborted) return;
      const denied = e.status === 401 || e.status === 403;
      if (before && !denied) {
        notify("목록을 불러오지 못했습니다. 다시 시도하세요.");
        return;
      }
      setPage(null);
      const methods = denied ? await request("/methods", undefined, signal).catch(() => null) : null;
      if (signal.aborted) return;
      allow(methods);
      notify(
        new URLSearchParams(location.search).get("auth") === "failed"
          ? "디스코드 인증에 실패했습니다. 서버 가입 상태를 확인하세요."
          : e.status === 401
            ? "T&B 서버 멤버는 로그인 후 계약을 게시할 수 있습니다."
            : "계약 서버 연결 대기 중입니다. 지금은 모집글 작성과 복사만 가능합니다.",
      );
    } finally {
      if (!signal.aborted) {
        active.current = null;
        setLoading(false);
      }
    }
  }, [path]);
  useEffect(() => {
    refresh();
    return () => {
      active.current?.controller.abort();
      active.current = null;
    };
  }, [refresh]);
  async function readNotice(seq, all) {
    const { unread } = await request("/notifications/read", { seq, all });
    setPage((previous) => {
      if (previous?.path !== path || previous.wallet.id !== page.wallet.id) return previous;
      const notices = previous.wallet.notices.map((x) =>
        (all ? x.seq <= seq : x.seq === seq) ? { ...x, seen: 1 } : x);
      return { path, wallet: { ...previous.wallet, notices, unread } };
    });
  }
  return { wallet: page?.wallet, ready: page?.path === path, login, status, notify, refresh, loading, readNotice };
}
