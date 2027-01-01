import { useMemo } from "react";

const memberChartColors = {
  김영웅: "#E85D75",
  김준범: "#F2A65A",
  김지헌: "#F6D365",
  조윤성: "#7BC96F",
  이병하: "#4DB6D7",
  조성범: "#4F6BED",
  남궁홍주: "#9B5DE5",
  권우철: "#F15BB5",
};

const fallbackChartColors = ["#E85D75", "#F2A65A", "#F6D365", "#7BC96F", "#4DB6D7", "#4F6BED", "#9B5DE5", "#F15BB5"];

function getMemberChartColor(name = "") {
  if (memberChartColors[name]) return memberChartColors[name];
  const index = [...name].reduce((sum, char) => sum + char.charCodeAt(0), 0) % fallbackChartColors.length;
  return fallbackChartColors[index];
}

export default function VoiceChart({ ranking, range }) {
  const chartRows = useMemo(() => {
    const source = ranking.map((item) => ({
      label: item.displayName,
      value: item.totalSeconds,
      valueLabel: item.totalTimeLabel,
      detail: `${item.sessionCount}회 · ${item.mainChannel}`,
    }));
    const maxValue = Math.max(...source.map((item) => item.value), 0);
    return source.slice(0, 7).map((item, index) => ({
      ...item,
      color: getMemberChartColor(item.label),
      percent: maxValue ? Math.max(10, Math.round((item.value / maxValue) * 100)) : 0,
    }));
  }, [ranking]);

  const chartTitle = "Member Activity Chart";
  const chartDescription = "선택한 기간의 멤버별 누적 체류시간입니다.";

  return (
    <div className="p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-serif text-3xl text-[#18212F]">{chartTitle}</h2>
          <p className="mt-3 text-sm leading-7 text-[#1F2428]/60">{chartDescription}</p>
        </div>
        <span className="rounded-full border border-[#1F2428]/10 bg-[#ECE7DF]/70 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-[#1F2428]/55">
          {range}
        </span>
      </div>
      {chartRows.length ? (
        <>
          <div className="mt-8 flex h-56 items-end gap-3 border-b border-[#1F2428]/12 pb-0">
            {chartRows.map((item) => (
              <div key={item.label} className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end">
                <div className="mb-3 text-center opacity-0 transition group-hover:opacity-100">
                  <p className="whitespace-nowrap rounded-full border border-[#1F2428]/10 bg-[#F8F4EE] px-2 py-1 text-[10px] font-semibold text-[#1F2428]/70 shadow-sm">
                    {item.valueLabel}
                  </p>
                </div>
                <div
                  className="relative flex w-full items-end justify-center overflow-hidden rounded-t-full transition-all duration-500"
                  style={{
                    height: `${item.percent}%`,
                    background: `linear-gradient(180deg, ${item.color}, rgba(255,255,255,0.22))`,
                  }}
                >
                  <span className="mb-3 max-w-full truncate px-1 text-[11px] font-bold text-[#111827] drop-shadow-[0_1px_0_rgba(255,255,255,0.45)] [writing-mode:vertical-rl] sm:[writing-mode:horizontal-tb]">
                    {item.label}
                  </span>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-5 grid gap-4">
            {chartRows.map((item) => (
              <div key={item.label} className="grid gap-2 text-sm">
                <div className="grid grid-cols-[1fr_auto] items-center gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
                    <span className="truncate font-semibold text-[#18212F]">{item.label}</span>
                  </div>
                  <span className="whitespace-nowrap text-[#1F2428]/58">{item.valueLabel} · {item.detail}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-[#ECE7DF]">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${item.percent}%`,
                      background: `linear-gradient(90deg, ${item.color}, rgba(79,107,237,0.62))`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className="mt-8 rounded-2xl border border-[#1F2428]/10 bg-[#ECE7DF]/45 p-6 text-sm text-[#1F2428]/55">
          선택한 기간에 표시할 차트 데이터가 없습니다.
        </div>
      )}
    </div>
  );
}
