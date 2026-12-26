/** Network counters are byte rates, as returned by the desktop status API. */
export type PerfSnapshot = {
  cpuPercent: number | null;
  memoryPercent: number | null;
  netDownBps: number | null;
  netUpBps: number | null;
};

const MB = 1024 * 1024;
const units = ["B", "KB", "MB", "GB", "TB"];

function rateParts(bps: number) {
  let value = Number.isFinite(bps) ? Math.max(0, bps) : 0;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index++;
  }
  return { value: Number(value.toFixed(index ? 1 : 0)), unit: units[index] };
}

export function formatTransferRate(bps: number): string {
  const { value, unit } = rateParts(bps);
  return `${value} ${unit}/s`;
}

export function perfWidgetSummary(
  perf: PerfSnapshot,
): { text: string; highLoad: boolean } | null {
  const {
    cpuPercent: cpu,
    memoryPercent: memory,
    netDownBps: down,
    netUpBps: up,
  } = perf;
  const fast = down != null && down >= 5 * MB;
  const busy = cpu != null && cpu >= 80;
  const pressure = memory != null && memory >= 85;
  if (!fast) {
    if (cpu != null && (busy || !pressure))
      return { text: `CPU ${Math.round(cpu)}%`, highLoad: busy };
    if (memory != null)
      return { text: `MEM ${Math.round(memory)}%`, highLoad: pressure };
  }
  if (down == null && up == null) return null;
  const { value, unit } = rateParts(down ?? up ?? 0);
  return {
    text: `${down != null ? "↓" : "↑"}${value}${unit[0]}`,
    highLoad: fast,
  };
}
