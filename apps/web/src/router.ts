import { useEffect, useState, type MouseEvent } from "react";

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

const listeners = new Set<() => void>();

export function navigate(path: string): void {
  if (path === window.location.pathname) return;
  window.history.pushState(null, "", path);
  for (const l of listeners) l();
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parse(window.location.pathname));
  useEffect(() => {
    const update = (): void => setRoute(parse(window.location.pathname));
    listeners.add(update);
    window.addEventListener("popstate", update);
    return () => {
      listeners.delete(update);
      window.removeEventListener("popstate", update);
    };
  }, []);
  return route;
}

export function followLink(path: string) {
  return (e: MouseEvent<HTMLAnchorElement>): void => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(path);
  };
}
