import { App as AntApp, ConfigProvider, theme as antdTheme } from "antd";
import type { ThemeConfig } from "antd";
import zhCN from "antd/locale/zh_CN";
import enUS from "antd/locale/en_US";
import { useMemo, type ReactNode } from "react";
import type { Language } from "../../services/i18n";

const fontFamily =
  '"Segoe UI Variable Text", "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", system-ui, sans-serif';

// Ant derives hover, disabled and popup colours from concrete values.
// Keep the source colours paired with the two palettes in tokens.css.
function createSettingsTheme(dark: boolean): ThemeConfig {
  const canvas = dark ? "#0f1014" : "#f4f5f8";
  const sider = dark ? "#14151a" : "#f9fafb";
  const card = dark ? "#1a1c22" : "#ffffff";
  const elevated = dark ? "#252933" : "#ffffff";
  const divider = dark ? "rgba(255,255,255,.08)" : "rgba(15,23,42,.07)";
  const text = dark ? "#e5e8ef" : "#273145";
  const muted = dark ? "#a8b0c1" : "#58657a";
  const hover = dark ? "#282c36" : "#edf0f6";
  const accent = dark ? "#92b3ff" : "#255edb";
  const selected = dark ? "#263552" : "#e9f0ff";
  const primary = dark ? "#477ae0" : accent;
  const field = {
    colorBgContainer: dark ? "#1d2028" : card,
    controlHeight: 32,
    controlHeightSM: 26,
    activeBorderColor: accent,
    hoverBorderColor: dark ? "#6985bb" : "#97b0e7",
  };

  return {
    algorithm: dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
    token: {
      fontFamily,
      fontSize: 13,
      fontSizeHeading3: 21,
      borderRadius: 8,
      borderRadiusSM: 6,
      borderRadiusLG: 14,
      colorPrimary: primary,
      colorInfo: primary,
      colorLink: accent,
      colorBgLayout: canvas,
      colorBgContainer: card,
      colorBgElevated: elevated,
      colorBorder: dark ? "#3e4452" : "#d6dce6",
      colorBorderSecondary: divider,
      colorSplit: divider,
      colorText: text,
      colorTextHeading: dark ? "#f6f8ff" : "#151c2b",
      colorTextSecondary: muted,
      colorTextPlaceholder: dark ? "#9099ac" : "#69768b",
      colorTextDisabled: dark ? "#838b9b" : "#8891a1",
      motionEaseOut: "cubic-bezier(0.22, 1, 0.36, 1)",
    },
    components: {
      Typography: { titleMarginTop: 0, titleMarginBottom: 8 },
      Layout: { siderBg: sider, bodyBg: canvas },
      Card: {
        headerFontSize: 14,
        headerHeight: 42,
        paddingLG: 18,
        headerBg: "transparent",
      },
      Menu: {
        itemHeight: 34,
        itemBorderRadius: 9,
        itemMarginInline: 10,
        iconSize: 15,
        groupTitleFontSize: 11,
        itemBg: "transparent",
        darkItemBg: "transparent",
        subMenuItemBg: "transparent",
        darkSubMenuItemBg: "transparent",
        itemColor: text,
        darkItemColor: text,
        itemHoverBg: hover,
        darkItemHoverBg: hover,
        itemHoverColor: text,
        darkItemHoverColor: text,
        itemSelectedBg: selected,
        darkItemSelectedBg: selected,
        itemSelectedColor: accent,
        darkItemSelectedColor: accent,
        activeBarBorderWidth: 0,
      },
      Segmented: {
        trackBg: dark ? "#242832" : "#eef1f6",
        trackPadding: 3,
        itemColor: muted,
        itemHoverBg: dark ? "#303540" : "#e4e9f1",
        itemHoverColor: text,
        itemSelectedBg: dark ? "#383e4b" : card,
        itemSelectedColor: text,
      },
      Input: { ...field, activeShadow: "0 0 0 3px rgba(78,130,235,.15)" },
      Select: {
        ...field,
        optionSelectedBg: selected,
        optionSelectedColor: accent,
        optionActiveBg: hover,
      },
      Button: {
        fontWeight: 500,
        defaultShadow: "0 1px 2px rgba(15,23,42,.04)",
        primaryShadow: "0 2px 4px rgba(33,88,205,.16)",
        defaultHoverColor: accent,
        defaultHoverBorderColor: accent,
      },
      Slider: {
        trackBg: dark ? "#6796fe" : primary,
        trackHoverBg: accent,
        handleColor: dark ? "#92b3ff" : primary,
        railBg: dark ? "#383e4b" : "#e4e9f1",
      },
      Switch: {
        colorPrimary: dark ? "#598df5" : primary,
        colorPrimaryHover: dark ? "#76a1fa" : "#4279ed",
        trackHeight: 22,
        trackMinWidth: 40,
        handleSize: 18,
        trackPadding: 2,
      },
    },
  };
}

const lightTheme = createSettingsTheme(false);
const darkTheme = createSettingsTheme(true);

/** Ant Design theme shared by every settings page. */
export function SettingsTheme({
  dark,
  language,
  children,
}: {
  dark: boolean;
  language: Language;
  children: ReactNode;
}) {
  // Keep one theme object per mode; rebuilding it on every keystroke makes
  // antd recompute every token and can flash the whole page.
  const theme = useMemo(() => (dark ? darkTheme : lightTheme), [dark]);
  return (
    <ConfigProvider locale={language === "en-US" ? enUS : zhCN} theme={theme}>
      <AntApp>{children}</AntApp>
    </ConfigProvider>
  );
}
