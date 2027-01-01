import { checkName, compact, overridesOf, pattern, text } from "../fields.js";
import { defineGoogleBlock } from "./contract.js";
import type { Settings } from "../kind.js";
import { GCP_REGION_PATTERN } from "./names.js";

export interface VertexAiProperties {
  kind: "vertexAi";
  model?: string;
  location?: string;
}

export type VertexAiSettings = Settings<VertexAiProperties, never>;

const defaults = { model: "gemini-3.8-flash", location: "global" } as const satisfies VertexAiSettings;

export const vertexAiSettings = (p?: VertexAiProperties): VertexAiSettings => ({ ...defaults, ...overridesOf(p) });

export const vertexAiBlock = defineGoogleBlock<VertexAiProperties, VertexAiSettings>()({
  kind: "vertexAi",
  provider: "gcp",
  spec: {
    label: "Vertex AI",
    tech: "AI models",
    terraformType: "google_project_service",
    description: "Generative AI models that your code calls, such as Gemini.",
    category: "ai",
  },
  defaults,
  settings: vertexAiSettings,
  fields: {
    model: { type: "string", hint: "Model id the code calls.", default: defaults.model },
    location: { type: "string", hint: "global, or a Google Cloud region like us-central1.", default: defaults.location },
  },
  parse: (i) => compact<VertexAiProperties>({ kind: "vertexAi", model: text(i, "model"), location: text(i, "location") }),
  validate: (p, errors) => {
    checkName(errors, "model", p.model, pattern(/^[a-z0-9][a-z0-9.@-]{0,127}$/, "Up to 128 lowercase letters, numbers, dots, @ or hyphens."));
    checkName(errors, "location", p.location, (v) => (v === "global" || GCP_REGION_PATTERN.test(v) ? null : "Use global or a region like us-central1."));
  },
  handoff: "config",
  wiring: { targets: {} },
});
