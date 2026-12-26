import type { PreviewQuota } from "../island/IslandPreview";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Button,
  Input,
  Layout,
  Menu,
  Segmented,
  Tooltip,
  Typography,
} from "antd";
import {
  BgColorsOutlined,
  BellOutlined,
  DesktopOutlined,
  MoonOutlined,
  SunOutlined,
  TranslationOutlined,
  ControlOutlined,
  DatabaseOutlined,
  FieldTimeOutlined,
  HourglassOutlined,
  InfoCircleOutlined,
  MailOutlined,
  NotificationOutlined,
  RobotOutlined,
  RiseOutlined,
  CoffeeOutlined,
  MessageOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import {
  defaultAppearance,
  type AppearanceSettings,
} from "../../domain/settings";
import {
  AppearancePage,
  type AppearanceSection,
  type TodaySummary,
} from "./AppearanceSettings";
import { BehaviorSettings } from "./BehaviorSettings";
import { ReminderSettings } from "./ReminderSettings";
import { MessagesSettings } from "./MessagesSettings";
import { AboutSettings } from "./AboutSettings";
import { CountdownSettings } from "./CountdownSettings";
import { StatusSettings } from "./StatusSettings";
import { StorageSettings } from "./StorageSettings";
import { MailSettings } from "./MailSettings";
import { AiSettings } from "./AiSettings";
import { PomodoroSettings } from "./PomodoroSettings";
import { WaterSettings } from "./WaterSettings";
import { SedentarySettings } from "./SedentarySettings";
import { SettingsTheme } from "./SettingsTheme";
import { SettingsTitleBar } from "./SettingsTitleBar";
import { t } from "../../services/i18n";
import {
  resolveTheme,
  watchSystemTheme,
  type ResolvedTheme,
} from "../../services/systemTheme";

type Page =
  | "appearance"
  | "behavior"
  | "reminder"
  | "pomodoro"
  | "status"
  | "water"
  | "sedentary"
  | "countdown"
  | "mail"
  | "messages"
  | "ai"
  | "storage"
  | "about";

const widgetTerms =
  "歌词 音乐 伙伴 组件 空闲组件 性能 lyrics music widget mascot companion perf cpu".split(
    " ",
  );

const pageOrderTerms = "展开页 展开页面 页面顺序 页面排序 pages order".split(
  " ",
);

const pageMeta: Record<Page, { title: string; keywords: string }> = {
  appearance: {
    title: "外观",
    keywords:
      "毛玻璃 材质 胶囊 配色 颜色 样式 尺寸 预览 展开页 展开页面 页面顺序 性能 glass material color style size preview pages order perf",
  },
  behavior: {
    title: "交互",
    keywords:
      "自启动 开机自启动 快捷键 悬停 任务栏 全屏 展开 收起 位置 显示器 多显示器 滚轮 音量 勿扰 演示 麦克风 autostart startup shortcut hotkey hover taskbar fullscreen expand collapse position interaction monitor display scroll volume dnd mic microphone",
  },
  reminder: {
    title: "提醒",
    keywords:
      "动效 通知 转发 权限 时长 提示音 声音 音量 勿扰 黑名单 屏蔽 effects notification forwarding permission duration alert sound audio volume dnd blacklist block",
  },
  pomodoro: {
    title: "番茄钟",
    keywords:
      "专注 休息 计时 白噪音 雨声 粉噪 褐噪 focus break timer pomodoro noise rain pink brown",
  },
  status: {
    title: "系统状态",
    keywords:
      "音量 亮度 电源 电池 蓝牙 音频 设备 扬声器 麦克风 性能 内存 网速 分类 volume brightness power battery bluetooth audio device speaker mic microphone perf performance cpu memory network filter",
  },
  water: { title: "喝水提醒", keywords: "饮水 水量 杯 water hydration drink" },
  sedentary: {
    title: "久坐提醒",
    keywords: "起身 坐姿 站立 sedentary stand sitting",
  },
  countdown: {
    title: "倒计时",
    keywords: "目标时间 目标日期 日期 跨天 时长 countdown timer date calendar",
  },
  mail: {
    title: "邮箱提醒",
    keywords: "邮件 验证码 测试连接 编辑 email mail imap gmail",
  },
  messages: { title: "消息提醒", keywords: "微信 QQ 消息 wechat qq message" },
  ai: {
    title: "AI 额度",
    keywords:
      "代理 API AI 账户 额度 余额 密钥 订阅 常驻 codex antigravity agy deepseek kimi proxy account quota balance token pin",
  },
  storage: {
    title: "数据与存储",
    keywords:
      "目录 路径 数据库 迁移 凭据 隐私 导出 导入 诊断 恢复默认 重置 打开目录 storage directory path database migration credentials privacy export import diagnostics reset default",
  },
  about: {
    title: "关于",
    keywords:
      "版本 更新 检查更新 功能 技术栈 about version update release features",
  },
};

/** What the status badge in the sidebar currently reports. */
export interface SettingsStatus {
  text: string;
  error: boolean;
}

interface Props {
  appearance: AppearanceSettings;
  onAppearanceChange: (value: AppearanceSettings) => void;
  preview: ReactNode;
  status: SettingsStatus;
  canEdit: boolean;
  canSwitchStorage: boolean;
  onStorageChanged: (imported?: boolean) => Promise<void>;
  storageRevision: number;
  onWaterGoalChange: (goalMl: number) => void;
  onQuotaChange: (quota: PreviewQuota | null) => void;
  todaySummary?: TodaySummary;
}

const navGroups: { label: string; ids: Page[] }[] = [
  { label: "通用", ids: ["appearance", "behavior", "reminder"] },
  { label: "功能", ids: ["pomodoro", "water", "sedentary", "countdown"] },
  { label: "服务", ids: ["mail", "messages", "ai"] },
  { label: "系统", ids: ["status", "storage", "about"] },
];

const navIcons: Record<Page, ReactNode> = {
  appearance: <BgColorsOutlined />,
  behavior: <ControlOutlined />,
  reminder: <BellOutlined />,
  pomodoro: <FieldTimeOutlined />,
  water: <CoffeeOutlined />,
  sedentary: <RiseOutlined />,
  countdown: <HourglassOutlined />,
  status: <NotificationOutlined />,
  mail: <MailOutlined />,
  messages: <MessageOutlined />,
  ai: <RobotOutlined />,
  storage: <DatabaseOutlined />,
  about: <InfoCircleOutlined />,
};

export function SettingsPage({
  appearance,
  onAppearanceChange,
  preview,
  status,
  canEdit,
  canSwitchStorage,
  onStorageChanged,
  storageRevision,
  onWaterGoalChange,
  onQuotaChange,
  todaySummary,
}: Props) {
  const [page, setPage] = useState<Page>("appearance");
  const [section, setSection] = useState<AppearanceSection>("style");
  const [query, setQuery] = useState("");
  const contentRef = useRef<HTMLElement>(null);
  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 });
  }, [page]);
  const search = query.trim().toLowerCase();
  const matchesWidgets =
    !!search && widgetTerms.some((word) => word.startsWith(search));
  const matchesPages =
    !!search && pageOrderTerms.some((word) => word.startsWith(search));

  function navigate(next: Page) {
    if (next === "appearance" && (search || page !== next)) {
      setSection(matchesPages ? "pages" : matchesWidgets ? "widgets" : "style");
    }
    setPage(next);
    setQuery("");
  }

  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(() =>
    window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light",
  );
  useEffect(() => watchSystemTheme(setSystemTheme), []);
  const dark = resolveTheme(appearance.theme, systemTheme) === "dark";

  useEffect(() => {
    document.documentElement.dataset.settingsTheme = dark ? "dark" : "light";
    return () => {
      delete document.documentElement.dataset.settingsTheme;
    };
  }, [dark]);

  // The desktop menu belongs to the app, not the browser engine: right click
  // shows nothing except inside editable fields, where copy/paste stays.
  useEffect(() => {
    const onContextMenu = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable='true']")) return;
      event.preventDefault();
    };
    document.addEventListener("contextmenu", onContextMenu);
    return () => document.removeEventListener("contextmenu", onContextMenu);
  }, []);

  const menuItems = useMemo(
    () =>
      navGroups
        .map((group) => ({
          type: "group" as const,
          label: t(group.label, appearance.language),
          children: group.ids
            .filter((id) => {
              const { title, keywords } = pageMeta[id];
              return (
                !search ||
                (id === "appearance" && (matchesWidgets || matchesPages)) ||
                title.includes(search) ||
                t(title, "en-US").toLowerCase().startsWith(search) ||
                keywords
                  .toLowerCase()
                  .split(" ")
                  .some((word) => word.startsWith(search))
              );
            })
            .map((id) => ({
              key: id,
              icon: navIcons[id],
              label: t(pageMeta[id].title, appearance.language),
            })),
        }))
        .filter((group) => group.children.length > 0),
    [appearance.language, search, matchesWidgets, matchesPages],
  );

  const meta = pageMeta[page];
  const syncState = status.error
    ? "error"
    : canSwitchStorage
      ? "ready"
      : "syncing";
  const compactPage =
    page === "appearance" || page === "behavior" || page === "reminder";

  return (
    <SettingsTheme dark={dark} language={appearance.language}>
      <Layout className="antd-settings">
        <SettingsTitleBar />
        <Layout hasSider className="settings-workspace">
          <Layout.Sider
            width="clamp(168px, 17vw, 208px)"
            className="antd-sider"
            theme={dark ? "dark" : "light"}
          >
            <div className="settings-search">
              <Input
                size="small"
                allowClear
                prefix={<SearchOutlined />}
                aria-label={t("搜索设置")}
                placeholder={t("搜索设置")}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return;
                  if (event.key === "Escape") setQuery("");
                  const first = menuItems[0]?.children[0];
                  if (event.key === "Enter" && search && first)
                    navigate(first.key);
                }}
              />
              {search && !menuItems.length && (
                <Typography.Text type="secondary" role="status">
                  {t("未找到相关设置")}
                </Typography.Text>
              )}
            </div>
            <Menu
              theme={dark ? "dark" : "light"}
              mode="inline"
              selectedKeys={[page]}
              items={menuItems}
              onClick={({ key }) => navigate(key as Page)}
              className="antd-menu"
            />
            <div className="antd-quick-settings">
              <Segmented
                aria-label={t("界面主题")}
                disabled={!canEdit}
                block
                size="small"
                value={appearance.theme}
                onChange={(value) =>
                  onAppearanceChange({
                    ...appearance,
                    theme: value as AppearanceSettings["theme"],
                  })
                }
                options={[
                  {
                    value: "system",
                    label: (
                      <Tooltip title={t("跟随系统")}>
                        <DesktopOutlined aria-label={t("跟随系统")} />
                      </Tooltip>
                    ),
                  },
                  {
                    value: "light",
                    label: (
                      <Tooltip title={t("浅色")}>
                        <SunOutlined aria-label={t("浅色")} />
                      </Tooltip>
                    ),
                  },
                  {
                    value: "dark",
                    label: (
                      <Tooltip title={t("深色")}>
                        <MoonOutlined aria-label={t("深色")} />
                      </Tooltip>
                    ),
                  },
                ]}
              />
              <Tooltip
                title={
                  appearance.language === "zh-CN"
                    ? "Switch to English"
                    : "切换到中文"
                }
              >
                <Button
                  size="small"
                  icon={<TranslationOutlined />}
                  aria-label={t("界面语言")}
                  disabled={!canEdit}
                  onClick={() =>
                    onAppearanceChange({
                      ...appearance,
                      language:
                        appearance.language === "zh-CN" ? "en-US" : "zh-CN",
                    })
                  }
                />
              </Tooltip>
            </div>
            <div className="antd-status" data-state={syncState} role="status">
              <span className="settings-status-dot" aria-hidden="true" />
              <span>{status.text}</span>
            </div>
          </Layout.Sider>

          <Layout.Content ref={contentRef} className="antd-content">
            <div
              className={`antd-page${compactPage ? " antd-page-compact" : ""}`}
            >
              <Typography.Title level={3} className="antd-page-title">
                {t(meta.title)}
              </Typography.Title>
              <div className="antd-page-body settings-responsive-container">
                <div
                  key={page === "storage" ? page : `${page}:${storageRevision}`}
                  className="antd-page-stage"
                >
                  {page === "appearance" && (
                    <AppearancePage
                      visibleSection={section}
                      setVisibleSection={setSection}
                      appearance={appearance}
                      onAppearanceChange={onAppearanceChange}
                      preview={preview}
                      canEdit={canEdit}
                      todaySummary={todaySummary}
                      onNavigateHealth={(target) => navigate(target)}
                    />
                  )}
                  {page === "behavior" && (
                    <BehaviorSettings
                      appearance={appearance}
                      onAppearanceChange={onAppearanceChange}
                      canEdit={canEdit}
                    />
                  )}
                  {page === "reminder" && (
                    <ReminderSettings
                      appearance={appearance}
                      onAppearanceChange={onAppearanceChange}
                      canEdit={canEdit}
                    />
                  )}
                  {page === "pomodoro" && (
                    <PomodoroSettings
                      appearance={appearance}
                      onAppearanceChange={onAppearanceChange}
                      canEdit={canEdit}
                    />
                  )}
                  {page === "status" && (
                    <StatusSettings
                      appearance={appearance}
                      onAppearanceChange={onAppearanceChange}
                      canEdit={canEdit}
                    />
                  )}
                  {page === "water" && (
                    <WaterSettings onGoalChange={onWaterGoalChange} />
                  )}
                  {page === "sedentary" && <SedentarySettings />}
                  {page === "countdown" && <CountdownSettings />}
                  {page === "storage" && (
                    <StorageSettings
                      canSwitch={canSwitchStorage}
                      canEdit={canEdit}
                      onChanged={onStorageChanged}
                      resetMonitor={appearance.targetMonitorId !== null}
                      onResetDefaults={() =>
                        onAppearanceChange({ ...defaultAppearance })
                      }
                    />
                  )}
                  {page === "mail" && <MailSettings />}
                  {page === "messages" && (
                    <MessagesSettings
                      appearance={appearance}
                      onAppearanceChange={onAppearanceChange}
                      canEdit={canEdit}
                    />
                  )}
                  {page === "ai" && (
                    <AiSettings onQuotaChange={onQuotaChange} />
                  )}
                  {page === "about" && (
                    <AboutSettings onStorage={() => navigate("storage")} />
                  )}
                </div>
              </div>
            </div>
          </Layout.Content>
        </Layout>
      </Layout>
    </SettingsTheme>
  );
}
