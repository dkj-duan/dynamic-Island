import { describe, expect, it } from "vitest";
import { defaultAppearance, visibleIslandPages } from "../../domain/settings";
import {
  buildHotkeyPayload,
  capsuleProgressInfo,
  computeContextMenuPosition,
  isEditableTarget,
  isWhiteNoiseActive,
  pageTransitionDirection,
  resolveActiveTab,
  shouldPlaySoundCue,
  tabForNumberKey,
  unionRects,
  whiteNoiseLabelKey,
} from "./islandHelpers";
import {
  activeLyricIndex,
  buildLyricWindow,
  computeAmbientColor,
} from "./mediaAmbient";

describe("media ambient color & synced lyric window", () => {
  it("extracts a muted eye-friendly RGB color from cover pixels", () => {
    // 4 vibrant cyan-blue pixels
    const pixels = new Uint8ClampedArray([
      20, 180, 230, 255, 25, 175, 225, 255, 15, 190, 240, 255, 30, 170, 220,
      255,
    ]);
    const color = computeAmbientColor(pixels);
    expect(color).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
    // Transparent pixels yield null
    expect(computeAmbientColor(new Uint8ClampedArray([0, 0, 0, 0]))).toBeNull();
  });

  it("handles monochrome dark artwork via fallback without throwing", () => {
    const dark = new Uint8ClampedArray([10, 10, 10, 255, 12, 12, 12, 255]);
    const color = computeAmbientColor(dark);
    expect(color).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
  });

  it("locates active lyric index and builds a clean 3-line window", () => {
    const lines = [
      { time: 10, text: "Line A" },
      { time: 20, text: "" },
      { time: 30, text: "Line B" },
      { time: 45, text: "Line C" },
    ];
    expect(activeLyricIndex(lines, 5)).toBe(-1);
    expect(buildLyricWindow(lines, -1)).toEqual({
      prev: null,
      current: null,
      next: { time: 10, text: "Line A" },
    });

    // During interlude (blank line at index 1), prev/next skip blank entries
    expect(activeLyricIndex(lines, 24)).toBe(1);
    expect(buildLyricWindow(lines, 1)).toEqual({
      prev: { time: 10, text: "Line A" },
      current: null,
      next: { time: 30, text: "Line B" },
    });

    expect(activeLyricIndex(lines, 32)).toBe(2);
    expect(buildLyricWindow(lines, 2)).toEqual({
      prev: { time: 10, text: "Line A" },
      current: { time: 30, text: "Line B" },
      next: { time: 45, text: "Line C" },
    });
  });
});

describe("island tab visibility, shortcuts, and transition direction", () => {
  it("falls back to the first visible tab when the active tab is hidden", () => {
    const visible = visibleIslandPages({
      islandPagesOrder: [
        "music",
        "timer",
        "mail",
        "water",
        "sedentary",
        "ai",
        "device",
        "messages",
        "notice",
      ],
      hiddenIslandPages: ["timer", "notice"],
    });
    expect(visible[0]).toBe("music");
    expect(resolveActiveTab("timer", visible)).toBe("music");
    expect(resolveActiveTab("ai", visible)).toBe("ai");
  });

  it("maps keys 1-9 strictly against visible pages", () => {
    const visible = ["music", "water", "ai"] as const;
    expect(tabForNumberKey("1", visible)).toBe("music");
    expect(tabForNumberKey("3", visible)).toBe("ai");
    expect(tabForNumberKey("4", visible)).toBeNull();
    expect(tabForNumberKey("0", visible)).toBeNull();
    expect(tabForNumberKey("a", visible)).toBeNull();
  });

  it("detects editable targets for keyboard shortcut gating", () => {
    expect(
      isEditableTarget({ tagName: "INPUT" } as unknown as EventTarget),
    ).toBe(true);
    expect(
      isEditableTarget({ tagName: "textarea" } as unknown as EventTarget),
    ).toBe(true);
    expect(
      isEditableTarget({ tagName: "SELECT" } as unknown as EventTarget),
    ).toBe(true);
    expect(
      isEditableTarget({ tagName: "BUTTON" } as unknown as EventTarget),
    ).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });

  it("computes direction-aware slide hints", () => {
    const visible = ["timer", "music", "mail"] as const;
    expect(pageTransitionDirection("timer", "mail", visible)).toBe("next");
    expect(pageTransitionDirection("mail", "timer", visible)).toBe("prev");
    expect(pageTransitionDirection("timer", "timer", visible)).toBe("none");
    expect(pageTransitionDirection("mail", "timer", visible, "next")).toBe(
      "next",
    );
  });
});

