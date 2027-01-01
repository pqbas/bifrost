import { parseDiagram, type Diagram } from "@bifrost/shared";

export interface KeptChange {
  id: string;
  base: Diagram;
  local: Diagram;
}

export interface KeptChanges {
  read(): KeptChange | null;
  write(base: Diagram, local: Diagram): string | null;
  remove(id?: string): void;
}

const keyOf = (projectId: string): string => `bifrost.keptChange:${projectId}`;

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function parseKept(raw: string): KeptChange | null {
  const value = parseJson(raw) as Partial<Record<keyof KeptChange, unknown>> | null;
  if (typeof value?.id !== "string") return null;
  const base = parseDiagram(value.base);
  const local = parseDiagram(value.local);
  return base.ok && local.ok ? { id: value.id, base: base.diagram, local: local.diagram } : null;
}

export function keptChangesOf(projectId: string): KeptChanges {
  const key = keyOf(projectId);

  const stored = (): string | null => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  };

  const read = (): KeptChange | null => {
    const raw = stored();
    if (raw === null) return null;
    const kept = parseKept(raw);
    if (!kept) remove();
    return kept;
  };

  function remove(id?: string): void {
    if (id !== undefined && read()?.id !== id) return;
    try {
      localStorage.removeItem(key);
    } catch {
      return;
    }
  }

  return {
    read,
    remove,
    write(base, local) {
      const id = crypto.randomUUID();
      try {
        localStorage.setItem(key, JSON.stringify({ id, base, local } satisfies KeptChange));
        return id;
      } catch {
        return null;
      }
    },
  };
}
