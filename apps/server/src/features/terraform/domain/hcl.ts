export type Value =
  | { k: "raw"; v: string }
  | { k: "str"; v: string }
  | { k: "list"; items: Value[] }
  | { k: "obj"; entries: Array<[string, Value]> }
  | { k: "call"; fn: string; args: Value[] };

export type Item =
  | { t: "attr"; key: string; value: Value }
  | { t: "block"; type: string; labels: string[]; body: Item[] }
  | { t: "comment"; text: string }
  | { t: "blank" };

export const raw = (v: string): Value => ({ k: "raw", v });
export const str = (v: string): Value => ({ k: "str", v });
export const lit = (v: string): Value => str(v.replace(/\$\{/g, () => "$${").replace(/%\{/g, () => "%%{"));
export const num = (n: number): Value => raw(String(n));
export const bool = (b: boolean): Value => raw(String(b));
export const list = (items: Value[]): Value => ({ k: "list", items });
export const strList = (items: string[]): Value => list(items.map(str));
export const obj = (entries: Array<[string, Value]>): Value => ({ k: "obj", entries });
export const call = (fn: string, ...args: Value[]): Value => ({ k: "call", fn, args });

export const attr = (key: string, value: Value): Item => ({ t: "attr", key, value });
export const block = (type: string, labels: string[], body: Item[]): Item => ({ t: "block", type, labels, body });
export const comment = (text: string): Item => ({ t: "comment", text });
export const blank: Item = { t: "blank" };

export const variable = (name: string, type: string, description: string, def: Item, extra: Item[] = []): Item =>
  block("variable", [name], [attr("description", str(description)), attr("type", raw(type)), def, ...extra]);

export const hashicorpProvider = (name: string, version: string): [string, Value] => [name, obj([["source", str(`hashicorp/${name}`)], ["version", str(version)]])];

const INDENT = "  ";

function quote(s: string): string {
  return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t")}"`;
}

function objectKey(k: string): string {
  return /^[A-Za-z_][A-Za-z0-9_-]*$/.test(k) ? k : quote(k);
}

function fitsOnOneLine(v: Value): boolean {
  switch (v.k) {
    case "raw":
    case "str":
      return true;
    case "list":
      return v.items.every((i) => i.k === "raw" || i.k === "str");
    case "obj":
      return v.entries.length === 0;
    case "call":
      return v.args.every(fitsOnOneLine);
  }
}

function renderValue(v: Value, depth: number): string {
  const pad = INDENT.repeat(depth);
  switch (v.k) {
    case "raw":
      return v.v;
    case "str":
      return quote(v.v);
    case "call":
      return `${v.fn}(${v.args.map((a) => renderValue(a, depth)).join(", ")})`;
    case "list": {
      if (fitsOnOneLine(v)) return `[${v.items.map((i) => renderValue(i, depth)).join(", ")}]`;
      const inner = v.items.map((i) => `${pad}${INDENT}${renderValue(i, depth + 1)},`).join("\n");
      return `[\n${inner}\n${pad}]`;
    }
    case "obj": {
      if (v.entries.length === 0) return "{}";
      const lines = renderAlignedLikeTerraformFmt(
        v.entries.map(([key, value]) => ({ key: objectKey(key), value })),
        depth + 1,
      );
      return `{\n${lines.join("\n")}\n${pad}}`;
    }
  }
}

function renderAlignedLikeTerraformFmt(attrs: Array<{ key: string; value: Value }>, depth: number): string[] {
  const pad = INDENT.repeat(depth);
  const out: string[] = [];
  let singleLineRun: Array<{ key: string; text: string }> = [];
  const flushRun = (): void => {
    const width = Math.max(0, ...singleLineRun.map((r) => r.key.length));
    for (const r of singleLineRun) out.push(`${pad}${r.key.padEnd(width)} = ${r.text}`);
    singleLineRun = [];
  };
  for (const a of attrs) {
    const text = renderValue(a.value, depth);
    if (text.includes("\n")) {
      flushRun();
      out.push(`${pad}${a.key} = ${text}`);
    } else {
      singleLineRun.push({ key: a.key, text });
    }
  }
  flushRun();
  return out;
}

function renderItems(items: Item[], depth: number): string[] {
  const pad = INDENT.repeat(depth);
  const out: string[] = [];
  let pending: Array<{ key: string; value: Value }> = [];
  const flushAttrs = (): void => {
    out.push(...renderAlignedLikeTerraformFmt(pending, depth));
    pending = [];
  };
  for (const it of items) {
    if (it.t === "attr") {
      pending.push({ key: it.key, value: it.value });
      continue;
    }
    flushAttrs();
    if (it.t === "blank") out.push("");
    else if (it.t === "comment") out.push(...it.text.split(/\r\n|[\n\r\u2028\u2029]/).map((l) => (l ? `${pad}# ${l}` : `${pad}#`)));
    else {
      const head = [it.type, ...it.labels.map(quote)].join(" ");
      if (it.body.length === 0) out.push(`${pad}${head} {}`);
      else out.push(`${pad}${head} {`, ...renderItems(it.body, depth + 1), `${pad}}`);
    }
  }
  flushAttrs();
  return out;
}

function separateTopLevelBlocks(items: Item[]): Item[] {
  return items.flatMap((it, i) => {
    const previous = items[i - 1];
    return previous?.t === "block" && it.t !== "blank" ? [blank, it] : [it];
  });
}

export function renderLines(items: Item[]): string[] {
  return renderItems(separateTopLevelBlocks(items), 0).flatMap((line) => line.split("\n"));
}
