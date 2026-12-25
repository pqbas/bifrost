import { CODE_DIR, STEP_FUNCTIONS_DEFINITION_FILE } from "@bifrost/shared";
import { codeFolder, codePathValue, missingFile, sfnTemplateVariable } from "../../../features/terraform/domain/code.js";
import { attr, call, comment, obj, str, type Item, type Value } from "../../../features/terraform/domain/hcl.js";
import { roleResources, statement } from "../../../features/terraform/domain/iam.js";
import type { NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import { interp, outgoing, ref, resource, settings } from "../../../features/terraform/domain/topology.js";
import type { ConnectionTerraform, TerraformBehavior } from "../../model.js";
import { title } from "../../../features/terraform/domain/topology.js";

function definition(t: Topology, sm: NamedNode): Value {
  const variables = outgoing(t, sm, "sfnInvoke").map((c): [string, Value] => [sfnTemplateVariable(c.to), ref("aws_lambda_function", c.to, "arn")]);
  return call("templatefile", codePathValue(t, sm, STEP_FUNCTIONS_DEFINITION_FILE), obj(variables));
}

function resources(t: Topology, sm: NamedNode): Item[] {
  const steps = outgoing(t, sm, "sfnInvoke");
  const statements = steps.map((c) =>
    statement(`Invoke${c.to.statementId}`, ["lambda:InvokeFunction"], [ref("aws_lambda_function", c.to, "arn"), str(`${interp("aws_lambda_function", c.to, "arn")}:*`)]),
  );
  return [
    ...roleResources(sm, sm.awsName, "states.amazonaws.com", statements),
    comment(`Definition from ${CODE_DIR}/${codeFolder(t, sm).slug}/${STEP_FUNCTIONS_DEFINITION_FILE}, with the ARN of each connected Lambda as a template variable.`),
    resource("aws_sfn_state_machine", sm, [
      attr("name", str(sm.awsName)),
      attr("role_arn", ref("aws_iam_role", sm, "arn")),
      attr("type", str(settings.stepFunctions(sm).workflowType)),
      attr("definition", definition(t, sm)),
    ]),
  ];
}

function warnings(t: Topology, sm: NamedNode): string[] {
  if (!missingFile(t, sm, [STEP_FUNCTIONS_DEFINITION_FILE])) return [];
  return [`${title(sm)}: ${CODE_DIR}/${codeFolder(t, sm).slug}/${STEP_FUNCTIONS_DEFINITION_FILE} is missing, so the plan fails.`];
}

const invoke: ConnectionTerraform = {
  resources: () => [],
  summary: () => "Lambda task in the state machine + lambda:InvokeFunction in its role",
  shapes: (c) => [c.from],
};

export const stepFunctionsTerraform: TerraformBehavior = {
  needs: ["codeDir"],
  connections: { sfnInvoke: invoke },
  grant: (to) => ({
    statements: [statement(`Start${to.statementId}`, ["states:StartExecution"], [ref("aws_sfn_state_machine", to, "arn")])],
    env: [[`${to.envPrefix}_STATE_MACHINE_ARN`, ref("aws_sfn_state_machine", to, "arn")]],
    summary: "states:StartExecution + state machine ARN env var",
  }),
  resources,
  warnings,
  outputs: (n) => [{ suffix: "state_machine_arn", value: ref("aws_sfn_state_machine", n, "arn"), description: `State machine ARN of ${n.label}` }],
};
