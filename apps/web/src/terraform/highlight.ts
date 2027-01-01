export type TokenKind = "comment" | "string" | "interp" | "keyword" | "block" | "key" | "number" | "literal" | "ref" | "plain";

export interface Token {
  kind: TokenKind;
  text: string;
}

const TOP_LEVEL_KEYWORDS = new Set(["resource", "data", "variable", "output", "provider", "terraform", "locals", "module"]);
const LITERALS = new Set(["true", "false", "null"]);
const IDENT = /^[A-Za-z_][A-Za-z0-9_-]*/;
const NUMBER = /^\d+(\.\d+)?/;

function readString(line: string, start: number, out: Token[]): number {
  let i = start + 1;
  let chunk = '"';
  const flush = (): void => {
    if (chunk) out.push({ kind: "string", text: chunk });
    chunk = "";
  };
  while (i < line.length) {
    const ch = line[i];
    if (ch === "\\") {
      chunk += line.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (ch === "$" && line[i + 1] === "{") {
      flush();
      let depth = 0;
      let j = i;
      for (; j < line.length; j++) {
        if (line[j] === "{") depth++;
        if (line[j] === "}" && --depth === 0) break;
      }
      out.push({ kind: "interp", text: line.slice(i, j + 1) });
      i = j + 1;
      continue;
    }
    chunk += ch;
    i++;
    if (ch === '"') break;
  }
  flush();
  return i;
}

export function tokenizeLine(line: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  const push = (kind: TokenKind, text: string): void => {
    const last = out[out.length - 1];
    if (last && last.kind === kind && kind === "plain") last.text += text;
    else out.push({ kind, text });
  };
  while (i < line.length) {
    const rest = line.slice(i);
    if (rest.startsWith("#") || rest.startsWith("//")) {
      push("comment", rest);
      break;
    }
    if (rest.startsWith('"')) {
      i = readString(line, i, out);
      continue;
    }
    const ident = IDENT.exec(rest)?.[0];
    if (ident) {
      const atLineStart = line.slice(0, i).trim() === "";
      const after = rest.slice(ident.length);
      const kind: TokenKind =
        atLineStart && TOP_LEVEL_KEYWORDS.has(ident) && /^\s+["{]/.test(after)
          ? "keyword"
          : atLineStart && /^\s*\{/.test(after)
            ? "block"
            : /^\s*=(?!=)/.test(after)
              ? "key"
              : LITERALS.has(ident)
                ? "literal"
                : after.startsWith(".") || line[i - 1] === "."
                  ? "ref"
                  : "plain";
      push(kind, ident);
      i += ident.length;
      continue;
    }
    const number = NUMBER.exec(rest)?.[0];
    if (number) {
      push("number", number);
      i += number.length;
      continue;
    }
    push("plain", rest.charAt(0));
    i++;
  }
  return out;
}
