import { SAMPLE_EVENT_FILE, STEP_FUNCTIONS_DEFINITION_FILE } from "@bifrost/shared";
import { sfnTemplateVariable } from "../../../features/terraform/domain/aws/step-functions.js";
import type { NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import { incoming, outgoing, settings } from "../../../features/terraform/domain/topology.js";
import { arnOf, SAMPLE_ACCOUNT } from "../../../features/handoff/domain/aws/context.js";
import { title as plainTitle, type Place, type TriggerFact } from "../../../features/handoff/domain/context.js";
import { bullet, code, connectionEffect, fence, folderOf, header, identity, permissionList, sections, statusLine, title, todo, type DocInput } from "../../../features/handoff/domain/doc-kit.js";
import { json, sampleMessage } from "../../../features/handoff/domain/events.js";
import type { Starter } from "../../../features/handoff/domain/model.js";
import { terraformTemplate } from "../../../shared/escape.js";
import { eventbridgeHandoff } from "../eventbridge/handoff.js";
import { statementIdOf } from "../../../features/terraform/domain/aws/iam.js";
import type { Value } from "../../../features/terraform/domain/hcl.js";
import { AwsBlockHandoff, type AwsHandoffConnections } from "../contract.js";
import type { EnvMeanings, SdkHints } from "../../contract/handoff.js";

const LAMBDA_RETRY = {
  ErrorEquals: ["Lambda.ServiceException", "Lambda.AWSLambdaException", "Lambda.SdkClientException", "Lambda.TooManyRequestsException"],
  IntervalSeconds: 2,
  MaxAttempts: 3,
  BackoffRate: 2,
};

class StepFunctionsHandoff extends AwsBlockHandoff {
  override readonly connections: AwsHandoffConnections = {
    sfnInvoke: { effect: (c) => `${title(c.from)} invokes ${title(c.to)} as one of its steps.`, trigger: () => "sfn" },
  };

  doc(input: DocInput): string {
    const { t, n, place } = input;
    const steps = outgoing(t, n, "sfnInvoke");
    const starters = [...incoming(t, n, "eventTarget"), ...incoming(t, n, "access")];
    const vars = steps.map((c) => `| ${code(`\${${sfnTemplateVariable(c.to)}}`)} | ARN of ${title(c.to)} | ${code(arnOf(c.to, place))} |`);
    return sections(
      header(input, "Orchestrates steps in order. Its definition lives in this folder as Amazon States Language."),
      [
        identity(input, [
          bullet("Type", code(settings.stepFunctions(n).workflowType)),
          bullet("Definition", code(`${folderOf(input.slug)}${STEP_FUNCTIONS_DEFINITION_FILE}`)),
        ]),
        statusLine(input, "code"),
      ].join("\n"),
      "## What triggers it",
      starters.length ? starters.map((c) => `- ${connectionEffect(c)}`).join("\n") : "Nothing in the diagram starts it yet. You can start it by hand with StartExecution.",
      "### Sample input",
      fence("json", json(this.stateInput(t, n, place))),
      "## Steps",
      steps.length
        ? steps.map((c, i) => `${i + 1}. State ${code(statementIdOf(c.to))} invokes ${title(c.to)} with the state input and passes its response to the next one.`).join("\n")
        : "It has no steps yet. Draw arrows to Lambdas or add states to the definition.",
      "### Starter definition",
      fence("json", json(this.stateMachineDefinition(t, n))),
      "## Template variables",
      sections(
        `Terraform reads ${code(STEP_FUNCTIONS_DEFINITION_FILE)} with ${code("templatefile")}, so the references below are replaced with the real ARN on deploy. Any other ${code("${")} in the file must be written as ${code("$${")}.`,
        vars.length ? ["| Variable | What it is | Value |", "| --- | --- | --- |", ...vars].join("\n") : "There are no variables because no Lambdas are connected.",
      ).trimEnd(),
      "## IAM permissions",
      permissionList(steps.map((c) => ({ sid: `Invoke${statementIdOf(c.to)}`, actions: ["lambda:InvokeFunction"], on: title(c.to) }))),
      "## Output contract",
      "The execution output is the response of the last Lambda. If a step fails after its retries, the execution ends as FAILED.",
      "## Test",
      sections(
        "After deploying, start an execution with the sample input and check it in the Step Functions console.",
        fence(
          "bash",
          `aws stepfunctions start-execution --state-machine-arn ${arnOf(n, place)} --input file://${SAMPLE_EVENT_FILE} --region ${place.region}`,
        ),
      ).trimEnd(),
      "## Deploy",
      "Edit the definition, save and click **Deploy** in Bifrost. A state that invokes a new Lambda needs its arrow in the diagram, which creates the permission and the template variable.",
      "## Open decisions",
      [
        todo(`Design the real states in ${code(STEP_FUNCTIONS_DEFINITION_FILE)}`, !input.placeholder),
        todo("Add Catch for business errors and decide what happens when the workflow fails"),
        todo("Define the input and output shape of each step"),
        todo(`Confirm the type ${code(settings.stepFunctions(n).workflowType)} (EXPRESS for short, high-volume workflows)`),
      ].join("\n"),
    );
  }

  summary(t: Topology, n: NamedNode): string {
    return `Invokes ${outgoing(t, n, "sfnInvoke").length} Lambda(s) in order.`;
  }

  override starter(t: Topology, sm: NamedNode, place: Place): Starter {
    return {
      entry: STEP_FUNCTIONS_DEFINITION_FILE,
      files: [
        { path: STEP_FUNCTIONS_DEFINITION_FILE, content: json(this.stateMachineDefinition(t, sm)) },
        { path: SAMPLE_EVENT_FILE, content: json(this.stateInput(t, sm, place)) },
      ],
    };
  }

  override arn(name: string, place: Place, account: string): string {
    return `arn:aws:states:${place.region}:${account}:stateMachine:${name}`;
  }

  override env(): EnvMeanings {
    return {
      STATE_MACHINE_ARN: (to, place) => ({ meaning: `ARN of the state machine ${plainTitle(to)}, for StartExecution`, example: arnOf(to, place, SAMPLE_ACCOUNT) }),
    };
  }

  override sdk(): SdkHints {
    return {
      node: (env) => [
        'import { SFNClient, StartExecutionCommand } from "@aws-sdk/client-sfn";',
        `await new SFNClient({}).send(new StartExecutionCommand({ stateMachineArn: ${env("STATE_MACHINE_ARN")}, input: JSON.stringify({ id: "1" }) }));`,
      ],
      python: (env) => ["import boto3", `boto3.client("stepfunctions").start_execution(stateMachineArn=${env("STATE_MACHINE_ARN")}, input=json.dumps({"id": "1"}))`],
    };
  }

  override sampleEvent(t: Topology, trigger: TriggerFact, place: Place): unknown {
    return this.stateInput(t, trigger.from, place);
  }

  private stateMachineDefinition(t: Topology, sm: NamedNode): Record<string, unknown> {
    const steps = outgoing(t, sm, "sfnInvoke");
    const first = steps[0];
    if (!first)
      return {
        Comment: `Workflow "${terraformTemplate(sm.label)}". Draw arrows to Lambdas in the diagram to add steps, or edit this file.`,
        StartAt: "Start",
        States: { Start: { Type: "Pass", End: true } },
      };
    const states = Object.fromEntries(
      steps.map((c, i) => {
        const next = steps[i + 1];
        return [
          statementIdOf(c.to),
          {
            Type: "Task",
            Comment: `Invokes the Lambda "${terraformTemplate(c.to.label)}"`,
            Resource: "arn:aws:states:::lambda:invoke",
            Parameters: { FunctionName: `\${${sfnTemplateVariable(c.to)}}`, "Payload.$": "$" },
            OutputPath: "$.Payload",
            Retry: [LAMBDA_RETRY],
            ...(next ? { Next: statementIdOf(next.to) } : { End: true }),
          },
        ];
      }),
    );
    return { Comment: `Workflow "${terraformTemplate(sm.label)}". Invokes the connected Lambdas in order.`, StartAt: statementIdOf(first.to), States: states };
  }

  private stateInput(t: Topology, machine: NamedNode, place: Place): unknown {
    const bus = incoming(t, machine, "eventTarget")[0];
    return bus ? eventbridgeHandoff.sampleBusEvent(bus.from, place) : sampleMessage();
  }
}

export const stepFunctionsHandoff = new StepFunctionsHandoff();
