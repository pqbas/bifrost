import { sanitizeNameText } from "@bifrost/shared";

export type Escaper = (value: string) => string;

export const oneLine: Escaper = (value) => sanitizeNameText(value);

export const jsComment: Escaper = (value) => oneLine(value).replace(/\*\//g, "*\\/");

export const pyDocstring: Escaper = (value) => {
  const text = oneLine(value).replace(/\\/g, "\\\\");
  return text.replace(/"/g, (q, i: number) => (i === 0 || i === text.length - 1 || text[i - 1] === '"' || text[i + 1] === '"' ? '\\"' : q));
};

export const hashComment: Escaper = oneLine;

export const html: Escaper = (value) =>
  oneLine(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

export const terraformTemplate: Escaper = (value) => value.replace(/\$\{/g, () => "$${").replace(/%\{/g, () => "%%{");

export const markdown: Escaper = (value) => oneLine(value).replace(/[\\`*_[\]<>|~]/g, (c) => `\\${c}`);

export function markdownCode(value: string | number): string {
  const text = oneLine(String(value));
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  const pad = longest > 0 || text.startsWith("`") || text.endsWith("`") ? " " : "";
  return `${fence}${pad}${text}${pad}${fence}`;
}
