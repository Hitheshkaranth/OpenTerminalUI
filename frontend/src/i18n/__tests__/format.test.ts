import { formatDistanceToNow } from "date-fns";
import { describe, expect, it } from "vitest";

import { dateFnsLocale, formatDate, formatDateTime, formatTime, localizeMonthLabel } from "../format";

const d = new Date("2026-12-16T13:30:00Z");

describe("i18n date formatting", () => {
  it("is identical to the original call in English", () => {
    const short = { month: "short", day: "numeric" } as const;
    expect(formatDate(d, short, "en-US", "en")).toBe(d.toLocaleDateString("en-US", short));
    expect(formatDate(d, undefined, undefined, "en")).toBe(d.toLocaleDateString());
    expect(formatDateTime(d, undefined, undefined, "en")).toBe(d.toLocaleString());
    const hm = { hour: "2-digit", minute: "2-digit" } as const;
    expect(formatTime(d, hm, undefined, "en")).toBe(d.toLocaleTimeString([], hm));
    expect(localizeMonthLabel("Feb 2027", "en")).toBe("Feb 2027");
    expect(dateFnsLocale("en")).toBeUndefined();
  });

  it("uses Chinese dates and a 24-hour clock in Chinese", () => {
    expect(formatDate(d, { month: "short", day: "numeric", timeZone: "UTC" }, "en-US", "zh")).toBe("12月16日");
    expect(formatDate(d, { month: "long", year: "numeric", timeZone: "UTC" }, "en-US", "zh")).toBe("2026年12月");
    expect(
      formatDateTime(d, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }, "en-US", "zh"),
    ).toBe("12月16日 13:30");
    expect(localizeMonthLabel("Feb 2027", "zh")).toBe("2027年2月");
    expect(localizeMonthLabel("Jan", "zh")).toBe("1月");
    expect(localizeMonthLabel("Crude Oil", "zh")).toBe("Crude Oil");
    expect(formatDistanceToNow(new Date(), { locale: dateFnsLocale("zh"), addSuffix: true })).toBe("不到 1 分钟前");
  });
});
