import { describe, expect, it } from "vitest";
import {
  COUNTDOWN_VERSION,
  dateRemainingDays,
  formatDateCountdown,
  formatCountdown,
  formatDurationSeconds,
  idleCountdownView,
  parseCountdowns,
  targetRemainingMilliseconds,
} from "./countdown";

describe("countdown settings", () => {
  it("parses target and duration entries", () => {
    const parsed = parseCountdowns({
      version: 1,
      items: [
        {
          id: "off-work",
          label: "下班",
          kind: "target",
          targetTime: "18:00",
        },
        {
          id: "tea",
          label: "泡茶",
          kind: "duration",
          durationSeconds: 300,
        },
      ],
      islandId: "off-work",
    });
    expect(parsed.items).toHaveLength(2);
    expect(parsed.version).toBe(2);
    expect(parsed.items.map((item) => item.targetDate)).toEqual([null, null]);
    expect(parseCountdowns(parsed)).toEqual(parsed);
    expect(parsed.islandId).toBe("off-work");
  });

  it("matches native ID limits and migrates an omitted v1 selection", () => {
    const item = {
      id: "tea",
      label: "Tea",
      kind: "duration",
      durationSeconds: 30,
    };
    const legacy = { version: 1, items: [item] };
    expect(parseCountdowns(legacy).islandId).toBeNull();
    for (const id of [" tea", " ", "茶".repeat(22)]) {
      expect(() =>
        parseCountdowns({ ...legacy, items: [{ ...item, id }] }),
      ).toThrow();
    }
  });

  it("rejects malformed entries", () => {
    const base = { version: 1, islandId: null };
    expect(() =>
      parseCountdowns({
        ...base,
        items: [
          { id: "a", label: "下班", kind: "target", targetTime: "25:00" },
        ],
      }),
    ).toThrow();
    expect(() =>
      parseCountdowns({
        ...base,
        items: [
          { id: "a", label: "泡茶", kind: "duration", durationSeconds: 0 },
        ],
      }),
    ).toThrow();
    expect(() =>
      parseCountdowns({
        ...base,
        items: [
          { id: "a", label: "下班", kind: "target", targetTime: "18:00" },
          { id: "a", label: "午休", kind: "target", targetTime: "12:30" },
        ],
      }),
    ).toThrow();
    expect(() =>
      parseCountdowns({
        version: 1,
        items: [],
        islandId: "missing",
      }),
    ).toThrow();
  });

  it("measures remaining time to today's target", () => {
    const item = {
      id: "off-work",
      label: "下班",
      kind: "target" as const,
      targetTime: "18:00",
      durationSeconds: null,
      targetDate: null,
    };
    const now = new Date(2026, 10, 5, 17, 30).getTime();
    expect(targetRemainingMilliseconds(item, now)).toBe(30 * 60_000);
    const after = new Date(2026, 10, 5, 18, 5).getTime();
    expect(targetRemainingMilliseconds(item, after)).toBe(0);
  });

  it("formats remaining time", () => {
    expect(formatCountdown(5_000)).toBe("00:05");
    expect(formatCountdown(65_000)).toBe("01:05");
    expect(formatCountdown(3_725_000)).toBe("1:02");
    expect(formatCountdown(2 * 3600_000)).toBe("2:00");
    expect(formatDurationSeconds(300)).toBe("5:00");
  });

  describe("idle countdown view", () => {
    const target = {
      id: "off-work",
      label: "下班",
      kind: "target" as const,
      targetTime: "18:00",
      durationSeconds: null,
      targetDate: null,
    };
    const duration = {
      id: "tea",
      label: "泡茶",
      kind: "duration" as const,
      targetTime: null,
      durationSeconds: 300,
      targetDate: null,
    };

    it("ticks a target countdown and flags when the time has passed", () => {
      const now = new Date(2026, 10, 5, 17, 30).getTime();
      const view = idleCountdownView(
        target,
        "focus",
        null,
        { status: "idle" },
        now,
      );
      expect(view).toEqual({
        label: "下班",
        remainingMs: 30 * 60_000,
        reached: false,
      });
      const after = new Date(2026, 10, 5, 18, 5).getTime();
      expect(
        idleCountdownView(target, "focus", null, { status: "idle" }, after),
      ).toEqual({
        label: "下班",
        remainingMs: 0,
        reached: true,
      });
    });

    it("shows a duration countdown only while its timer is running", () => {
      const now = Date.now();
      expect(
        idleCountdownView(duration, "focus", null, { status: "idle" }, now),
      ).toBeNull();
      expect(
        idleCountdownView(
          duration,
          "countdown",
          "other",
          { status: "running", endsAt: now + 60_000 },
          now,
        ),
      ).toBeNull();
      expect(
        idleCountdownView(
          duration,
          "countdown",
          null,
          { status: "running", endsAt: now + 60_000 },
          now,
        ),
      ).toBeNull();
      const running = idleCountdownView(
        duration,
        "countdown",
        "tea",
        { status: "running", endsAt: now + 60_000 },
        now,
      );
      expect(running).toEqual({
        label: "泡茶",
        remainingMs: 60_000,
        reached: false,
      });
      expect(
        idleCountdownView(
          duration,
          "countdown",
          "tea",
          { status: "finished" },
          now,
        ),
      ).toEqual({ label: "泡茶", remainingMs: 0, reached: true });
    });

    it("returns null without a pinned countdown", () => {
      expect(
        idleCountdownView(
          null,
          "countdown",
          "tea",
          { status: "running", endsAt: 0 },
          0,
        ),
      ).toBeNull();
    });
  });
});

