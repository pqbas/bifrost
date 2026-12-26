import type { CollaboratorPermission } from "@bifrost/shared";

export const PERMISSION_LABEL: Record<CollaboratorPermission, string> = {
  pull: "Read",
  triage: "Triage",
  push: "Write",
  maintain: "Maintain",
  admin: "Admin",
};

export function ago(iso: string | null, now = Date.now()): string {
  if (!iso) return "never";
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}

export const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
