import { EXTERNAL_SERVICES, type ExternalServiceId } from "@bifrost/shared";
import { InvalidState } from "../../../shared/errors.js";

export interface SavedKey {
  nodeId: string;
  service: ExternalServiceId;
  value: string;
}

const VARIABLES: Readonly<Record<ExternalServiceId, string>> = {
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  stripe: "STRIPE_SECRET_KEY",
  neon: "NEON_CONNECTION_STRING",
  supabase: "SUPABASE_SERVICE_ROLE_KEY",
  custom: "CUSTOM_API_KEY",
};

const HEADER = "# API keys saved by Bifrost, which rewrites this file. Keep it private.";
const PLAIN = /^[A-Za-z0-9_\-.:/@%+=,]+$/;
const QUOTED = /^"((?:[^"\\]|\\.)*)"$/;
const OWNER = /^# block=([A-Za-z0-9_-]+) service=([a-z]+)$/;
const ASSIGNMENT = /^[A-Z_][A-Z0-9_]*=(.*)$/;

const quote = (value: string): string => (PLAIN.test(value) ? value : `"${value.replace(/["\\$`]/g, "\\$&")}"`);

function unquote(text: string): string {
  if (PLAIN.test(text)) return text;
  const quoted = QUOTED.exec(text)?.[1];
  if (!quoted) throw new InvalidState("a value is not quoted correctly");
  return quoted.replace(/\\(.)/g, "$1");
}

const serviceOf = (text: string | undefined): ExternalServiceId | undefined => EXTERNAL_SERVICES.find((s) => s === text);

export function formatEnvFile(keys: readonly SavedKey[]): string {
  const used = new Map<string, number>();
  const entries = keys.map(({ nodeId, service, value }) => {
    const variable = VARIABLES[service];
    const count = (used.get(variable) ?? 0) + 1;
    used.set(variable, count);
    return `# block=${nodeId} service=${service}\n${count === 1 ? variable : `${variable}_${count}`}=${quote(value)}\n`;
  });
  return [`${HEADER}\n`, ...entries].join("\n");
}

export function parseEnvFile(text: string): SavedKey[] {
  const keys: SavedKey[] = [];
  let owner: Omit<SavedKey, "value"> | null = null;
  for (const line of text.split(/\r?\n/)) {
    const marker = OWNER.exec(line);
    if (marker) {
      const service = serviceOf(marker[2]);
      owner = marker[1] && service ? { nodeId: marker[1], service } : null;
      continue;
    }
    const assigned = ASSIGNMENT.exec(line)?.[1];
    if (assigned === undefined || !owner) continue;
    keys.push({ ...owner, value: unquote(assigned.trim()) });
    owner = null;
  }
  return keys;
}
