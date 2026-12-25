import type { CollaboratorPermission, RepoVisibility } from "@bifrost/shared";

export const DEFAULT_BRANCH = "main";

export interface RepoLink {
  owner: string;
  name: string;
  url: string;
  visibility: RepoVisibility;
  branch: string;
  lastPull: string | null;
  lastPush: string | null;
  fetchedAt: string | null;
}

export interface NewRepo {
  owner: string;
  name: string;
  visibility: RepoVisibility;
  description: string;
}

export interface CreatedRepo {
  owner: string;
  name: string;
  url: string;
  cloneUrl: string;
  visibility: RepoVisibility;
}

export interface ChangedPath {
  path: string;
  deleted: boolean;
}

export interface Divergence {
  ahead: number;
  behind: number;
}

export type MergeOutcome =
  | { kind: "up-to-date" }
  | { kind: "merged" }
  | { kind: "conflict"; files: string[] }
  | { kind: "blocked"; message: string }
  | { kind: "links"; files: string[] };

export type InviteOutcome = "invited" | "updated";

export const PERMISSION_LABELS: Record<CollaboratorPermission, string> = {
  pull: "lectura",
  triage: "triage",
  push: "escritura",
  maintain: "mantenimiento",
  admin: "administración",
};
