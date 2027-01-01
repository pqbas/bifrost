import { CODE_DIR, STEP_FUNCTIONS_DEFINITION_FILE } from "@bifrost/shared";
import { codeFolder, codePathValue, missingFile } from "#server/features/terraform/domain/code.js";
import { sfnTemplateVariable } from "#server/features/terraform/domain/aws/step-functions.js";
import { attr, call, comment, obj, str, type Item, type Value } from "#server/features/terraform/domain/hcl.js";
import { roleResources, statement, statementIdOf } from "#server/features/terraform/domain/aws/iam.js";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { interp, outgoing, ref, resource, settings, title } from "#server/features/terraform/domain/topology.js";
import { AwsBlockTerraform, type AwsTerraformConnections, type AwsAccessGrant, type AwsNeed } from "../contract.js";
import type { Output } from "#server/blocks/contract/terraform.js";

class StepFunctionsTerraform extends AwsBlockTerraform {
  override readonly connections: AwsTerraformConnections = {
    sfnInvoke: {
      resources: () => [],
      summary: () => "Lambda task in the state machine + lambda:InvokeFunction in its role",
      shapes: (c) => [c.from],
    },
  };

  resources(t: Topology, sm: NamedNode): Item[] {
    const steps = outgoing(t, sm, "sfnInvoke");
    const statements = steps.map((c) =>
      statement(`Invoke${statementIdOf(c.to)}`, ["lambda:InvokeFunction"], [ref("aws_lambda_function", c.to, "arn"), str(`${interp("aws_lambda_function", c.to, "arn")}:*`)]),
    );
    return [
      ...roleResources(sm, sm.resourceName, "states.amazonaws.com", statements),
      comment(`Definition from ${CODE_DIR}/${codeFolder(t, sm).slug}/${STEP_FUNCTIONS_DEFINITION_FILE}, with the ARN of each connected Lambda as a template variable.`),
      resource("aws_sfn_state_machine", sm, [
        attr("name", str(sm.resourceName)),
        attr("role_arn", ref("aws_iam_role", sm, "arn")),
        attr("type", str(settings.stepFunctions(sm).workflowType)),
        attr("definition", this.definition(t, sm)),
      ]),
    ];
  }

  outputs(n: NamedNode): Output[] {
    return [{ suffix: "state_machine_arn", value: ref("aws_sfn_state_machine", n, "arn"), description: `State machine ARN of ${n.label}` }];
  }

  override warnings(t: Topology, sm: NamedNode): string[] {
    if (!missingFile(t, sm, [STEP_FUNCTIONS_DEFINITION_FILE])) return [];
    return [`${title(sm)}: ${CODE_DIR}/${codeFolder(t, sm).slug}/${STEP_FUNCTIONS_DEFINITION_FILE} is missing, so the plan fails.`];
  }

  override needs(_n: NamedNode): readonly AwsNeed[] {
    return ["codeDir"];
  }

  override grant(to: NamedNode): AwsAccessGrant {
    return {
      statements: [statement(`Start${statementIdOf(to)}`, ["states:StartExecution"], [ref("aws_sfn_state_machine", to, "arn")])],
      env: [[`${to.envPrefix}_STATE_MACHINE_ARN`, ref("aws_sfn_state_machine", to, "arn")]],
      summary: "states:StartExecution + state machine ARN env var",
    };
  }

  private definition(t: Topology, sm: NamedNode): Value {
    const variables = outgoing(t, sm, "sfnInvoke").map((c): [string, Value] => [sfnTemplateVariable(c.to), ref("aws_lambda_function", c.to, "arn")]);
    return call("templatefile", codePathValue(t, sm, STEP_FUNCTIONS_DEFINITION_FILE), obj(variables));
  }
}

export const stepFunctionsTerraform = new StepFunctionsTerraform();
