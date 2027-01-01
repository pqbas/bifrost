export type Span = readonly [start: number, end: number];
export type SecretRule = (text: string) => Span[];

const REDACTED = "[redacted]";

const QUOTE = "[\"'`]";
const QUOTED_VALUE = `\\\\*(?<quote>${QUOTE})(?<quoted>(?:(?!\\k<quote>)[^\\r\\n\\\\]|\\\\+(?!\\\\|\\k<quote>))*)`;
const BARE_VALUE = `(?<bare>(?:[^\\s"'\`\\\\,;&)\\]}]|\\\\+(?!\\\\|${QUOTE}))+)`;

export function matches(pattern: RegExp): SecretRule {
  const all = new RegExp(pattern.source, `${pattern.flags.replace("g", "")}g`);
  return (text) => Array.from(text.matchAll(all), (m): Span => [m.index, m.index + m[0].length]);
}

const escaped = (literal: string): string => literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const wordsStartingWith = (prefixes: readonly string[]): SecretRule =>
  matches(new RegExp(`(?<![A-Za-z0-9])(?:${prefixes.map(escaped).join("|")})[A-Za-z0-9_.-]{15,}[A-Za-z0-9_-]`));

export function valueAfter(prefixSource: string, flags = ""): SecretRule {
  const source = `(?:${prefixSource})(?:${QUOTED_VALUE}|${BARE_VALUE})`;
  return (text) => {
    const pattern = new RegExp(source, `${flags}g`);
    const spans: Span[] = [];
    for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
      const value = m.groups?.quoted ?? m.groups?.bare ?? "";
      const end = m.index + m[0].length;
      const start = end - value.length;
      if (value) spans.push([start, end]);
      const resumeInsideValue = start;
      pattern.lastIndex = resumeInsideValue;
    }
    return spans;
  };
}

export function exactValue(value: string): SecretRule {
  return (text) => {
    const spans: Span[] = [];
    if (!value) return spans;
    for (let at = text.indexOf(value); at >= 0; at = text.indexOf(value, at + 1)) spans.push([at, at + value.length]);
    return spans;
  };
}

function mergeOverlapping(spans: readonly Span[]): Span[] {
  const merged: Array<[number, number]> = [];
  for (const [start, end] of [...spans].sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && start < last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

export function replaceSpans(text: string, spans: readonly Span[]): string {
  let out = "";
  let from = 0;
  for (const [start, end] of mergeOverlapping(spans)) {
    out += text.slice(from, start) + REDACTED;
    from = end;
  }
  return out + text.slice(from);
}
