export const types = {
  hire: "용병 모집",
  bet: "게임 내기",
  direct: "개인 계약",
  promise: "약속 보증금",
  physical: "실물 내기",
};
export const states = {
  open: "모집 중",
  running: "진행 중",
  done: "처리 완료",
  cancelled: "취소",
  pending: "이행 중",
  confirm: "결과 확인",
  review: "분쟁 검토",
  paid: "정산 완료",
  refunded: "반환 완료",
};
export const date = (n) => new Date(n).toLocaleString("ko-KR", { dateStyle: "medium", timeStyle: "short" });
export const money = (n) => n.toLocaleString("ko-KR") + " TBC";
export const member = (c, id) => c.people.find((p) => p.id === id);
export const roleName = (c, role) =>
  role === "payer" ? (c.workers ? "부담자" : "참가자") : c.kind === "promise" ? "확인자" : "수행자";
const total = (c) => c.amount * c.count * Math.max(1, c.workers);
export const link = (c) => location.origin + "/systems/treasury?contract=" + c.id;
export const summary = (c) =>
  c.kind === "physical"
    ? "실물 기록 · " + c.count + "명"
    : money(total(c)) +
      " · " +
      (c.workers ? c.count + "명 부담 / " + c.workers + "명 모집" : c.count + "명 참여");
export function canSubmit(c, u, id) {
  return u.state === "pending" && (!u.worker || id === (c.kind === "promise" ? c.owner : u.worker));
}
export function canConfirm(c, u, id) {
  return (
    u.state === "confirm" &&
    !u.votes?.includes(id) &&
    (!u.worker || (c.kind === "promise" ? u.worker === id : member(c, id)?.role === "payer"))
  );
}
export const invited = (c, id) => c.target === id || (c.roster?.includes(id) && !member(c, id));
export function needs(c, id) {
  return (
    (invited(c, id) && c.state === "open") || (member(c, id) && c.units.some((u) => canConfirm(c, u, id)))
  );
}
