import { checkName, compact, lowerHyphenName, overridesOf, text } from "../fields.js";
import { derivedGoogleName } from "./names.js";
import { defineGoogleBlock } from "./contract.js";
import type { Settings } from "../kind.js";

export interface WorkflowsProperties {
  kind: "workflows";
  workflowName?: string;
}

export type WorkflowsSettings = Settings<WorkflowsProperties, "workflowName">;

const NAME_MAX = 63;

export const workflowsSettings = (p?: WorkflowsProperties): WorkflowsSettings => ({ ...overridesOf(p) });

export const workflowsBlock = defineGoogleBlock<WorkflowsProperties, WorkflowsSettings>()({
  kind: "workflows",
  provider: "gcp",
  spec: {
    label: "Workflows",
    tech: "orchestration",
    terraformType: "google_workflows_workflow",
    description: "Workflow that calls the connected services in order.",
    category: "messaging",
  },
  settings: workflowsSettings,
  nameField: "workflowName",
  derivedName: { max: NAME_MAX },
  fields: { workflowName: derivedGoogleName("the workflow") },
  parse: (i) => compact<WorkflowsProperties>({ kind: "workflows", workflowName: text(i, "workflowName") }),
  validate: (p, errors) => checkName(errors, "workflowName", p.workflowName, lowerHyphenName(NAME_MAX)),
  handoff: "config",
  wiring: { targets: { cloudRun: "access", cloudFunctions: "access", pubsub: "access", firestore: "access", vertexAi: "access" } },
});