describe("context menu positioning, hit-bounds union, sound/DND/hotkeys", () => {
  it("clamps context menu inside the 440x320 viewport in desktop & taskbar modes", () => {
    const desktop = computeContextMenuPosition(
      { x: 420, y: 20 },
      { width: 168, height: 196 },
      { width: 440, height: 320 },
      false,
    );
    expect(desktop.left).toBe(264);
    expect(desktop.top).toBe(24);

    const taskbar = computeContextMenuPosition(
      { x: 180, y: 295 },
      { width: 168, height: 196 },
      { width: 440, height: 320 },
      true,
    );
    expect(taskbar.left).toBe(180);
    expect(taskbar.top).toBe(95);
  });

  it("unions panel and context menu rects for native hit bounds", () => {
    const panel = { x: 100, y: 13, width: 240, height: 38 };
    const menu = { x: 260, y: 40, width: 168, height: 196 };
    expect(unionRects(panel, menu)).toEqual({
      x: 100,
      y: 13,
      width: 328,
      height: 223,
    });
    expect(unionRects(panel, null)).toEqual(panel);
  });

  it("registers all 5 hotkeys and enforces DND gating for cues & white noise", () => {
    const payload = buildHotkeyPayload({
      ...defaultAppearance,
      hotkeyMicMute: { combo: "Ctrl+Alt+M", double: false },
      hotkeyDnd: { combo: "Ctrl+Alt+D", double: false },
    });
    expect(Object.keys(payload)).toEqual([
      "focus",
      "water",
      "island",
      "micMute",
      "dnd",
    ]);
    expect(payload.micMute?.combo).toBe("Ctrl+Alt+M");
    expect(payload.dnd?.combo).toBe("Ctrl+Alt+D");

    expect(shouldPlaySoundCue(true, false)).toBe(true);
    expect(shouldPlaySoundCue(true, true)).toBe(false);
    expect(shouldPlaySoundCue(false, false)).toBe(false);

    expect(isWhiteNoiseActive("rain", "running", "focus", false, false)).toBe(
      true,
    );
    expect(isWhiteNoiseActive("rain", "paused", "focus", false, false)).toBe(
      false,
    );
    expect(isWhiteNoiseActive("rain", "running", "break", false, false)).toBe(
      false,
    );
    expect(isWhiteNoiseActive("rain", "running", "focus", true, false)).toBe(
      false,
    );
    expect(isWhiteNoiseActive("rain", "running", "focus", false, true)).toBe(
      false,
    );
    expect(whiteNoiseLabelKey("pink")).toBe("粉噪");
    expect(whiteNoiseLabelKey("brown")).toBe("褐噪");
  });

  it("computes collapsed 1.5px bottom edge progress for timer and playing music", () => {
    expect(
      capsuleProgressInfo({
        expanded: false,
        timerStatus: "running",
        timerMode: "focus",
        timerRatio: 0.45,
        mediaPlaying: false,
        mediaPosition: null,
        mediaDuration: null,
        mediaAmbient: null,
      }),
    ).toEqual({ ratio: 0.45, color: "#ff8d7e" });

    expect(
      capsuleProgressInfo({
        expanded: false,
        timerStatus: "idle",
        timerMode: "focus",
        timerRatio: null,
        mediaPlaying: true,
        mediaPosition: 60,
        mediaDuration: 240,
        mediaAmbient: "rgb(100, 160, 180)",
      }),
    ).toEqual({ ratio: 0.25, color: "rgb(100, 160, 180)" });

    expect(
      capsuleProgressInfo({
        expanded: true,
        timerStatus: "running",
        timerMode: "focus",
        timerRatio: 0.5,
        mediaPlaying: true,
        mediaPosition: 60,
        mediaDuration: 240,
        mediaAmbient: null,
      }),
    ).toBeNull();
  });
});
