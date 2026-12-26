import { describe, expect, it } from "vitest";
import {
  formatTransferRate,
  perfWidgetSummary,
  type PerfSnapshot,
} from "./perf";

const empty: PerfSnapshot = {
  cpuPercent: null,
  memoryPercent: null,
  netDownBps: null,
  netUpBps: null,
};
const MB = 1024 * 1024;

describe("performance widget", () => {
  it.each([
    [0, "0 B/s"],
    [1023, "1023 B/s"],
    [640 * 1024, "640 KB/s"],
    [12.4 * MB, "12.4 MB/s"],
    [1024 * MB, "1 GB/s"],
  ] as const)("formats %i bytes per second", (bps, text) => {
    expect(formatTransferRate(bps)).toBe(text);
  });

  it("distinguishes missing data from a real zero", () => {
    expect(perfWidgetSummary(empty)).toBeNull();
    expect(perfWidgetSummary({ ...empty, cpuPercent: 0 })).toEqual({
      text: "CPU 0%",
      highLoad: false,
    });
    expect(perfWidgetSummary({ ...empty, memoryPercent: 43 })).toEqual({
      text: "MEM 43%",
      highLoad: false,
    });
    expect(perfWidgetSummary({ ...empty, netUpBps: 9 * MB })).toEqual({
      text: "↑9M",
      highLoad: false,
    });
  });

  it("emphasizes the metric that crossed its threshold", () => {
    const normal = {
      cpuPercent: 42,
      memoryPercent: 84,
      netDownBps: 5 * MB - 1,
      netUpBps: 0,
    };
    expect(perfWidgetSummary(normal)).toEqual({
      text: "CPU 42%",
      highLoad: false,
    });
    expect(perfWidgetSummary({ ...normal, cpuPercent: 80 })).toEqual({
      text: "CPU 80%",
      highLoad: true,
    });
    expect(perfWidgetSummary({ ...normal, memoryPercent: 85 })).toEqual({
      text: "MEM 85%",
      highLoad: true,
    });
    expect(perfWidgetSummary({ ...normal, netDownBps: 5 * MB })).toEqual({
      text: "↓5M",
      highLoad: true,
    });
    expect(perfWidgetSummary({ ...normal, netDownBps: 18.5 * MB })).toEqual({
      text: "↓18.5M",
      highLoad: true,
    });
  });
});
