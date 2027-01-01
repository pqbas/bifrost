import { useSyncExternalStore } from "react";

export type NoticeAction = "handoff" | "deploy-status" | "aws-profiles" | "run-history" | "service-keys" | "tools" | "last-change";

export type NoticeMessage =
  | "Couldn't download the handoff."
  | "Deploy status may be out of date."
  | "Couldn't load your AWS profiles."
  | "Couldn't load the run history."
  | "Couldn't load the saved keys."
  | "Couldn't check the installed tools."
  | "Your last change wasn't saved.";

export type NoticeId = `${NoticeAction}:${string}`;

export interface Notice {
  id: NoticeId;
  projectId: string | null;
  message: NoticeMessage;
  retry: () => void;
}

export interface NoticesSnapshot {
  notices: readonly Notice[];
  shownInline: ReadonlySet<NoticeId>;
}

let state: NoticesSnapshot = { notices: [], shownInline: new Set() };
const claims = new Map<NoticeId, number>();
const listeners = new Set<() => void>();

function set(patch: Partial<NoticesSnapshot>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

export const noticeId = (action: NoticeAction, projectId: string | null): NoticeId => `${action}:${projectId ?? "home"}`;

export const noticesSnapshot = (): NoticesSnapshot => state;

export function subscribeNotices(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function showNotice(notice: Notice): void {
  const known = state.notices.some((n) => n.id === notice.id);
  set({ notices: known ? state.notices.map((n) => (n.id === notice.id ? notice : n)) : [...state.notices, notice] });
}

function keepOnly(keep: (notice: Notice) => boolean): void {
  const notices = state.notices.filter(keep);
  if (notices.length !== state.notices.length) set({ notices });
}

export const clearNotice = (id: NoticeId): void => keepOnly((n) => n.id !== id);

export const clearProjectNotices = (projectId: string): void => keepOnly((n) => n.projectId !== projectId);

export function claimNotice(id: NoticeId): () => void {
  const count = (by: 1 | -1): void => {
    const next = (claims.get(id) ?? 0) + by;
    if (next > 0) claims.set(id, next);
    else claims.delete(id);
    if (claims.has(id) !== state.shownInline.has(id)) set({ shownInline: new Set(claims.keys()) });
  };
  count(1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    count(-1);
  };
}

export const toasterNotices = ({ notices, shownInline }: NoticesSnapshot, projectId: string | null): Notice[] =>
  notices.filter((n) => n.projectId === projectId && !shownInline.has(n.id));

export const useNotices = (): NoticesSnapshot => useSyncExternalStore(subscribeNotices, noticesSnapshot);
