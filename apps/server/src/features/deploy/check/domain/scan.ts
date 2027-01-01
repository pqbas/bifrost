import type { TerraformFile } from "@bifrost/shared";

export interface ScannedResource {
  address: string;
  type: string;
  expressions: ReadonlyMap<string, string>;
  sets: string[];
}

const RESOURCE = /^resource "([^"]+)" "([^"]+)" \{(\})?$/;
const ATTRIBUTE = /^("[^"]+"|[\w-]+)\s*=\s*(.*)$/;
const BLOCK = /^([\w-]+)(?: "[^"]*")* \{$/;
const META = new Set(["depends_on", "provider", "lifecycle", "count", "for_each", "provisioner", "connection"]);
const OPENING = "([{";
const CLOSING = ")]}";

function openBrackets(line: string): number {
  let open = 0;
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line.charAt(i);
    if (quoted && c === "\\") i++;
    else if (c === '"') quoted = !quoted;
    else if (!quoted && OPENING.includes(c)) open++;
    else if (!quoted && CLOSING.includes(c)) open--;
  }
  return open;
}

const namesIn = (list: string): string[] => list.replace(/[[\]\s"]/g, "").split(",").filter(Boolean);

function scanBody(lines: readonly string[]): Pick<ScannedResource, "expressions" | "sets"> {
  const expressions = new Map<string, string>();
  const sets = new Set<string>();
  const ignored: string[] = [];
  const path: string[] = [];
  let inValue = 0;
  for (const raw of lines) {
    const line = raw.trim();
    if (inValue > 0) {
      inValue += openBrackets(line);
      continue;
    }
    if (!line || line.startsWith("#")) continue;
    if (line === "}") {
      path.pop();
      continue;
    }
    const opened = BLOCK.exec(line);
    if (opened) {
      path.push(opened[1] ?? "");
      continue;
    }
    const found = ATTRIBUTE.exec(line);
    if (!found) continue;
    const [, key = "", value = ""] = found;
    inValue = openBrackets(value);
    if (path[0] === "lifecycle" && key === "ignore_changes") ignored.push(...namesIn(value));
    if (META.has(path[0] ?? key)) continue;
    sets.add([...path, key].join("."));
    if (!path.length && inValue === 0) expressions.set(key, value);
  }
  const isIgnored = (name: string): boolean => ignored.some((i) => i === "all" || name === i || name.startsWith(`${i}.`));
  return { expressions, sets: [...sets].filter((name) => !isIgnored(name)) };
}

export function scanResources(files: readonly Pick<TerraformFile, "content">[]): ScannedResource[] {
  return files.flatMap(({ content }) => {
    const lines = content.split("\n");
    return lines.flatMap((line, start) => {
      const found = RESOURCE.exec(line);
      if (!found) return [];
      const [, type = "", name = "", empty] = found;
      const end = empty ? start : lines.indexOf("}", start);
      return [{ address: `${type}.${name}`, type, ...scanBody(lines.slice(start + 1, Math.max(start + 1, end))) }];
    });
  });
}
