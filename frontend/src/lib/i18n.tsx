"use client";

/**
 * VINLAB 通用轻量 i18n（零 npm 依赖）—— 中/英双语强制，全项目通用。
 *
 * 规范见 docs/universal-standards.md §3：
 * - 语言：zh-CN（默认）/ en-US，键集必须一致（check:i18n 校验）
 * - 组件内用 useT()；组件外（lib/format 等）用 translate()
 * - 缺键回退 zh-CN -> 键名本身；dev 模式 console.warn
 * - 持久化 localStorage["vinlab.lang"]；初始按 navigator.language 判定
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import enUS from "@/locales/en-US.json";
import zhCN from "@/locales/zh-CN.json";

export type Lang = "zh-CN" | "en-US";

export const LANGS: readonly Lang[] = ["zh-CN", "en-US"];
// 语言切换按钮的自指标签（不可翻译为其他语言）
export const LANG_LABELS: Record<Lang, string> = { "zh-CN": "中", "en-US": "EN" }; // i18n-exempt
export const STORAGE_KEY = "vinlab.lang";

const DICTS: Record<Lang, Record<string, string>> = {
  "zh-CN": zhCN as Record<string, string>,
  "en-US": enUS as Record<string, string>,
};

/** 运行期语言（供组件外代码 translate() 使用，由 Provider 同步） */
let runtimeLang: Lang = "zh-CN";

export function setRuntimeLang(lang: Lang): void {
  runtimeLang = lang;
}

export function detectLang(): Lang {
  if (typeof window === "undefined") return "zh-CN";
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === "zh-CN" || saved === "en-US") return saved;
  } catch {
    /* localStorage 不可用时忽略 */
  }
  return navigator.language?.toLowerCase().startsWith("zh") ? "zh-CN" : "en-US";
}

/** 纯函数翻译：组件内外通用 */
export function translate(key: string, params?: Record<string, string | number>): string {
  const dict = DICTS[runtimeLang] ?? {};
  let value = dict[key];
  if (value === undefined) {
    value = DICTS["zh-CN"][key];
    if (value === undefined) {
      if (process.env.NODE_ENV !== "production") {
        console.warn(`[i18n] missing key: ${key}`);
      }
      value = key;
    }
  }
  if (params) {
    for (const [name, raw] of Object.entries(params)) {
      value = value.split(`{${name}}`).join(String(raw));
    }
  }
  return value;
}

export interface I18nApi {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: typeof translate;
}

const I18nContext = createContext<I18nApi | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("zh-CN");

  // 挂载后按持久化 / 浏览器语言校准（避免 SSR 水合不一致）
  useEffect(() => {
    const detected = detectLang();
    setRuntimeLang(detected);
    setLangState(detected);
    document.documentElement.lang = detected;
  }, []);

  // 文档标题跟随语言（Next metadata 提供品牌初值）
  useEffect(() => {
    document.title = translate("meta.title");
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    setRuntimeLang(next);
    setLangState(next);
    document.documentElement.lang = next;
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* 忽略持久化失败 */
    }
  }, []);

  const t = useCallback<typeof translate>((key, params) => translate(key, params), []);

  const value = useMemo<I18nApi>(() => ({ lang, setLang, t }), [lang, setLang, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nApi {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used within <I18nProvider>");
  return ctx;
}

/** 便捷钩子：const t = useT(); t("nav.overview") */
export function useT(): typeof translate {
  return useI18n().t;
}
