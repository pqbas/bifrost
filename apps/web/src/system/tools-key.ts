/**
 * Key of `ToolsCheck`, one per project so closing it in one project doesn't hide what another one needs.
 * It lives in its own key space: `ProjectPage` is its sibling keyed by the project id, and two siblings
 * with the same key made React keep the old project on screen, on top of the next page.
 */
export const toolsCheckKey = (projectId: string | null): string => `tools:${projectId ?? "home"}`;
