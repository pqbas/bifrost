import type { CollaboratorPermission } from "@bifrost/shared";

export const PERMISSION_LABEL: Record<CollaboratorPermission, string> = {
  pull: "Lectura",
  triage: "Triage",
  push: "Escritura",
  maintain: "Mantenimiento",
  admin: "Administración",
};

export function ago(iso: string | null, now = Date.now()): string {
  if (!iso) return "nunca";
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 45) return "hace un momento";
  const m = Math.round(s / 60);
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? "ayer" : `hace ${d} días`;
}

export const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
