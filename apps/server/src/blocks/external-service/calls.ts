import type { ExternalServiceId, RuntimeFamily } from "@bifrost/shared";
import type { NamedNode } from "#server/features/terraform/domain/model.js";
import { settings } from "#server/features/terraform/domain/topology.js";

export const serviceOf = (n: NamedNode): ExternalServiceId => settings.externalService(n).service;

export const NODE_CALL: Record<ExternalServiceId, (url: string, key: string) => string[]> = {
  openai: (url, key) => [`await fetch(\`\${${url}}/models\`, { headers: { authorization: \`Bearer \${${key}}\` } });`],
  anthropic: (url, key) => [`await fetch(\`\${${url}}/v1/models\`, { headers: { "x-api-key": ${key}, "anthropic-version": "2023-06-01" } });`],
  stripe: (url, key) => [`await fetch(\`\${${url}}/v1/balance\`, { headers: { authorization: \`Bearer \${${key}}\` } });`],
  neon: (_url, key) => [`Connect with a PostgreSQL client (for example "pg") using ${key} as the connection string, over TLS.`],
  supabase: (url, key) => [`await fetch(\`\${${url}}/rest/v1/your_table?select=*\`, { headers: { apikey: ${key}, authorization: \`Bearer \${${key}}\` } });`],
  custom: (url, key) => [`await fetch(\`\${${url}}/your/path\`, { headers: { authorization: \`Bearer \${${key}}\` } });`, "Use the auth header the API documents."],
};

export const PYTHON_CALL: Record<ExternalServiceId, (url: string, key: string) => string[]> = {
  openai: (url, key) => ["import urllib.request", `urllib.request.urlopen(urllib.request.Request(f"{${url}}/models", headers={"Authorization": f"Bearer {${key}}"}))`],
  anthropic: (url, key) => [
    "import urllib.request",
    `urllib.request.urlopen(urllib.request.Request(f"{${url}}/v1/models", headers={"x-api-key": ${key}, "anthropic-version": "2023-06-01"}))`,
  ],
  stripe: (url, key) => ["import urllib.request", `urllib.request.urlopen(urllib.request.Request(f"{${url}}/v1/balance", headers={"Authorization": f"Bearer {${key}}"}))`],
  neon: (_url, key) => [`Connect with psycopg using ${key} as the connection string, with sslmode=require.`],
  supabase: (url, key) => [
    "import urllib.request",
    `urllib.request.urlopen(urllib.request.Request(f"{${url}}/rest/v1/your_table?select=*", headers={"apikey": ${key}, "Authorization": f"Bearer {${key}}"}))`,
  ],
  custom: (url, key) => ["import urllib.request", `urllib.request.urlopen(urllib.request.Request(f"{${url}}/your/path", headers={"Authorization": f"Bearer {${key}}"}))`, "Use the auth header the API documents."],
};

export function keyVar(to: NamedNode, family: RuntimeFamily): string {
  const noun = serviceOf(to) === "neon" ? "connection_string" : "api_key";
  const base = `${to.tfName}_${noun}`;
  return family === "python" ? base : base.replace(/_([a-z0-9])/g, (_m, c: string) => c.toUpperCase());
}
