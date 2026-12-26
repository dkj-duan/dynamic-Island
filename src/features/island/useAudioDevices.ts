import { useCallback, useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { AudioDevice } from "../../domain/systemNotices";
import {
  audioSwitchMessage,
  switchDefaultAudioDevice,
} from "../../services/audioDevices";

type Feedback = { text: string; error: boolean } | null;

export function useAudioDevices(active: boolean) {
  const [devices, setDevices] = useState<AudioDevice[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [switching, setSwitching] = useState("");
  const [feedback, setFeedback] = useState<Feedback>(null);
  // A refresh that started before a switch must not overwrite the new state.
  const generation = useRef(0);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    if (!mounted.current) return;
    if (!isTauri()) {
      setFailed(true);
      return;
    }
    const current = generation.current;
    try {
      const list = await invoke<AudioDevice[]>("get_audio_devices");
      if (!mounted.current || current !== generation.current) return;
      setDevices(list);
      setFailed(false);
    } catch (error) {
      console.error("Unable to read audio devices", error);
      if (mounted.current && current === generation.current) setFailed(true);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    const first = window.setTimeout(() => void load(), 0);
    const id = window.setInterval(() => void load(), 5000);
    return () => {
      generation.current += 1;
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [active, load]);

  useEffect(() => {
    if (!feedback) return;
    const id = window.setTimeout(() => setFeedback(null), 3000);
    return () => window.clearTimeout(id);
  }, [feedback]);

  async function switchDevice(device: AudioDevice) {
    if (!isTauri() || switching || device.isDefault) return;
    generation.current += 1;
    setSwitching(device.id);
    setFeedback(null);
    try {
      // Paint the new default immediately; the authoritative list follows.
      setDevices(
        (current) =>
          current?.map((item) =>
            item.direction === device.direction
              ? { ...item, isDefault: item.id === device.id }
              : item,
          ) ?? current,
      );
      const list = await switchDefaultAudioDevice(device);
      if (!mounted.current) return;
      setDevices(list);
      setFeedback({
        text: audioSwitchMessage(device.direction),
        error: false,
      });
    } catch (error) {
      await load();
      if (!mounted.current) return;
      setFeedback({
        text: audioSwitchMessage(device.direction, error),
        error: true,
      });
    } finally {
      if (mounted.current) setSwitching("");
    }
  }

  return { devices, failed, switching, feedback, refresh: load, switchDevice };
}