describe("date countdowns", () => {
  const item = {
    id: "trip",
    label: "旅行",
    kind: "date" as const,
    targetDate: "2028-02-29",
    targetTime: null,
    durationSeconds: null,
  };
  const record = {
    version: COUNTDOWN_VERSION,
    items: [item],
    islandId: item.id,
  };

  it("accepts real leap days in v2 only", () => {
    expect(parseCountdowns(record)).toEqual(record);
    expect(() => parseCountdowns({ ...record, version: 1 })).toThrow();
    expect(() => parseCountdowns({ ...record, version: 3 })).toThrow();
    expect(
      dateRemainingDays("2000-02-29", new Date(2000, 1, 28).getTime()),
    ).toBe(1);
  });

  it.each([
    "2026-02-29",
    "2026-04-31",
    "1900-02-29",
    "0000-01-01",
    "2026-00-01",
    "2026-12-00",
    "2026-2-01",
    "2026-02-01T00:00:00Z",
    "",
    null,
    undefined,
    7,
  ])("rejects invalid day %s", (targetDate) => {
    expect(() =>
      parseCountdowns({ ...record, items: [{ ...item, targetDate }] }),
    ).toThrow();
  });

  it("rejects mixed fields and requires dates only for date items", () => {
    for (const extra of [
      { targetTime: "09:00" },
      { durationSeconds: 2 },
      { kind: "target", targetTime: "09:00" },
      { kind: "duration", durationSeconds: 2 },
    ])
      expect(() =>
        parseCountdowns({ ...record, items: [{ ...item, ...extra }] }),
      ).toThrow();
  });

  it("counts local dates across midnight, year boundaries and DST changes", () => {
    expect(
      dateRemainingDays("2027-01-01", new Date(2026, 11, 31, 23, 59).getTime()),
    ).toBe(1);
    expect(
      dateRemainingDays("2026-03-09", new Date(2026, 2, 7, 23).getTime()),
    ).toBe(2);
    expect(
      dateRemainingDays("2026-11-02", new Date(2026, 9, 31, 1).getTime()),
    ).toBe(2);
    expect(
      dateRemainingDays("2028-03-01", new Date(2028, 1, 28).getTime()),
    ).toBe(2);
  });

  it.each([
    [28, 1],
    [29, 0],
    [30, -1],
  ])(
    "shows the signed day difference independently of any timer at February day %i",
    (day, daysLeft) => {
      const now = new Date(2028, 1, day, 23, 59).getTime();
      expect(
        idleCountdownView(item, "focus", null, { status: "idle" }, now),
      ).toEqual({
        label: item.label,
        daysLeft,
        reached: daysLeft <= 0,
        remainingMs: daysLeft > 0 ? 60_000 : 0,
      });
    },
  );

  it("uses compact localized labels", () => {
    expect(
      [12, 0, -3].map((days) => formatDateCountdown(days, "zh-CN")),
    ).toEqual(["12天", "今天", "已过"]);
    expect(
      [12, 0, -3].map((days) => formatDateCountdown(days, "en-US")),
    ).toEqual(["12d", "Today", "Past"]);
  });
});
