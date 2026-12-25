/**
 * The ideas board builds headlines on the server as "<company> <fixed phrase>"
 * (e.g. "Apple Inc. near 52-week high"). Translate the fixed phrase at render;
 * the company name and anything unrecognised stay as sent.
 */
const SUFFIX_TEMPLATES: ReadonlyArray<[suffix: string, template: string]> = [
  [" near 52-week high", "{name} near 52-week high"],
  [" volume breakout", "{name} volume breakout"],
  [" insider cluster buy", "{name} insider cluster buy"],
  [" insider buying", "{name} insider buying"],
  [" bulk/block deal", "{name} bulk/block deal"],
  [" results momentum", "{name} results momentum"],
];

const REVENUE_YOY = /^(.*) revenue \+(-?[\d.]+)% YoY$/;

export function localizeIdeaHeadline(
  headline: string | null | undefined,
  t: (text: string, vars?: Record<string, string | number>) => string,
): string {
  const text = String(headline ?? "");
  for (const [suffix, template] of SUFFIX_TEMPLATES) {
    if (text.length > suffix.length && text.endsWith(suffix)) {
      return t(template, { name: text.slice(0, -suffix.length) });
    }
  }
  const revenue = REVENUE_YOY.exec(text);
  if (revenue) return t("{name} revenue +{pct}% YoY", { name: revenue[1], pct: revenue[2] });
  return text;
}
