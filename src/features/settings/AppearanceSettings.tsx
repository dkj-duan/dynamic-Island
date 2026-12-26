import { Button, Segmented, Select, Space, Switch, Tooltip } from "antd";
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  BellOutlined,
  CalendarOutlined,
  ClockCircleOutlined,
  CustomerServiceOutlined,
  DashboardOutlined,
  FieldTimeOutlined,
  FireOutlined,
  HourglassOutlined,
  PlusOutlined,
  PoweroffOutlined,
  RobotOutlined,
  RiseOutlined,
  SoundOutlined,
  RightOutlined,
  WifiOutlined,
  SmileOutlined,
} from "@ant-design/icons";
import { Droplet } from "lucide-react";
import type { ReactNode } from "react";
import { IslandStyleSection } from "./IslandStyleSettings";
import { Section } from "./ui/Section";
import { ISLAND_PAGES, type IslandTab } from "../../domain/islandPages";
import {
  islandMascots,
  visibleIslandPages,
  type AppearanceSettings,
  type IdleWidgetId,
  type IslandMascotId,
  type IslandMascotPlacement,
  type PomodoroIdleView,
} from "../../domain/settings";
import { IslandMascot } from "../island/IslandMascot";
import { IslandPreview } from "../island/IslandPreview";
import {
  IDLE_WIDGET_MODES,
  type IdleWidgetMode,
} from "../island/idleWidgetData";
import { t } from "../../services/i18n";

export interface TodaySummary {
  pomodoros: number;
  focusMinutes: number;
  waterPercent: number;
  standBreaks: number;
  streak: number;
}

export type HealthShortcutPage = "pomodoro" | "water" | "sedentary";

const idleWidgetOptions: {
  id: IdleWidgetId;
  label: string;
  icon: ReactNode;
}[] = [
  { id: "clock", label: "时钟", icon: <ClockCircleOutlined /> },
  { id: "mascot", label: "小岛伙伴", icon: <SmileOutlined /> },
  { id: "quota", label: "常驻额度", icon: <RobotOutlined /> },
  { id: "water", label: "喝水进度", icon: <Droplet size={14} /> },
  { id: "pomodoro", label: "番茄进度", icon: <FieldTimeOutlined /> },
  { id: "music", label: "正在播放", icon: <CustomerServiceOutlined /> },
  { id: "battery", label: "电池与充电", icon: <PoweroffOutlined /> },
  { id: "focus", label: "今日专注", icon: <FireOutlined /> },
  { id: "streak", label: "连续专注", icon: <CalendarOutlined /> },
  { id: "volume", label: "音量与静音", icon: <SoundOutlined /> },
  { id: "bluetooth", label: "蓝牙耳机电量", icon: <WifiOutlined /> },
  { id: "waterTimer", label: "喝水倒计时", icon: <BellOutlined /> },
  { id: "countdown", label: "倒计时", icon: <HourglassOutlined /> },
  { id: "sedentary", label: "久坐时长", icon: <RiseOutlined /> },
  { id: "perf", label: "系统性能", icon: <DashboardOutlined /> },
];

const pomodoroViewOptions: { value: PomodoroIdleView; label: string }[] = [
  { value: "count", label: "今日个数" },
  { value: "focus", label: "专注分钟" },
  { value: "cycle", label: "本轮轮次" },
];

const mascotLabels: Record<IslandMascotId, string> = {
  classic: "经典伙伴",
  golden: "奶蛙",
};

const islandSizeOptions = [
  { value: 0.8, label: "特小" },
  { value: 0.9, label: "小" },
  { value: 1, label: "适中" },
  { value: 1.1, label: "大" },
  { value: 1.2, label: "特大" },
];

const idleChangeMinutesOptions = [
  { value: 1, label: "1 分钟" },
  { value: 3, label: "3 分钟" },
  { value: 5, label: "5 分钟" },
  { value: 10, label: "10 分钟" },
  { value: 15, label: "15 分钟" },
];

const idleWidgetGroups: { key: IdleWidgetMode; label: string; hint: string }[] =
  [
    { key: "persistent", label: "常驻显示", hint: "有数据即显示" },
    { key: "active", label: "活跃显示", hint: "随状态出现" },
    { key: "change", label: "变化显示", hint: "数值变化后短暂出现" },
  ];

export type AppearanceSection = "style" | "widgets" | "pages";

