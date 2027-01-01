import { useMemo, useSyncExternalStore, type MouseEvent } from "react";

export type Route = { page: "home" } | { page: "project"; id: string } | { page: "missing" };

export const homePath = "/";
export const projectPath = (id: string): string => `/projects/${encodeURIComponent(id)}`;
const DEPLOY_PANEL_QUERY = "panel=deploy";
export const deployPanelPath = (id: string): string => `${projectPath(id)}?${DEPLOY_PANEL_QUERY}`;
export const wantsDeployPanel = (): boolean => window.location.search.slice(1).split("&").includes(DEPLOY_PANEL_QUERY);

function parse(pathname: string): Route {
  if (pathname === "/" || pathname === "") return { page: "home" };
  const match = /^\/projects\/([^/]+)\/?$/.exec(pathname);
  if (!match?.[1]) return { page: "missing" };
  try {
    return { page: "project", id: decodeURIComponent(match[1]) };
  } catch {
    return { page: "missing" };
  }
}

export const routeKey = (route: Route): string => (route.page === "project" ? `route:project:${route.id}` : `route:${route.page}`);

const currentPath = (): string => window.location.pathname;

export const currentRoute = (): Route => parse(currentPath());

const listeners = new Set<() => void>();

function notifyAllInOneTask(): void {
  for (const listener of listeners) listener();
}

export function subscribeRoute(listener: () => void): () => void {
  if (listeners.size === 0) window.addEventListener("popstate", notifyAllInOneTask);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("popstate", notifyAllInOneTask);
  };
}

export function navigate(path: string): void {
  if (path === currentPath()) return;
  window.history.pushState(null, "", path);
  notifyAllInOneTask();
}

export function useRoute(): Route {
  const path = useSyncExternalStore(subscribeRoute, currentPath);
  return useMemo(() => parse(path), [path]);
}

export function followLink(path: string) {
  return (e: MouseEvent<HTMLAnchorElement>): void => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(path);
  };
}
