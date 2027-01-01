import type { Escaper } from "../../../shared/escape.js";

export type TemplateValue = string | number | boolean | undefined | TemplateView[];
export interface TemplateView {
  [key: string]: TemplateValue;
}

const STANDALONE_TAG = /^[ \t]*(\{\{[#^/][\w]+\}\})[ \t]*\r?\n/gm;
const OPEN_TAG = /\{\{([#^])(\w+)\}\}/;

function lookup(stack: TemplateView[], key: string): TemplateValue {
  for (let i = stack.length - 1; i >= 0; i--) {
    const scope = stack[i];
    if (scope && key in scope) return scope[key];
  }
  return undefined;
}

function closingIndex(body: string, name: string, from: number): number {
  const tag = new RegExp(`\\{\\{([#^/])${name}\\}\\}`, "g");
  tag.lastIndex = from;
  let depth = 1;
  for (let m = tag.exec(body); m; m = tag.exec(body)) {
    depth += m[1] === "/" ? -1 : 1;
    if (depth === 0) return m.index;
  }
  throw new Error(`unclosed section ${name}`);
}

const isEmpty = (value: TemplateValue): boolean => value === undefined || value === false || value === "" || (Array.isArray(value) && value.length === 0);

function renderVariables(text: string, stack: TemplateView[], escape: Escaper): string {
  return text.replace(/\{\{(&?)(\w+)\}\}/g, (_, rawMark: string, key: string) => {
    const value = lookup(stack, key);
    if (Array.isArray(value)) throw new Error(`${key} is a list, use a section`);
    if (value === undefined || value === false) return "";
    return rawMark ? String(value) : escape(String(value));
  });
}

function renderPart(text: string, stack: TemplateView[], escape: Escaper): string {
  const open = OPEN_TAG.exec(text);
  if (!open) return renderVariables(text, stack, escape);
  const [tag, mode, name] = open as unknown as [string, "#" | "^", string];
  const bodyStart = open.index + tag.length;
  const end = closingIndex(text, name, bodyStart);
  const body = text.slice(bodyStart, end);
  const after = text.slice(end + `{{/${name}}}`.length);
  const value = lookup(stack, name);
  let inner = "";
  if (mode === "^") inner = isEmpty(value) ? renderPart(body, stack, escape) : "";
  else if (Array.isArray(value)) inner = value.map((item) => renderPart(body, [...stack, item], escape)).join("");
  else if (!isEmpty(value)) inner = renderPart(body, stack, escape);
  return renderVariables(text.slice(0, open.index), stack, escape) + inner + renderPart(after, stack, escape);
}

export function renderTemplate(template: string, view: TemplateView, escape: Escaper): string {
  return renderPart(template.replace(STANDALONE_TAG, "$1"), [view], escape);
}
