import { afterEach, describe, expect, it, vi } from "vitest";
import { playReminderCue, setWhiteNoise, stopWhiteNoise } from "./sound";

class Param {
  value = 0;
  setValueAtTime = vi.fn();
  linearRampToValueAtTime = vi.fn();
  exponentialRampToValueAtTime = vi.fn();
  cancelAndHoldAtTime = vi.fn();
}

class Node {
  connect = vi.fn();
  disconnect = vi.fn();
}

class Source extends Node {
  loop = false;
  frequency = new Param();
  start = vi.fn();
  stop = vi.fn();
  onended: (() => void) | null = null;
}

class MockContext {
  sampleRate = 100;
  currentTime = 3;
  destination = {};
  sources: Source[] = [];
  tones: Source[] = [];
  gains: (Node & { gain: Param })[] = [];
  filters: Node[] = [];
  close = vi.fn(async () => {});
  createGain() {
    const node = Object.assign(new Node(), { gain: new Param() });
    this.gains.push(node);
    return node;
  }
  createBuffer(_channels: number, length: number) {
    return { getChannelData: () => new Float32Array(length) };
  }
  createBufferSource() {
    const source = new Source();
    this.sources.push(source);
    return source;
  }
  createOscillator() {
    const tone = new Source();
    this.tones.push(tone);
    return tone;
  }
  createIIRFilter = vi.fn(() => {
    const node = new Node();
    this.filters.push(node);
    return node;
  });
  createBiquadFilter() {
    const node = Object.assign(new Node(), {
      frequency: new Param(),
      Q: new Param(),
    });
    this.filters.push(node);
    return node;
  }
}

function mockOutput() {
  const context = new MockContext();
  vi.stubGlobal(
    "AudioContext",
    class {
      constructor() {
        return context;
      }
    },
  );
  return context;
}

afterEach(() => {
  stopWhiteNoise();
  vi.unstubAllGlobals();
});

describe("reminder audio", () => {
  it("is safe during SSR and when Windows denies output", () => {
    for (const api of [
      undefined,
      class {
        constructor() {
          throw new Error("unavailable");
        }
      },
    ]) {
      vi.stubGlobal("AudioContext", api);
      expect(() => {
        playReminderCue("water", 100);
        setWhiteNoise("pink", true, 30);
        stopWhiteNoise();
      }).not.toThrow();
    }
  });

  it("does not open an output for muted or inactive playback", () => {
    const create = vi.fn();
    vi.stubGlobal("AudioContext", create);
    playReminderCue("countdown", 0);
    playReminderCue("water", NaN);
    setWhiteNoise("none", true, 100);
    setWhiteNoise("brown", false, 100);
    setWhiteNoise("pink", true, -1);
    expect(create).not.toHaveBeenCalled();
  });

  it.each(["pomodoro", "countdown", "sedentary", "water"] as const)(
    "shapes and releases %s tones",
    (kind) => {
      const ctx = mockOutput();
      playReminderCue(kind, 125);
      expect(ctx.tones).toHaveLength(kind === "water" ? 2 : 4);
      expect(ctx.gains[0].gain.linearRampToValueAtTime).toHaveBeenCalledWith(
        0.105,
        3.018,
      );
      for (const [index, tone] of ctx.tones.entries()) {
        const start = tone.start.mock.calls[0][0];
        const end = tone.stop.mock.calls[0][0];
        const { gain } = ctx.gains[index];
        expect(gain.setValueAtTime).toHaveBeenCalledWith(0, start);
        expect(gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, end);
        expect(
          tone.frequency.exponentialRampToValueAtTime,
        ).toHaveBeenCalledTimes(kind === "water" ? 1 : 0);
        expect(ctx.close).not.toHaveBeenCalled();
        tone.onended?.();
        expect(tone.disconnect).toHaveBeenCalledOnce();
        expect(ctx.gains[index].disconnect).toHaveBeenCalledOnce();
      }
      expect(ctx.close).toHaveBeenCalledOnce();
    },
  );

  it("fades rain in and out, reuses its source on volume changes and stops only once", () => {
    const ctx = mockOutput();
    setWhiteNoise("rain", true, 50);
    const { gain } = ctx.gains[0];
    expect(ctx.sources[0].loop).toBe(true);
    expect(ctx.filters[0]).toMatchObject({ type: "bandpass" });
    expect(gain.setValueAtTime).toHaveBeenCalledWith(0, 3);
    expect(gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.06, 3.6);
    setWhiteNoise("rain", true, 50);
    expect(gain.linearRampToValueAtTime).toHaveBeenCalledOnce();
    ctx.currentTime = 3.25;
    setWhiteNoise("rain", true, 25);
    expect(ctx.sources).toHaveLength(1);
    expect(gain.cancelAndHoldAtTime).toHaveBeenCalledWith(3.25);
    expect(gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.03, 3.85);
    ctx.currentTime = 4;
    setWhiteNoise("rain", false, 25);
    stopWhiteNoise();
    expect(gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, 4.6);
    expect(ctx.sources[0].stop).toHaveBeenCalledExactlyOnceWith(4.6);
    expect(ctx.tones[0].stop).toHaveBeenCalledExactlyOnceWith(4.6);
    expect(ctx.sources[0].disconnect).not.toHaveBeenCalled();
    ctx.sources[0].onended?.();
    for (const node of [
      ...ctx.tones,
      ...ctx.gains,
      ...ctx.filters,
      ...ctx.sources,
    ])
      expect(node.disconnect).toHaveBeenCalledOnce();
    expect(ctx.close).toHaveBeenCalledOnce();
  });

  it("crossfades pink and brown without interrupting the replacement or a cue", () => {
    const ctx = mockOutput();
    setWhiteNoise("pink", true, 100);
    expect(ctx.createIIRFilter).toHaveBeenCalledTimes(7);
    setWhiteNoise("brown", true, 100);
    expect(ctx.createIIRFilter).toHaveBeenCalledTimes(8);
    expect(ctx.sources[0].stop).toHaveBeenCalledWith(3.6);
    ctx.sources[0].onended?.();
    expect(ctx.sources[1].disconnect).not.toHaveBeenCalled();
    playReminderCue("water", 40);
    setWhiteNoise("none", true, 100);
    ctx.sources[1].onended?.();
    expect(ctx.close).not.toHaveBeenCalled();
    for (const tone of ctx.tones) tone.onended?.();
    expect(ctx.close).toHaveBeenCalledOnce();
  });
});
