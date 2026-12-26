import { useEffect, useMemo, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { lyricAt, parseLyrics } from "../../domain/lyrics";
import { t } from "../../services/i18n";
import {
  activeLyricIndex as findActiveLyricIndex,
  extractAmbientColor,
} from "./mediaAmbient";

export type MediaState = {
  title: string;
  artist: string;
  playing: boolean;
  positionSeconds: number | null;
  durationSeconds: number | null;
  canSeek: boolean;
};

function sameMedia(a: MediaState | null, b: MediaState) {
  return (
    a?.title === b.title &&
    a.artist === b.artist &&
    a.playing === b.playing &&
    a.positionSeconds === b.positionSeconds &&
    a.durationSeconds === b.durationSeconds &&
    a.canSeek === b.canSeek
  );
}

export function useIslandMedia(appHidden: boolean) {
  const [media, setMedia] = useState<MediaState | null>(null);
  const [mediaSample, setMediaSample] = useState(Date.now);
  const lastMedia = useRef<MediaState | null>(null);
  const mediaMissingSince = useRef<number | null>(null);
  const mounted = useRef(false);
  const controlTimers = useRef(new Set<number>());
  const inFlight = useRef<Promise<MediaState | null> | null>(null);
  useEffect(() => {
    mounted.current = true;
    const timers = controlTimers.current;
    return () => {
      mounted.current = false;
      timers.forEach((id) => window.clearTimeout(id));
      timers.clear();
    };
  }, []);
  const [mediaNow, setMediaNow] = useState(Date.now);
  const [lyrics, setLyrics] = useState<{
    key: string;
    text: string;
    synced: boolean;
  } | null>(null);
  const [lyricsError, setLyricsError] = useState<{
    key: string;
    message: string;
  } | null>(null);
  const [seekPreview, setSeekPreview] = useState<number | null>(null);
  const [artwork, setArtwork] = useState<{
    key: string;
    src: string | null;
  } | null>(null);
  const [ambient, setAmbient] = useState<{
    src: string;
    color: string | null;
  } | null>(null);
  const mediaKey = media ? JSON.stringify([media.title, media.artist]) : "";
  const mediaArtwork = artwork?.key === mediaKey ? artwork.src : null;
  const mediaAmbient =
    mediaArtwork && ambient?.src === mediaArtwork ? ambient.color : null;
  useEffect(() => {
    if (!mediaArtwork) return;
    let active = true;
    void extractAmbientColor(mediaArtwork).then((color) => {
      if (active) setAmbient({ src: mediaArtwork, color });
    });
    return () => {
      active = false;
    };
  }, [mediaArtwork]);
  useEffect(() => {
    if (!isTauri() || !media?.title || !media.artist) return;
    let active = true;
    const key = JSON.stringify([media.title, media.artist]);
    void invoke<{ text: string; synced: boolean }>("get_lyrics", {
      title: media.title,
      artist: media.artist,
      duration: media.durationSeconds,
    })
      .then((value) => {
        if (active) setLyrics({ key, ...value });
      })
      .catch((error: unknown) => {
        if (active) setLyricsError({ key, message: String(error) });
      });
    return () => {
      active = false;
    };
  }, [media?.title, media?.artist, media?.durationSeconds]);
  const shouldTick = !!media?.playing && media.positionSeconds !== null;
  useEffect(() => {
    if (appHidden || !shouldTick) return;
    const tick = () => setMediaNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [shouldTick, appHidden]);
  const mediaPosition =
    media?.positionSeconds == null
      ? null
      : Math.min(
          media.durationSeconds ?? Infinity,
          media.positionSeconds +
            (media.playing ? Math.max(0, mediaNow - mediaSample) / 1000 : 0),
        );
  const currentLyrics = lyrics?.key === mediaKey ? lyrics : null;
  const syncedLyrics = useMemo(
    () => (currentLyrics?.synced ? parseLyrics(currentLyrics.text) : null),
    [currentLyrics],
  );
  const currentLyric =
    syncedLyrics && mediaPosition !== null
      ? lyricAt(syncedLyrics, mediaPosition)
      : null;
  const activeLyricIndex =
    syncedLyrics && mediaPosition !== null
      ? findActiveLyricIndex(syncedLyrics, mediaPosition)
      : -1;
  useEffect(() => {
    if (!isTauri() || !mediaKey || appHidden) return;
    let active = true;
    let retry: number | undefined;
    const [title, artist] = JSON.parse(mediaKey) as [string, string];
    async function refreshArtwork() {
      let src: string | null = null;
      try {
        src = await invoke<string | null>("get_media_artwork", {
          title,
          artist,
        });
      } catch {
        /* retry later */
      }
      if (!active) return;
      setArtwork({ key: mediaKey, src });
      if (!src) retry = window.setTimeout(() => void refreshArtwork(), 15_000);
    }
    void refreshArtwork();
    return () => {
      active = false;
      window.clearTimeout(retry);
    };
  }, [mediaKey, appHidden]);
  const [mediaError, setMediaError] = useState("");
  // Consecutive polls without any media session. A session that vanishes for
  // a moment between tracks comes back within the grace window, so a long
  // media-less stretch only means nothing is playing at all and the polling
  // can slow down until the next session appears.
  const mediaMisses = useRef(0);
  // Polls and control follow-ups can coincide. Share the pending native read.
  function readMedia() {
    return (inFlight.current ??= invoke<MediaState | null>(
      "get_media_state",
    ).finally(() => {
      inFlight.current = null;
    }));
  }
  useEffect(() => {
    if (!isTauri() || appHidden) return;
    let active = true;
    let timeout: number | undefined;
    const refresh = async () => {
      try {
        const state = await readMedia();
        if (!active) return;
        applyMediaState(state);
        mediaMisses.current = state?.title ? 0 : mediaMisses.current + 1;
      } catch (error) {
        console.error("Unable to read Windows media session", error);
      } finally {
        if (active) {
          const delay = mediaMisses.current < 15 ? 2000 : 4000;
          timeout = window.setTimeout(() => void refresh(), delay);
        }
      }
    };
    void refresh();
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [appHidden]);
  function applyMediaState(state: MediaState | null) {
    const next = state?.title ? state : null;
    if (next) {
      mediaMissingSince.current = null;
      // A player can repeat the same position. Re-anchor interpolation to
      // its sample even when the rest of the snapshot can be reused.
      if (next.playing && next.positionSeconds !== null) {
        const now = Date.now();
        setMediaSample(now);
        setMediaNow(now);
      }
      if (sameMedia(lastMedia.current, next)) return;
      lastMedia.current = next;
      setMedia(next);
      return;
    }
    if (!lastMedia.current) return;
    // Players often report no session for a moment between tracks. Keep the
    // previous track for a short grace period instead of flashing "no media".
    if (mediaMissingSince.current === null) {
      mediaMissingSince.current = Date.now();
    } else if (Date.now() - mediaMissingSince.current >= 5000) {
      lastMedia.current = null;
      mediaMissingSince.current = null;
      setMedia(null);
    }
  }
  async function refreshMedia() {
    if (!isTauri() || !mounted.current) return;
    try {
      const state = await readMedia();
      if (mounted.current) applyMediaState(state);
    } catch {
      /* the 2s poll retries */
    }
  }
  async function controlMedia(action: "previous" | "toggle" | "next") {
    if (!isTauri()) return;
    const previous = media;
    // Flip the button before the player answers, then reconcile.
    const optimistic =
      action === "toggle" && previous
        ? {
            ...previous,
            positionSeconds: mediaPosition,
            playing: !previous.playing,
          }
        : null;
    if (optimistic) applyMediaState(optimistic);
    try {
      const applied = await invoke<boolean>("control_media", { action });
      if (!mounted.current) return;
      if (!applied) throw new Error(t("播放器未响应此操作"));
      setMediaError("");
      for (const delay of [120, 600]) {
        const id = window.setTimeout(() => {
          controlTimers.current.delete(id);
          void refreshMedia();
        }, delay);
        controlTimers.current.add(id);
      }
    } catch (error) {
      if (!mounted.current) return;
      if (optimistic && lastMedia.current === optimistic)
        applyMediaState(previous);
      setMediaError(
        typeof error === "string" && error
          ? error
          : error instanceof Error
            ? error.message
            : t("媒体控制失败"),
      );
    }
  }
  async function seekMedia(positionSeconds: number) {
    if (!isTauri()) return;
    try {
      const applied = await invoke<boolean>("seek_media", { positionSeconds });
      if (!mounted.current) return;
      if (!applied) throw new Error("Seek unsupported");
      setMediaError("");
      await refreshMedia();
    } catch {
      if (mounted.current) setMediaError(t("当前播放器暂不支持调整进度"));
    } finally {
      if (mounted.current) setSeekPreview(null);
    }
  }
  // One lyric line for the music page: the synced line when there is one,
  // otherwise the reason there is not (interlude, no progress, lookup failed).
  function lyricLine(): { text: string; active: boolean } {
    if (currentLyric) return { text: currentLyric, active: true };
    if (currentLyrics?.synced) {
      if (mediaPosition === null)
        return { text: t("暂无播放进度，无法同步歌词"), active: false };
      if (currentLyric === "") return { text: t("♪ 间奏"), active: false };
      return { text: t("♪ 前奏"), active: false };
    }
    if (currentLyrics) return { text: t("暂无同步歌词"), active: false };
    if (lyricsError?.key === mediaKey)
      return { text: lyricsError.message, active: false };
    return { text: t("正在查找歌词…"), active: false };
  }
  const lyric = lyricLine();
  return {
    media,
    mediaKey,
    mediaArtwork,
    mediaAmbient,
    artwork,
    mediaPosition,
    syncedLyrics,
    activeLyricIndex,
    currentLyric,
    lyric,
    seekPreview,
    setSeekPreview,
    mediaError,
    controlMedia,
    seekMedia,
  };
}