export function AppearancePage({
  visibleSection,
  setVisibleSection,
  appearance,
  onAppearanceChange,
  preview,
  canEdit,
  todaySummary,
  onNavigateHealth,
}: {
  appearance: AppearanceSettings;
  onAppearanceChange: (value: AppearanceSettings) => void;
  preview: ReactNode;
  canEdit: boolean;
  visibleSection: AppearanceSection;
  setVisibleSection: (section: AppearanceSection) => void;
  todaySummary?: TodaySummary;
  onNavigateHealth?: (page: HealthShortcutPage) => void;
}) {
  const visiblePages = visibleIslandPages(appearance);

  function toggleIdleWidget(id: IdleWidgetId) {
    const enabled = appearance.idleWidgets.includes(id);
    const widgets = enabled
      ? appearance.idleWidgets.filter((item) => item !== id)
      : [...appearance.idleWidgets, id];
    onAppearanceChange({ ...appearance, idleWidgets: widgets });
  }

  function moveIslandPage(index: number, delta: -1 | 1) {
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= appearance.islandPagesOrder.length) {
      return;
    }
    const order = [...appearance.islandPagesOrder];
    const [moved] = order.splice(index, 1);
    order.splice(nextIndex, 0, moved);
    onAppearanceChange({ ...appearance, islandPagesOrder: order });
  }

  function toggleIslandPage(id: IslandTab, visible: boolean) {
    if (!visible && visiblePages.length <= 1) return;
    const hidden = visible
      ? appearance.hiddenIslandPages.filter((page) => page !== id)
      : [...appearance.hiddenIslandPages, id];
    onAppearanceChange({ ...appearance, hiddenIslandPages: hidden });
  }

  return (
    <div className="antd-stack appearance-page" data-section={visibleSection}>
      {todaySummary && onNavigateHealth && (
        <div
          className="today-overview-strip"
          role="region"
          aria-label={t("今日概览")}
        >
          <span className="today-overview-heading">{t("今日概览")}</span>
          <div className="today-overview-metrics">
            <button
              type="button"
              className="today-overview-item"
              onClick={() => onNavigateHealth("pomodoro")}
            >
              <FieldTimeOutlined className="today-overview-icon is-focus" />
              <span className="today-overview-label">{t("专注时长")}</span>
              <strong>
                {todaySummary.focusMinutes} <span>{t("分钟")}</span>
                <small>
                  {todaySummary.pomodoros} {t("个番茄")}
                </small>
              </strong>
              <RightOutlined
                className="today-overview-arrow"
                aria-hidden="true"
              />
            </button>
            <button
              type="button"
              className="today-overview-item"
              onClick={() => onNavigateHealth("water")}
            >
              <span className="today-overview-icon is-water" aria-hidden="true">
                <Droplet size={18} />
              </span>
              <span className="today-overview-label">{t("喝水进度")}</span>
              <strong>{todaySummary.waterPercent}%</strong>
              <RightOutlined
                className="today-overview-arrow"
                aria-hidden="true"
              />
            </button>
            <button
              type="button"
              className="today-overview-item"
              onClick={() => onNavigateHealth("sedentary")}
            >
              <RiseOutlined className="today-overview-icon is-stand" />
              <span className="today-overview-label">{t("起身次数")}</span>
              <strong>
                {todaySummary.standBreaks} <span>{t("次")}</span>
              </strong>
              <RightOutlined
                className="today-overview-arrow"
                aria-hidden="true"
              />
            </button>
            <button
              type="button"
              className="today-overview-item"
              onClick={() => onNavigateHealth("pomodoro")}
            >
              <FireOutlined className="today-overview-icon is-streak" />
              <span className="today-overview-label">{t("连续专注")}</span>
              <strong>
                {todaySummary.streak} <span>{t("天")}</span>
              </strong>
              <RightOutlined
                className="today-overview-arrow"
                aria-hidden="true"
              />
            </button>
          </div>
        </div>
      )}

      <Section
        title={t("桌面预览")}
        extra={
          <Space wrap size={8}>
            <span className="section-inline-note">{t("灵动岛大小")}</span>
            <Segmented
              size="small"
              aria-label={t("灵动岛大小")}
              value={appearance.scale}
              disabled={!canEdit}
              onChange={(value) =>
                onAppearanceChange({ ...appearance, scale: value as number })
              }
              options={islandSizeOptions.map((option) => ({
                value: option.value,
                label: t(option.label),
              }))}
            />
          </Space>
        }
      >
        <div className="preview-stage">
          {visibleSection === "widgets" ? (
            <IslandPreview
              appearance={appearance}
              quota={{
                provider: "codex-local",
                items: [
                  { label: t("5 小时"), value: "72%" },
                  { label: t("每周"), value: "48%" },
                ],
              }}
              onReorder={(widgets) =>
                onAppearanceChange({ ...appearance, idleWidgets: widgets })
              }
            />
          ) : (
            preview
          )}
        </div>
      </Section>

      <div className="appearance-section-switch">
        <Segmented
          block
          size="small"
          aria-label={t("外观")}
          value={visibleSection}
          onChange={(value) => setVisibleSection(value as AppearanceSection)}
          options={[
            { value: "style", label: t("灵动岛样式") },
            { value: "widgets", label: t("空闲组件") },
            { value: "pages", label: t("展开页面") },
          ]}
        />
      </div>
      {visibleSection === "style" && (
        <div className="appearance-style-panel">
          <IslandStyleSection
            appearance={appearance}
            onAppearanceChange={onAppearanceChange}
            canEdit={canEdit}
          />
        </div>
      )}

      {visibleSection === "widgets" && (
        <Section
          className="appearance-widgets-panel"
          title={t("空闲组件")}
          extra={
            <Space wrap size={8}>
              <span className="section-inline-note">{t("伙伴形象")}</span>
              <Segmented
                size="small"
                aria-label={t("伙伴形象")}
                value={appearance.islandMascot}
                disabled={!canEdit}
                onChange={(islandMascot) =>
                  onAppearanceChange({ ...appearance, islandMascot })
                }
                options={islandMascots.map((value) => ({
                  value,
                  label: (
                    <span className="mascot-option">
                      <IslandMascot mascot={value} thumbnail />
                      {t(mascotLabels[value])}
                    </span>
                  ),
                }))}
              />
              <span className="section-inline-note">
                {appearance.idleWidgets.length} / {idleWidgetOptions.length}
              </span>
            </Space>
          }
        >
          <div className="appearance-idle-grid">
            {/* Widgets grouped by how they earn their slot: click a chip to put
            it on the island, click again to take it off. Order is adjusted
            by dragging inside the desktop preview above. */}
            <div className="appearance-widget-groups">
              {idleWidgetGroups.map((group) => (
                <div key={group.key} className="antd-widget-group">
                  <div className="antd-widget-group-label">
                    <span className="antd-widget-tier">{t(group.label)}</span>
                    <span className="section-inline-note">
                      {" "}
                      {t(group.hint)}
                    </span>
                  </div>
                  <div className="antd-widget-chips is-unified">
                    {idleWidgetOptions
                      .filter(
                        (option) => IDLE_WIDGET_MODES[option.id] === group.key,
                      )
                      .map((option) => {
                        const on = appearance.idleWidgets.includes(option.id);
                        return (
                          <button
                            type="button"
                            disabled={!canEdit}
                            key={option.id}
                            className={`antd-widget-chip is-widget-toggle ${
                              on ? "is-on" : "is-off"
                            }`}
                            aria-pressed={on}
                            title={
                              on
                                ? `${t("移除")} ${t(option.label)}`
                                : `${t("添加")} ${t(option.label)}`
                            }
                            onClick={() => toggleIdleWidget(option.id)}
                          >
                            <span
                              className="antd-widget-icon"
                              aria-hidden="true"
                            >
                              {option.icon}
                            </span>
                            <span className="antd-widget-label">
                              {t(option.label)}
                            </span>
                            {on ? null : (
                              <PlusOutlined className="antd-chip-add" />
                            )}
                          </button>
                        );
                      })}
                  </div>
                </div>
              ))}
            </div>

            <div className="appearance-idle-options">
              <div className="antd-setting-row">
                <div className="antd-setting-copy">
                  <div className="antd-setting-title">{t("伙伴位置")}</div>
                </div>
                <Select<IslandMascotPlacement>
                  size="small"
                  aria-label={t("伙伴位置")}
                  popupMatchSelectWidth={false}
                  className="companion-position-select"
                  value={appearance.islandMascotPlacement}
                  disabled={!canEdit}
                  options={[
                    { value: "inline", label: t("岛内") },
                    { value: "peek", label: t("岛后探头 · 靠左") },
                    { value: "peek-center", label: t("岛后探头 · 居中") },
                    { value: "peek-right", label: t("岛后探头 · 靠右") },
                  ]}
                  onChange={(islandMascotPlacement) =>
                    onAppearanceChange({
                      ...appearance,
                      islandMascotPlacement,
                      idleWidgets:
                        islandMascotPlacement !== "inline" &&
                        !appearance.idleWidgets.includes("mascot")
                          ? [...appearance.idleWidgets, "mascot"]
                          : appearance.idleWidgets,
                    })
                  }
                />
              </div>
              <div className="antd-setting-row">
                <div className="antd-setting-copy">
                  <div className="antd-setting-title">
                    {t("变化组件显示时长")}
                  </div>
                </div>
                <Select
                  size="small"
                  className="compact-duration-select"
                  aria-label={t("变化组件显示时长")}
                  value={appearance.idleChangeDisplayMinutes}
                  disabled={!canEdit}
                  onChange={(value) =>
                    onAppearanceChange({
                      ...appearance,
                      idleChangeDisplayMinutes: value as number,
                    })
                  }
                  options={idleChangeMinutesOptions.map((option) => ({
                    value: option.value,
                    label: t(option.label),
                  }))}
                />
              </div>

              <div className="antd-setting-row">
                <div className="antd-setting-copy">
                  <div className="antd-setting-title">{t("番茄组件显示")}</div>
                </div>
                <Select
                  size="small"
                  className="compact-duration-select"
                  aria-label={t("番茄组件显示")}
                  value={appearance.pomodoroView}
                  disabled={!canEdit}
                  onChange={(value) =>
                    onAppearanceChange({
                      ...appearance,
                      pomodoroView: value as PomodoroIdleView,
                    })
                  }
                  options={pomodoroViewOptions.map((option) => ({
                    value: option.value,
                    label: t(option.label),
                  }))}
                />
              </div>

              <div className="antd-setting-row">
                <div className="antd-setting-copy">
                  <div className="antd-setting-title">{t("岛上显示歌词")}</div>
                </div>
                <Switch
                  aria-label={t("岛上显示歌词")}
                  checked={appearance.islandLyrics}
                  disabled={!canEdit}
                  onChange={(checked) =>
                    onAppearanceChange({ ...appearance, islandLyrics: checked })
                  }
                />
              </div>
            </div>
          </div>
        </Section>
      )}

      {visibleSection === "pages" && (
        <Section
          className="appearance-pages-panel"
          title={t("展开页面")}
          extra={
            <span className="section-inline-note">
              {visiblePages.length} / {ISLAND_PAGES.length} ·{" "}
              {t("至少保留一个可见页面。")}
            </span>
          }
        >
          <div className="island-pages-grid">
            {appearance.islandPagesOrder.map((pageId, index) => {
              const page = ISLAND_PAGES.find((item) => item.id === pageId);
              if (!page) return null;
              const visible = !appearance.hiddenIslandPages.includes(pageId);
              const lastVisible = visible && visiblePages.length <= 1;
              const pageLabel = t(page.label);
              const toggle = (
                <Switch
                  size="small"
                  checked={visible}
                  disabled={!canEdit || lastVisible}
                  aria-label={`${visible ? t("隐藏页面") : t("显示页面")} ${pageLabel}`}
                  onChange={(checked) => toggleIslandPage(pageId, checked)}
                />
              );
              return (
                <div
                  key={pageId}
                  className={`island-page-item ${visible ? "" : "is-hidden"}`}
                >
                  <span className="island-page-index">{index + 1}</span>
                  <span className="island-page-name">
                    {pageLabel}
                    {!visible && (
                      <span className="island-page-hidden-tag">
                        {t("已隐藏")}
                      </span>
                    )}
                  </span>
                  <div className="island-page-actions">
                    <Button
                      type="text"
                      size="small"
                      icon={<ArrowUpOutlined />}
                      disabled={!canEdit || index === 0}
                      aria-label={`${t("上移")} ${pageLabel}`}
                      title={t("上移")}
                      onClick={() => moveIslandPage(index, -1)}
                    />
                    <Button
                      type="text"
                      size="small"
                      icon={<ArrowDownOutlined />}
                      disabled={
                        !canEdit ||
                        index === appearance.islandPagesOrder.length - 1
                      }
                      aria-label={`${t("下移")} ${pageLabel}`}
                      title={t("下移")}
                      onClick={() => moveIslandPage(index, 1)}
                    />
                    {lastVisible ? (
                      <Tooltip title={t("至少保留一个页面")}>{toggle}</Tooltip>
                    ) : (
                      toggle
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </Section>
      )}
    </div>
  );
}
