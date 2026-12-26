import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { defaultAppearance } from "../../domain/settings";
import type { AppNoticeItem } from "../../domain/systemNotices";
import { getLanguage, setLanguage } from "../../services/i18n";
import { IdleWidgets } from "./IdleWidgets";
import { MessagesPage } from "./MessagesPage";
import { MusicPage } from "./MusicPage";
import { ReminderBeam } from "./ReminderBeam";
import { TimerPage } from "./TimerPage";
import { defaultPomodoroSettings, emptyProgress } from "../../domain/pomodoro";

const initialLanguage = getLanguage();
afterEach(() => setLanguage(initialLanguage));

function renderMessages(qq: AppNoticeItem[]) {
  return renderToStaticMarkup(
    <MessagesPage
      messages={{ wechat: [], qq }}
      sources={{
        wechat: { enabled: false, showText: false },
        qq: { enabled: true, showText: false },
      }}
      language={getLanguage()}
      onOpenApp={() => {}}
    />,
  );
}

describe("island content", () => {
  it("keeps the reminder host and renders a static overlay without motion support", () => {
    const panel = (
      <section className="island-panel">
        <button>Sample</button>
      </section>
    );
    const off = renderToStaticMarkup(
      <ReminderBeam enabled={false}>{panel}</ReminderBeam>,
    );
    expect(off).toBe(renderToStaticMarkup(panel));
    const on = renderToStaticMarkup(
      <ReminderBeam enabled>{panel}</ReminderBeam>,
    );
    expect(on).toContain(
      '<section class="island-panel"><button>Sample</button><span class="reminder-beam"',
    );
    expect(on).toContain('data-motion="off"');
  });

  it("uses a source-neutral empty hint with only QQ enabled", () => {
    setLanguage("zh-CN");
    expect(renderMessages([])).toContain("新的消息会显示在这里。");
  });

  it("updates message actions on language changes and keeps previews private", () => {
    const messages: AppNoticeItem[] = [
      {
        id: 1,
        app: "QQ",
        source: "qq",
        text: "sample-sender：sample-text",
        at: 0,
      },
    ];
    setLanguage("zh-CN");
    expect(renderMessages(messages)).toContain('title="打开QQ"');
    setLanguage("en-US");
    const english = renderMessages(messages);
    expect(english).toContain('title="Open QQ"');
    expect(english).not.toContain("sample-");
  });

  it("renders the shared clock beat in the selected locale", () => {
    const now = new Date(2025, 0, 1, 15, 7).getTime();
    const html = renderToStaticMarkup(
      <IdleWidgets
        appearance={{
          ...defaultAppearance,
          idleWidgets: ["clock"],
          language: "en-US",
        }}
        data={{}}
        now={now}
      />,
    );
    expect(html).toContain('class="compact-clock">15:07</span>');
  });

  it("announces the preview position and duration while seeking", () => {
    const html = renderToStaticMarkup(
      <MusicPage
        mediaState={{
          media: {
            title: "Sample",
            artist: "",
            playing: false,
            durationSeconds: 245,
            positionSeconds: 5,
            canSeek: true,
          },
          mediaKey: "sample",
          mediaArtwork: null,
          mediaAmbient: null,
          artwork: null,
          mediaPosition: 5,
          syncedLyrics: null,
          activeLyricIndex: -1,
          currentLyric: null,
          lyric: { active: false, text: "" },
          seekPreview: 72,
          setSeekPreview: () => {},
          mediaError: "",
          controlMedia: async () => {},
          seekMedia: async () => {},
        }}
      />,
    );
    expect(html).toContain('aria-valuetext="01:12 / 04:05"');
  });

  it("renders clickable 3-line synced lyrics and ambient glow on MusicPage", () => {
    const html = renderToStaticMarkup(
      <MusicPage
        mediaState={{
          media: {
            title: "Night Drive",
            artist: "Nova",
            playing: true,
            durationSeconds: 200,
            positionSeconds: 25,
            canSeek: true,
          },
          mediaKey: "night",
          mediaArtwork: "data:image/png;base64,AAA",
          mediaAmbient: "rgb(112, 168, 194)",
          artwork: null,
          mediaPosition: 25,
          syncedLyrics: [
            { time: 10, text: "First line" },
            { time: 20, text: "Second line" },
            { time: 30, text: "Third line" },
          ],
          activeLyricIndex: 1,
          currentLyric: "Second line",
          lyric: { active: true, text: "Second line" },
          seekPreview: null,
          setSeekPreview: () => {},
          mediaError: "",
          controlMedia: async () => {},
          seekMedia: async () => {},
        }}
      />,
    );
    expect(html).toContain("--media-ambient:rgb(112, 168, 194)");
    expect(html).toContain("music-lyrics-window");
    expect(html).toContain("First line");
    expect(html).toContain("Second line");
    expect(html).toContain("Third line");
    expect(html).toContain("is-seekable");
  });

  it("renders perf high-load and cross-day date countdowns in IdleWidgets", () => {
    setLanguage("zh-CN");
    const html = renderToStaticMarkup(
      <IdleWidgets
        appearance={{
          ...defaultAppearance,
          idleWidgets: ["perf", "countdown"],
        }}
        data={{
          perf: { text: "CPU 92%", highLoad: true },
          countdown: {
            label: "春节",
            remainingMs: 3 * 86_400_000,
            reached: false,
            daysLeft: 3,
          },
        }}
      />,
    );
    expect(html).toContain("idle-widget-perf is-high-load");
    expect(html).toContain("CPU 92%");
    expect(html).toContain("3天");
  });

  it("renders white-noise chip and date countdowns in TimerPage", () => {
    setLanguage("zh-CN");
    const now = new Date(2026, 4, 1, 10, 0).getTime();
    const timerHtml = renderToStaticMarkup(
      <TimerPage
        timer={{ status: "running", endsAt: now + 60_000 }}
        timerMode="focus"
        timerModeLabel="专注"
        isPomodoroMode
        remaining="01:00"
        minutes=""
        seconds=""
        setMinutes={() => {}}
        setSeconds={() => {}}
        durationError=""
        setDurationError={() => {}}
        lastDuration={60_000}
        customTimerOpen={false}
        setCustomTimerOpen={() => {}}
        countdownOpen={false}
        setCountdownOpen={() => {}}
        presetMilliseconds={1_500_000}
        durationCountdowns={[]}
        dateCountdowns={[]}
        now={now}
        language="zh-CN"
        whiteNoise="rain"
        whiteNoiseActive
        whiteNoiseMuted={false}
        onToggleWhiteNoise={() => {}}
        startCountdown={() => {}}
        startManualTimer={() => {}}
        startTimer={() => {}}
        resetTimer={() => {}}
        beginFocus={() => {}}
        beginBreak={() => {}}
        pauseOrResumeTimer={() => {}}
        extendOneMinute={() => {}}
        pomodoro={defaultPomodoroSettings}
        pomodoroProgress={emptyProgress(now)}
      />,
    );
    expect(timerHtml).toContain("timer-noise-chip is-playing");
    expect(timerHtml).toContain("雨声");

    const pickerHtml = renderToStaticMarkup(
      <TimerPage
        timer={{ status: "idle" }}
        timerMode="focus"
        timerModeLabel="专注"
        isPomodoroMode
        remaining="25:00"
        minutes=""
        seconds=""
        setMinutes={() => {}}
        setSeconds={() => {}}
        durationError=""
        setDurationError={() => {}}
        lastDuration={0}
        customTimerOpen={false}
        setCustomTimerOpen={() => {}}
        countdownOpen
        setCountdownOpen={() => {}}
        presetMilliseconds={1_500_000}
        durationCountdowns={[]}
        dateCountdowns={[
          {
            id: "d1",
            label: "发布日",
            kind: "date",
            targetDate: "2026-05-05",
            targetTime: null,
            durationSeconds: null,
          },
        ]}
        now={now}
        language="zh-CN"
        startCountdown={() => {}}
        startManualTimer={() => {}}
        startTimer={() => {}}
        resetTimer={() => {}}
        beginFocus={() => {}}
        beginBreak={() => {}}
        pauseOrResumeTimer={() => {}}
        extendOneMinute={() => {}}
        pomodoro={defaultPomodoroSettings}
        pomodoroProgress={emptyProgress(now)}
      />,
    );
    expect(pickerHtml).toContain("发布日");
    expect(pickerHtml).toContain("4天");
  });
});
