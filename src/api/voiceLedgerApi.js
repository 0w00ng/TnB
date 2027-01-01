const API_BASE_URL = import.meta.env.VITE_VOICE_LEDGER_API_URL || "";

export function getVoiceLedgerEventUrl() {
  return `${API_BASE_URL}/api/voice/events`;
}

async function request(path, signal) {
  const response = await fetch(`${API_BASE_URL}${path}`, { signal });

  if (!response.ok) {
    throw new Error(`Voice Ledger API request failed: ${response.status}`);
  }

  return response.json();
}

export function fetchVoiceSummary(signal) {
  return request("/api/voice/summary", signal);
}

export function fetchVoiceRanking(range = "today", signal) {
  return request(`/api/voice/ranking?range=${encodeURIComponent(range)}`, signal);
}

export function fetchRecentVoiceSessions(signal) {
  return request("/api/voice/sessions/recent", signal);
}

export function fetchActiveVoiceSessions(signal) {
  return request("/api/voice/active", signal);
}

export function fetchChannelStats(range = "week") {
  return request(`/api/voice/channels?range=${encodeURIComponent(range)}`);
}
