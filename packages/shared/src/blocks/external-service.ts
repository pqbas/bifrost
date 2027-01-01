import { checkName, choice, compact, overridesOf, text } from "./fields.js";
import { defineBlock, type Settings } from "./kind.js";

export const EXTERNAL_SERVICES = ["openai", "anthropic", "stripe", "neon", "supabase", "custom"] as const;
export type ExternalServiceId = (typeof EXTERNAL_SERVICES)[number];

export interface ExternalServicePreset {
  label: string;
  keyLabel: string;
  baseUrl: string | null;
  urlRequired: boolean;
  urlLabel: string;
}

export const EXTERNAL_SERVICE_PRESETS: Readonly<Record<ExternalServiceId, ExternalServicePreset>> = {
  openai: { label: "OpenAI", keyLabel: "API key", baseUrl: "https://api.openai.com/v1", urlRequired: false, urlLabel: "Base URL" },
  anthropic: { label: "Anthropic", keyLabel: "API key", baseUrl: "https://api.anthropic.com", urlRequired: false, urlLabel: "Base URL" },
  stripe: { label: "Stripe", keyLabel: "secret key", baseUrl: "https://api.stripe.com", urlRequired: false, urlLabel: "Base URL" },
  neon: { label: "Neon", keyLabel: "connection string", baseUrl: null, urlRequired: false, urlLabel: "Base URL" },
  supabase: { label: "Supabase", keyLabel: "service role key", baseUrl: null, urlRequired: true, urlLabel: "Project URL" },
  custom: { label: "Custom API", keyLabel: "API key", baseUrl: null, urlRequired: true, urlLabel: "Base URL" },
};

export interface ExternalServiceProperties {
  kind: "externalService";
  service?: ExternalServiceId;
  serviceName?: string;
  baseUrl?: string;
  secretName?: string;
}

export type ExternalServiceSettings = Settings<ExternalServiceProperties, "serviceName" | "baseUrl" | "secretName">;

const defaults = { service: "openai" } as const satisfies Pick<ExternalServiceSettings, "service">;

export const externalServiceSettings = (p?: ExternalServiceProperties): ExternalServiceSettings => ({ ...defaults, ...overridesOf(p) });

export const SERVICE_NAME_MAX = 40;
export const BASE_URL_MAX = 200;

export function externalServiceLabel(s: Pick<ExternalServiceSettings, "service" | "serviceName">): string {
  return s.service === "custom" ? s.serviceName?.trim() || EXTERNAL_SERVICE_PRESETS.custom.label : EXTERNAL_SERVICE_PRESETS[s.service].label;
}

export const externalServiceKeyLabel = (s: Pick<ExternalServiceSettings, "service" | "serviceName">): string =>
  `${externalServiceLabel(s)} ${EXTERNAL_SERVICE_PRESETS[s.service].keyLabel}`;

export const externalServiceBaseUrl = (s: Pick<ExternalServiceSettings, "service" | "baseUrl">): string | null =>
  s.baseUrl ?? EXTERNAL_SERVICE_PRESETS[s.service].baseUrl;

const HTTPS_URL = /^https:\/\/([a-z0-9]([a-z0-9-]*[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:\d{1,5})?(\/[A-Za-z0-9._~%!$&'()*+,;=:@\/-]*)?$/i;

function baseUrlProblem(value: string): string | null {
  if (value.length > BASE_URL_MAX) return `Up to ${BASE_URL_MAX} characters.`;
  if (!/^https:\/\//i.test(value)) return "Use an https:// URL, for example https://api.example.com.";
  if (/^https:\/\/[^/]*@/i.test(value)) return "Don't put credentials in the URL. Save the key below instead.";
  if (/[?#]/.test(value)) return "Leave out the query and fragment.";
  return HTTPS_URL.test(value) ? null : "Use a full URL without spaces, for example https://api.example.com/v1.";
}

const SECRET_NAME = /^[A-Za-z0-9/_+=.@-]{1,256}$/;

export const externalServiceBlock = defineBlock<ExternalServiceProperties, ExternalServiceSettings>()({
  kind: "externalService",
  provider: null,
  spec: {
    label: "External service",
    tech: "external API",
    terraformType: "aws_secretsmanager_secret",
    description: "API outside your cloud, such as OpenAI, Anthropic, Stripe, Neon, Supabase or your own. A person saves its key in the Bifrost app, deploy puts it in the secret manager of each cloud that uses it, and an arrow from compute grants read access to it.",
    category: "external",
  },
  defaults,
  settings: externalServiceSettings,
  nameField: "secretName",
  displayLabel: (p) => externalServiceLabel(externalServiceSettings(p)),
  fields: {
    service: { type: "enum", hint: "Which service. custom needs serviceName and baseUrl.", values: EXTERNAL_SERVICES, default: defaults.service },
    serviceName: { type: "string", hint: "Name of a custom API, for example Resend." },
    baseUrl: { type: "string", hint: "https URL the code calls. Presets have a default. Required for custom and supabase (the project URL)." },
    secretName: { type: "string", hint: "Name of the secret that holds the key. If empty, it's derived from the project and block names." },
  },
  parse: (i) =>
    compact<ExternalServiceProperties>({
      kind: "externalService",
      service: choice(i, "service", EXTERNAL_SERVICES),
      serviceName: text(i, "serviceName"),
      baseUrl: text(i, "baseUrl"),
      secretName: text(i, "secretName"),
    }),
  validate: (p, errors) => {
    const service = p.service ?? defaults.service;
    if (!EXTERNAL_SERVICES.includes(service)) errors.service = "Unsupported service.";
    checkName(errors, "serviceName", p.serviceName, (v) => (v.trim().length > SERVICE_NAME_MAX ? `Up to ${SERVICE_NAME_MAX} characters.` : /[\x00-\x1f\x7f]/.test(v) ? "No line breaks or control characters." : null));
    checkName(errors, "baseUrl", p.baseUrl, baseUrlProblem);
    const preset = EXTERNAL_SERVICE_PRESETS[service];
    if (preset?.urlRequired && p.baseUrl === undefined) errors.baseUrl = service === "supabase" ? "Add the project URL, for example https://abcd.supabase.co." : "Add the base URL of the API.";
    checkName(errors, "secretName", p.secretName, (v) => (SECRET_NAME.test(v) ? null : "Up to 256 characters: letters, numbers and / _ + = . @ -"));
  },
  handoff: "config",
  wiring: { targets: {} },
});
