import type { LyricLine } from "../../domain/lyrics";

const MAX_CACHE_ENTRIES = 48;
const ambientCache = new Map<string, string | null>();

function rememberAmbient(key: string, value: string | null) {
  if (ambientCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = ambientCache.keys().next().value;
    if (oldest !== undefined) ambientCache.delete(oldest);
  }
  ambientCache.set(key, value);
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

/**
 * Extracts a muted, eye-friendly dominant color from RGBA pixel data
 * (typically a 16x16 downsampled album cover). Clamps saturation and
 * lightness so bright neon or near-black covers still produce a subtle,
 * readable ambient glow on dark surfaces.
 */
export function computeAmbientColor(pixels: ArrayLike<number>): string | null {
  let weightedR = 0;
  let weightedG = 0;
  let weightedB = 0;
  let totalWeight = 0;
  let fallbackR = 0;
  let fallbackG = 0;
  let fallbackB = 0;
  let fallbackCount = 0;

  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const alpha = pixels[i + 3];
    if (alpha < 128) continue;
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    fallbackR += r;
    fallbackG += g;
    fallbackB += b;
    fallbackCount += 1;

    const [, s, l] = rgbToHsl(r, g, b);
    if (l < 0.08 || l > 0.92) continue;
    const midL = 1 - Math.abs(l - 0.5) * 1.4;
    const weight = (0.2 + s * 1.8) * Math.max(0.15, midL);
    weightedR += r * weight;
    weightedG += g * weight;
    weightedB += b * weight;
    totalWeight += weight;
  }

  if (fallbackCount === 0) return null;
  const avgR =
    totalWeight > 0 ? weightedR / totalWeight : fallbackR / fallbackCount;
  const avgG =
    totalWeight > 0 ? weightedG / totalWeight : fallbackG / fallbackCount;
  const avgB =
    totalWeight > 0 ? weightedB / totalWeight : fallbackB / fallbackCount;

  const [h, s, l] = rgbToHsl(avgR, avgG, avgB);
  // Keep the ambient tint restrained and legible against near-black chrome.
  const clampedS = Math.min(0.58, s < 0.08 ? s : Math.max(0.24, s * 0.78));
  const clampedL = Math.min(0.62, Math.max(0.42, l));
  const [outR, outG, outB] = hslToRgb(h, clampedS, clampedL);
  return `rgb(${outR}, ${outG}, ${outB})`;
}

/**
 * Loads an artwork URL/data URI onto a 16x16 offscreen canvas and extracts a
 * cached ambient color. Always resolves safely to `null` on error or SSR.
 */
export async function extractAmbientColor(
  src: string | null,
): Promise<string | null> {
  if (!src) return null;
  if (ambientCache.has(src)) return ambientCache.get(src) ?? null;
  if (typeof document === "undefined" || typeof Image === "undefined") {
    return null;
  }
  return new Promise((resolve) => {
    const img = new Image();
    if (!src.startsWith("data:") && !src.startsWith("blob:")) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 16;
        canvas.height = 16;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) {
          rememberAmbient(src, null);
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, 16, 16);
        const data = ctx.getImageData(0, 0, 16, 16).data;
        const color = computeAmbientColor(data);
        rememberAmbient(src, color);
        resolve(color);
      } catch {
        rememberAmbient(src, null);
        resolve(null);
      }
    };
    img.onerror = () => {
      rememberAmbient(src, null);
      resolve(null);
    };
    img.src = src;
  });
}

/** Returns the index of the latest lyric line at or before `position`, or -1. */
export function activeLyricIndex(
  lines: readonly LyricLine[],
  position: number,
): number {
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].time <= position) return i;
  }
  return -1;
}

export type LyricWindow = {
  prev: LyricLine | null;
  current: LyricLine | null;
  next: LyricLine | null;
};

/**
 * Selects the 3-line lyric window around `activeIdx`, skipping blank
 * interlude markers when looking for the neighbouring previous/next lines so
 * the window always carries meaningful context and seek targets.
 */
export function buildLyricWindow(
  lines: readonly LyricLine[],
  activeIdx: number,
): LyricWindow {
  if (lines.length === 0) return { prev: null, current: null, next: null };

  const currentLine =
    activeIdx >= 0 && activeIdx < lines.length && lines[activeIdx].text.trim()
      ? lines[activeIdx]
      : null;

  let prev: LyricLine | null = null;
  for (let i = Math.min(activeIdx - 1, lines.length - 1); i >= 0; i--) {
    if (lines[i].text.trim()) {
      prev = lines[i];
      break;
    }
  }

  let next: LyricLine | null = null;
  for (let i = Math.max(0, activeIdx + 1); i < lines.length; i++) {
    if (lines[i].text.trim()) {
      next = lines[i];
      break;
    }
  }

  return { prev, current: currentLine, next };
}
