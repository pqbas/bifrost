import { checkName, choice, compact, derivedName, overridesOf, pattern, text } from "../fields.js";
import { defineBlock, type Settings } from "../kind.js";

export const STEP_FUNCTIONS_TYPES = ["STANDARD", "EXPRESS"] as const;
export type StepFunctionsType = (typeof STEP_FUNCTIONS_TYPES)[number];

export interface StepFunctionsProperties {
  kind: "stepFunctions";
  stateMachineName?: string;
  workflowType?: StepFunctionsType;
}

export type StepFunctionsSettings = Settings<StepFunctionsProperties, "stateMachineName">;

const defaults = { workflowType: "STANDARD" } as const satisfies Omit<StepFunctionsSettings, "stateMachineName">;

export const stepFunctionsSettings = (p?: StepFunctionsProperties): StepFunctionsSettings => ({ ...defaults, ...overridesOf(p) });

export const STEP_FUNCTIONS_DEFINITION_FILE = "definition.asl.json";

export const stepFunctionsBlock = defineBlock<StepFunctionsProperties, StepFunctionsSettings>()({
  kind: "stepFunctions",
  provider: "aws",
  spec: {
    label: "Step Functions",
    tech: "state machine",
    terraformType: "aws_sfn_state_machine",
    description: "Workflow that calls the connected Lambdas in order.",
    category: "messaging",
  },
  defaults,
  settings: stepFunctionsSettings,
  nameField: "stateMachineName",
  fields: {
    stateMachineName: derivedName("la máquina de estados"),
    workflowType: { type: "enum", hint: "Tipo de flujo.", values: STEP_FUNCTIONS_TYPES, default: defaults.workflowType },
  },
  parse: (i) =>
    compact<StepFunctionsProperties>({
      kind: "stepFunctions",
      stateMachineName: text(i, "stateMachineName"),
      workflowType: choice(i, "workflowType", STEP_FUNCTIONS_TYPES),
    }),
  validate: (p, errors) => {
    checkName(errors, "stateMachineName", p.stateMachineName, pattern(/^[A-Za-z0-9_-]{1,80}$/, "Hasta 80 caracteres, letras, números, guiones y guiones bajos."));
    if (p.workflowType !== undefined && !STEP_FUNCTIONS_TYPES.includes(p.workflowType)) errors.workflowType = "Tipo no soportado.";
  },
  handoff: "code",
  wiring: { targets: { lambda: "sfnInvoke" }, accessTarget: true, sendReason: "Step Functions solo invoca Lambdas." },
});
