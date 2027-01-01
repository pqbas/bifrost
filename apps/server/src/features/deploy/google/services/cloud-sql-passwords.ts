import type { DeployedOutput, GcpTarget, LogLevel } from "@bifrost/shared";
import { cloudSqlErrors, lastPart, newPassword } from "../domain/cloud-sql-password.js";
import type { CloudSqlPasswords, SqlPasswordPlace, SqlPasswordTarget } from "../domain/ports.js";

export interface SqlPasswordWork {
  targets: readonly SqlPasswordTarget[];
  outputs: readonly DeployedOutput[];
  passwords: CloudSqlPasswords;
  target: GcpTarget;
  projectId: string;
  signal: AbortSignal;
  say: (level: LogLevel, text: string) => void;
}

export async function setCloudSqlPasswords({ targets, outputs, passwords, target, projectId, signal, say }: SqlPasswordWork): Promise<void> {
  const outputOf = (name: string): string | undefined => outputs.find((o) => o.name === name)?.value;
  for (const { label, userName, secretOutput, instanceOutput } of targets) {
    const secretName = outputOf(secretOutput);
    const connectionName = outputOf(instanceOutput);
    if (!secretName || !connectionName) throw cloudSqlErrors.missingOutput(label);
    const secret = lastPart(secretName, "/");
    const instance = lastPart(connectionName, ":");
    const place: SqlPasswordPlace = { target, projectId, label, signal };

    signal.throwIfAborted();
    const kept = await passwords.read(place, secret);
    const password = kept ?? newPassword();
    if (kept === null) {
      signal.throwIfAborted();
      await passwords.store(place, secret, password);
    }
    say("ok", `${label} ${kept === null ? "stored in" : "kept from"} ${secret} (Google Secret Manager).`);

    signal.throwIfAborted();
    await passwords.setUser(place, instance, userName, password);
    say("ok", `${label} set for user ${userName} in ${instance}.`);
  }
}
