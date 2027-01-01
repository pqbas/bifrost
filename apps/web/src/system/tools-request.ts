import type { InstallStep, ToolId, ToolStatusResponse, ToolsResponse } from "@bifrost/shared";
import { apiFetch } from "../http";

type Fields<T> = Partial<Record<keyof T, unknown>>;

const TOOL_IDS: readonly unknown[] = ["terraform", "aws", "gcloud", "gh"] satisfies ToolId[];

const isText = (value: unknown): value is string => typeof value === "string";
const isTextOrNull = (value: unknown): value is string | null => value === null || isText(value);
const isListOf = <T>(value: unknown, isItem: (item: Fields<T>) => boolean): boolean =>
  Array.isArray(value) && value.every((item) => typeof item === "object" && item !== null && isItem(item));

const isInstallStep = ({ kind, note, command }: Fields<InstallStep>): boolean =>
  (kind === "install" || kind === "sign-in") && isTextOrNull(note) && isText(command);

const isToolStatus = (tool: Fields<ToolStatusResponse>): boolean =>
  TOOL_IDS.includes(tool.id) &&
  [tool.label, tool.purpose, tool.installUrl].every(isText) &&
  [tool.path, tool.version].every(isTextOrNull) &&
  typeof tool.found === "boolean" &&
  typeof tool.required === "boolean" &&
  isListOf(tool.install, isInstallStep);

export function parseToolsResponse(value: unknown): ToolsResponse | null {
  const { tools, ready }: Fields<ToolsResponse> = Object(value);
  return typeof ready === "boolean" && isListOf(tools, isToolStatus) ? (value as ToolsResponse) : null;
}

export async function requestTools(path: string, init?: RequestInit): Promise<ToolsResponse | null> {
  try {
    const res = await apiFetch(path, init);
    return res.ok ? parseToolsResponse(await res.json()) : null;
  } catch {
    return null;
  }
}
