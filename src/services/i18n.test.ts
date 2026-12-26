import { describe, expect, it } from "vitest";
import { getLanguage, languageOptions, setLanguage, t } from "./i18n";

const sources = import.meta.glob<string>(
  ["../**/*.{ts,tsx}", "!../**/*.test.{ts,tsx}"],
  { query: "?raw", import: "default", eager: true },
);

describe("English UI translations", () => {
  it("covers static Chinese t calls across the frontend", () => {
    const missing = new Set<string>();
    for (const source of Object.values(sources)) {
      for (const [, key] of source.matchAll(/\bt\(\s*["']([^"'\n]+)["']/g)) {
        if (/\p{Script=Han}/u.test(key) && t(key, "en-US") === key) {
          missing.add(key);
        }
      }
    }
    expect(Object.keys(sources)).toContain("../App.tsx");
    expect([...missing]).toEqual([]);
  });

  it("translates labels passed through metadata and switches languages", () => {
    expect(languageOptions.map((option) => option.value)).toEqual([
      "zh-CN",
      "en-US",
    ]);
    const original = getLanguage();
    try {
      setLanguage("en-US");
      for (const key of [
        "网易 163",
        "网易 126",
        "QQ 邮箱",
        "其他 IMAP 邮箱",
        "消息提醒",
        "微信消息提醒",
        "QQ消息提醒",
        "有微信提醒，点击查看",
        "微信演示提醒，点击查看",
        "有QQ提醒，点击查看",
        "QQ演示提醒，点击查看",
        "在消息提醒设置中开启微信消息上岛。",
        "在消息提醒设置中开启QQ消息上岛。",
      ]) {
        expect(t(key)).not.toBe(key);
      }
    } finally {
      setLanguage(original);
    }
  });
});
