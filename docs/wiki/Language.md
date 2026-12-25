# Language / 语言

> **中文简介：** OpenTerminalUI 的界面可在英文和简体中文之间即时切换，无需刷新页面。可通过页脚的语言选择器、顶栏的 `中文/EN` 按钮、登录页、**账户 → 个人资料 → Language / 语言** 或 **设置 → 语言** 切换。选择保存在当前浏览器中（`localStorage` 键 `ot:language`），首次打开时会根据浏览器语言自动选择。菜单、导航、页面、面板、图表标签、表格和日期均已翻译；股票代码、公司名称、新闻、AI 回答、交易所和货币代码以及后端返回的消息保持原文。

The interface switches between **English** and **Simplified Chinese (简体中文)** instantly, without a reload.

---

## Switching language

| Where | Control |
|---|---|
| Footer status bar | `EN / 中文` selector |
| Top bar | `中文` / `EN` button (toggles) |
| Login page | `中文` / `English` link in the footer |
| Account → Profile | **Language / 语言** field |
| Settings | **Language** panel |

All five controls change the same setting, and every open screen re-renders in the new language.

### How the choice is kept

- Stored in the browser's `localStorage` under the key `ot:language` (values `en` or `zh`). It is per browser, not per account: signing in on another browser starts from that browser's setting.
- On first visit the language follows the browser: a `zh*` browser language starts in Chinese, anything else in English.
- `<html lang>` is set to `zh-CN` or `en`, so fonts, screen readers and line breaking follow the interface language.

---

## What is translated

- Navigation, menus, the command palette and the global shell
- Page titles, panels, buttons, form labels, empty states and the app's own status and error text
- Table headers and chart labels (OHLC, indicators, axes)
- Dates and times: in Chinese they use the `zh-CN` locale with a 24-hour clock (for example `12月25日`, `2026年12月`, `12月16日 13:30`), and charts use the matching locale

## What stays in its source language

| Stays as is | Why |
|---|---|
| Tickers, exchange codes, currency codes (`AAPL`, `NSE`, `USD`) | They are identifiers |
| Company, fund and index names | They come from data providers |
| News headlines and articles, filings and quotes from documents | Source text, often cited verbatim |
| AI agent answers and other model output | The interface does not translate model output |
| Messages returned by the backend or a provider (API error details, provider notes) | Generated server-side in English |
| Your own data (watchlist names, notes, dossiers) | Shown as you typed it |

---

## For contributors: how i18n works

The implementation is small and has no i18n library. It lives in `frontend/src/i18n/`:

| File | Role |
|---|---|
| `index.ts` | Language store (zustand, persisted as `ot:language`), `t()`, `useT()`, `translate()`, `LANGUAGE_OPTIONS`, `useDocumentLanguage()` |
| `format.ts` | Language-aware date/time helpers: `formatDate`, `formatTime`, `formatDateTime`, `formatMonthYear`, `dateTimeFormat`, `useDateFormat`, `dateFnsLocale`, `localizeMonthLabel`, `chartLocalization`, `useChartLocalization` |
| `locales/zh.ts` | Merges the dictionaries: every `locales/zh/*.ts` file (sorted), then the core strings in `zh.ts`, then the glossary |
| `locales/zh/*.ts` | Per-area dictionaries, each `export default` a `Record<string, string>` |
| `locales/zhGlossary.ts` | Final say on shared terms, applied last so one concept reads the same on every page |
| `__tests__/` | Fallback, re-render, persistence and navigation-coverage tests |

### English text is the key

```tsx
import { useT } from "../i18n";

function Panel({ market }: { market: string }) {
  const t = useT();                       // re-renders when the language changes
  return <h2>{t("Search {market} symbol", { market })}</h2>;
}
```

- `t("Settings")` returns `设置` in Chinese and `Settings` in English. A string with no Chinese entry falls back to English, so a missing translation never breaks a screen.
- Use `{name}` placeholders for values and pass them in the second argument. Keep the placeholders unchanged in the translation.
- In components use `useT()`. Outside React (stores, plain helpers) use `t()` from `i18n/index.ts`; it reads the current language once, so call it at render time, not at module load.
- Do not build sentences by concatenating translated fragments; translate the whole sentence with placeholders.

### `@@context` keys

When one English word needs two translations, add a context after `@@`:

```ts
t("Close@@ohlc")   // 收盘 (closing price)
t("Close")         // 关闭 (close a dialog)
```

English shows the text before `@@`. If a context key has no entry, the plain key's translation is used. Existing contexts include `ohlc`, `band`, `volatility`, `curve`, `sector`, `dataset`, `crypto`, `alert`, `theme` and `permission`.

### Adding or changing translations

1. Wrap the new UI text in `t()`.
2. Add `"English text": "中文"` to the dictionary file for that area under `locales/zh/` (or create a new file there; it is picked up automatically).
3. If the term is shared across screens (for example Open/Close, Equity, NAV), put it in `zhGlossary.ts` so it is consistent everywhere.
4. Leave tickers, exchange codes and currency codes untranslated.
5. Use the `format.ts` helpers instead of `toLocaleString()` with a hard-coded locale for dates and times.
6. Run the frontend tests (`npm test` in `frontend/`); `i18n.test.tsx` checks that every navigation section and item has a Chinese label.

The language switch is frontend-only. The backend has no locale setting and returns English text.
