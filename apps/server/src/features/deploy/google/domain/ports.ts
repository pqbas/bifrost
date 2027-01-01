import type { GcpBilling, GcpIdentity, GcpProjectsResponse, GcpTarget } from "@bifrost/shared";

export interface GoogleAccounts {
  /** Active projects that the signed-in account can see, sorted by id. */
  projects(): Promise<GcpProjectsResponse>;
  /** Checks the login first and then the target, so a missing target is only reported to someone signed in. */
  identity(target: GcpTarget | null): Promise<GcpIdentity>;
  billing?(project: string, signal: AbortSignal): Promise<GcpBilling>;
}

export interface GoogleSecretValues {
  put(target: GcpTarget, secretName: string, value: string, keyLabel: string): Promise<void>;
}

export interface SqlPasswordTarget {
  nodeId: string;
  tfName: string;
  block: string;
  label: string;
  userName: string;
  secretOutput: string;
  instanceOutput: string;
}

export interface SqlPasswordPlace {
  target: GcpTarget;
  projectId: string;
  label: string;
  signal: AbortSignal;
}

export interface CloudSqlPasswords {
  read(place: SqlPasswordPlace, secret: string): Promise<string | null>;
  store(place: SqlPasswordPlace, secret: string, value: string): Promise<void>;
  setUser(place: SqlPasswordPlace, instance: string, userName: string, value: string): Promise<void>;
}

export interface PasswordCopies {
  clean(folder: string): Promise<string[]>;
}
