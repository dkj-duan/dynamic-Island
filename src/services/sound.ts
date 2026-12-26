import type { WhiteNoiseKind } from "../domain/settings";

type Cue = "pomodoro" | "countdown" | "water" | "sedentary";
type Noise = Exclude<WhiteNoiseKind, "none">;

function level(percent: number): number {
  return Number.isFinite(percent)
    ? Math.min(100, Math.max(0, percent)) / 100
    : 0;
}

// Share the output while cues overlap or a background sound is playing.
let output: AudioContext | undefined;
let playing = 0;

function audioContext(): AudioContext | undefined {
  if (typeof AudioContext === "undefined") return;
  try {
    if (!output || output.state === "closed") output = new AudioContext();
    if (output.state === "suspended") void output.resume().catch(() => {});
    return output;
  } catch {
    // The OS or WebView may deny audio output.
    return;
  }
}

/** Dispose on the audio clock, including when the WebView throttles timers. */
function disposeOnEnd(source: AudioScheduledSourceNode, nodes: AudioNode[]) {
  playing++;
  source.onended = () => {
    source.onended = null;
    for (const node of nodes) node.disconnect();
    if (--playing === 0 && output) {
      void output.close().catch(() => {});
      output = undefined;
    }
  };
}

function chime(
  context: AudioContext,
  start: number,
  hz: number,
  volume: number,
  glide: boolean,
) {
  const end = start + (glide ? 0.42 : 0.96);
  for (const harmonic of [1, 2]) {
    const tone = context.createOscillator();
    const envelope = context.createGain();
    tone.frequency.setValueAtTime(hz * harmonic, start);
    if (glide)
      tone.frequency.exponentialRampToValueAtTime(
        hz * harmonic * 1.65,
        start + 0.11,
      );
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(
      volume * (harmonic === 1 ? 0.105 : 0.015),
      start + 0.018,
    );
    envelope.gain.exponentialRampToValueAtTime(0.00001, end - 0.03);
    envelope.gain.linearRampToValueAtTime(0, end);
    tone.connect(envelope);
    envelope.connect(context.destination);
    disposeOnEnd(tone, [tone, envelope]);
    tone.start(start);
    tone.stop(end);
  }
}

const pitches: Record<Cue, number[]> = {
  pomodoro: [523.25, 783.99],
  countdown: [659.25, 523.25],
  water: [493.88],
  sedentary: [349.23, 440],
};

export function playReminderCue(kind: Cue, volumePercent: number): void {
  const volume = level(volumePercent);
  if (!volume) return;
  const context = audioContext();
  if (!context) return;
  const start = context.currentTime;
  pitches[kind].forEach((hz, i) =>
    chime(context, start + 0.22 * i, hz, volume, kind === "water"),
  );
}

const FADE = 0.6;

function fade(gain: AudioParam, value: number, now: number) {
  if (typeof gain.cancelAndHoldAtTime === "function") {
    gain.cancelAndHoldAtTime(now);
  } else {
    const current = gain.value;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(current, now);
  }
  gain.linearRampToValueAtTime(value, now + FADE);
}

// Paul Kellet's pink noise filter, implemented as parallel first-order
// sections. Each pair is the input gain and the previous output coefficient.
const pinkSections = [
  [0.0555179, 0.99886],
  [0.0750759, 0.99332],
  [0.153852, 0.969],
  [0.3104856, 0.8665],
  [0.5329522, 0.55],
  [-0.016898, -0.7616],
];

function startNoise(context: AudioContext, kind: Noise, volume: number) {
  // Only the white excitation loops. Filters and rain modulation run
  // continuously on the audio thread, so no filter state resets at the seam.
  const buffer = context.createBuffer(
    1,
    context.sampleRate * 8,
    context.sampleRate,
  );
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  const gain = context.createGain();
  const nodes: AudioNode[] = [source, gain];
  let modulation: OscillatorNode | undefined;

  function section(feedforward: number[], feedback: number[]) {
    const filter = context.createIIRFilter(feedforward, feedback);
    source.connect(filter);
    filter.connect(gain);
    nodes.push(filter);
  }

  if (kind === "rain") {
    const band = context.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 1450;
    band.Q.value = 0.6;
    modulation = context.createOscillator();
    modulation.frequency.value = 0.085;
    const depth = context.createGain();
    depth.gain.value = 180;
    modulation.connect(depth);
    depth.connect(band.frequency);
    source.connect(band);
    band.connect(gain);
    nodes.push(band, modulation, depth);
  } else if (kind === "pink") {
    for (const [input, previous] of pinkSections)
      section([input], [1, -previous]);
    section([0.5362, 0.115926], [1]);
  } else {
    // Leaky integrator keeps the low-frequency walk bounded.
    section([0.02 / 1.02], [1, -1 / 1.02]);
  }
  const scale = { rain: 0.12, pink: 0.023, brown: 0.48 }[kind];
  const now = context.currentTime;
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(volume * scale, now + FADE);
  gain.connect(context.destination);
  disposeOnEnd(source, nodes);
  modulation?.start(now);
  source.start(now);
  return {
    kind,
    context,
    setVolume(next: number) {
      if (volume === next) return;
      volume = next;
      fade(gain.gain, next * scale, context.currentTime);
    },
    stop() {
      const time = context.currentTime;
      fade(gain.gain, 0, time);
      modulation?.stop(time + FADE);
      source.stop(time + FADE);
    },
  };
}

export class WhiteNoiseController {
  private current?: ReturnType<typeof startNoise>;

  setWhiteNoise(
    kind: WhiteNoiseKind,
    active: boolean,
    volumePercent: number,
  ): void {
    const volume = level(volumePercent);
    if (!active || kind === "none" || !volume) {
      this.stopWhiteNoise();
      return;
    }
    const context = audioContext();
    if (!context) return;
    if (this.current?.kind === kind && this.current.context === context) {
      this.current.setVolume(volume);
      return;
    }
    this.stopWhiteNoise();
    this.current = startNoise(context, kind, volume);
  }

  stopWhiteNoise(): void {
    this.current?.stop();
    this.current = undefined;
  }
}

const noise = new WhiteNoiseController();
export const setWhiteNoise = noise.setWhiteNoise.bind(noise);
export const stopWhiteNoise = noise.stopWhiteNoise.bind(noise);
