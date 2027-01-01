import { useEffect, useState } from "react";
import {
  getVoiceLedgerEventUrl,
  fetchActiveVoiceSessions,
  fetchRecentVoiceSessions,
  fetchVoiceRanking,
  fetchVoiceSummary,
} from "./api/voiceLedgerApi.js";

async function overview(_, signal) {
  const [summary, recent, active] = await Promise.all([
    fetchVoiceSummary(signal), fetchRecentVoiceSessions(signal), fetchActiveVoiceSessions(signal),
  ]);
  return { summary, recent, active };
}

function useVoiceRequest(fetchData, key, revision) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (document.hidden) return;
    const controller = new AbortController();
    const { signal } = controller;
    fetchData(key, signal)
      .then((data) => {
        if (!signal.aborted) setResult({ key, data, status: "connected" });
      })
      .catch(() => {
        if (!signal.aborted) {
          controller.abort();
          setResult({ key, status: "failed" });
        }
      });
    return () => controller.abort();
  }, [fetchData, key, revision]);
  return result?.key === key ? result : null;
}

export function useVoiceLedger(range) {
  const [revision, refresh] = useState(0);
  useEffect(() => {
    let source, timer;
    // One channel move emits both leave and join events.
    function schedule() {
      if (document.hidden || timer) return;
      timer = setTimeout(() => {
        timer = null;
        refresh((n) => n + 1);
      }, 150);
    }
    function stop() {
      clearTimeout(timer);
      timer = null;
      source?.close();
    }
    function connect() {
      stop();
      if (document.hidden) return;
      source = new EventSource(getVoiceLedgerEventUrl());
      source.addEventListener("voice-ledger-update", schedule);
    }
    function sync() {
      connect();
      refresh((n) => n + 1);
    }
    connect();
    const poll = setInterval(schedule, 60000);
    document.addEventListener("visibilitychange", sync);
    return () => {
      stop();
      clearInterval(poll);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  const common = useVoiceRequest(overview, "overview", revision);
  const ranks = useVoiceRequest(fetchVoiceRanking, range, revision);
  const failed = common?.status === "failed" || ranks?.status === "failed";
  return {
    summary: common?.data?.summary,
    recent: common?.data?.recent ?? [],
    active: common?.data?.active ?? [],
    ranking: ranks?.data ?? [],
    status: failed ? "failed" : common && ranks ? "connected" : "loading",
  };
}
