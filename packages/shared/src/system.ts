import type { CloudProvider } from "./providers.js";

export const SYSTEM_API = {
  info: "/api/system",
  tools: "/api/system/tools",
  projectTools: (projectId: string) => `/api/system/tools?project=${encodeURIComponent(projectId)}`,
  cloudTools: (clouds: readonly CloudProvider[]) => `/api/system/tools?clouds=${clouds.join(",")}`,
  drain: "/api/system/drain",
} as const;

/** Required on control requests. A custom header forces a CORS preflight, so a web page can't drain the server. */
export const SYSTEM_CONTROL_HEADER = "x-bifrost-control";

export interface SystemInfoResponse {
  version: string;
  build: string;
  versionId: string;
  pid: number;
  packaged: boolean;
  /** A Terraform operation is running in some project, so the server must not be replaced now. */
  busy: boolean;
  /** The server stops (and hands off to the installed version) as soon as it's idle. */
  draining: boolean;
}

export type ToolId = "terraform" | "aws" | "gcloud" | "gh";

export interface InstallStep {
  kind: "install" | "sign-in";
  note: string | null;
  command: string;
}

export interface ToolStatusResponse {
  id: ToolId;
  label: string;
  found: boolean;
  path: string | null;
  version: string | null;
  required: boolean;
  purpose: string;
  install: InstallStep[];
  installUrl: string;
}

export interface ToolsResponse {
  tools: ToolStatusResponse[];
  /** Every required tool was found. */
  ready: boolean;
}

export const installStepText = ({ note, command }: InstallStep): string => (note === null ? command : `${note}: ${command}`);

export interface DrainRequest {
  /** Start the installed version once this one stops (an update). False only stops it. */
  restart: boolean;
}
