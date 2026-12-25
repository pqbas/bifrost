export const API_TOKEN_HEADER = "x-bifrost-token";
export const API_TICKET_PARAM = "ticket";
export const API_TOKEN_META = "bifrost-api-token";
export const API_TOKEN_ERROR = "token";
export const ACCESS_API = { ticket: "/api/access/ticket" } as const;

export interface AccessTicketResponse {
  ticket: string;
}

export interface SupportDirInput {
  env: Record<string, string | undefined>;
  platform: string;
  home: string;
}

export function bifrostSupportDir({ env, platform, home }: SupportDirInput): string {
  const explicit = env.BIFROST_APP_SUPPORT_DIR?.trim();
  if (explicit) return explicit;
  if (platform === "darwin") return `${home}/Library/Application Support/com.bifrost.desktop`;
  if (platform === "win32") return `${env.APPDATA ?? `${home}/AppData/Roaming`}/com.bifrost.desktop`;
  return `${env.XDG_STATE_HOME?.trim() || `${home}/.local/state`}/bifrost`;
}

export const apiTokenFile = (supportDir: string, port: number | string): string => `${supportDir}/tokens/api-${port}.token`;

export const resolveApiTokenFile = (input: SupportDirInput, port: number | string): string =>
  input.env.BIFROST_TOKEN_FILE?.trim() || apiTokenFile(bifrostSupportDir(input), port);
