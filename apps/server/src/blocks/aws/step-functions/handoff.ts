import { SAMPLE_EVENT_FILE, STEP_FUNCTIONS_DEFINITION_FILE } from "@bifrost/shared";
import { sfnTemplateVariable } from "../../../features/terraform/domain/code.js";
import type { NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import { incoming, outgoing, settings } from "../../../features/terraform/domain/topology.js";
import { arnOf, SAMPLE_ACCOUNT, title as plainTitle, type Place } from "../../../features/handoff/domain/context.js";
import { bullet, code, connectionEffect, fence, folderOf, header, identity, permissionList, sections, statusLine, title, todo, type DocInput } from "../../../features/handoff/domain/doc-kit.js";
import { json, sampleMessage } from "../../../features/handoff/domain/events.js";
import type { Starter } from "../../../features/handoff/domain/model.js";
import { terraformTemplate } from "../../../shared/escape.js";
import type { HandoffBehavior } from "../../model.js";
import { sampleBusEvent } from "../eventbridge/handoff.js";

const LAMBDA_RETRY = {
  ErrorEquals: ["Lambda.ServiceException", "Lambda.AWSLambdaException", "Lambda.SdkClientException", "Lambda.TooManyRequestsException"],
  IntervalSeconds: 2,
  MaxAttempts: 3,
  BackoffRate: 2,
};

export function stateMachineDefinition(t: Topology, sm: NamedNode): Record<string, unknown> {
  const steps = outgoing(t, sm, "sfnInvoke");
  const first = steps[0];
  if (!first)
    return {
      Comment: `Flujo "${terraformTemplate(sm.label)}". Dibuja flechas hacia Lambdas en el diagrama para agregar pasos, o edita este archivo.`,
      StartAt: "Inicio",
      States: { Inicio: { Type: "Pass", End: true } },
    };
  const states = Object.fromEntries(
    steps.map((c, i) => {
      const next = steps[i + 1];
      return [
        c.to.statementId,
        {
          Type: "Task",
          Comment: `Invoca la Lambda "${terraformTemplate(c.to.label)}"`,
          Resource: "arn:aws:states:::lambda:invoke",
          Parameters: { FunctionName: `\${${sfnTemplateVariable(c.to)}}`, "Payload.$": "$" },
          OutputPath: "$.Payload",
          Retry: [LAMBDA_RETRY],
          ...(next ? { Next: next.to.statementId } : { End: true }),
        },
      ];
    }),
  );
  return { Comment: `Flujo "${terraformTemplate(sm.label)}". Invoca las Lambdas conectadas en orden.`, StartAt: first.to.statementId, States: states };
}

export function stateInput(t: Topology, machine: NamedNode, place: Place): unknown {
  const bus = incoming(t, machine, "eventTarget")[0];
  return bus ? sampleBusEvent(bus.from, place) : sampleMessage();
}

function stepFunctionsStarter(t: Topology, sm: NamedNode, place: Place): Starter {
  return {
    entry: STEP_FUNCTIONS_DEFINITION_FILE,
    files: [
      { path: STEP_FUNCTIONS_DEFINITION_FILE, content: json(stateMachineDefinition(t, sm)) },
      { path: SAMPLE_EVENT_FILE, content: json(stateInput(t, sm, place)) },
    ],
  };
}

function stepFunctionsDoc(input: DocInput): string {
  const { t, n, place } = input;
  const steps = outgoing(t, n, "sfnInvoke");
  const starters = [...incoming(t, n, "eventTarget"), ...incoming(t, n, "access")];
  const vars = steps.map((c) => `| ${code(`\${${sfnTemplateVariable(c.to)}}`)} | ARN de ${title(c.to)} | ${code(arnOf(c.to, place))} |`);
  return sections(
    header(input, "Orquesta pasos en orden. Su definición vive en esta carpeta como Amazon States Language."),
    [
      identity(input, [
        bullet("Tipo", code(settings.stepFunctions(n).workflowType)),
        bullet("Definición", code(`${folderOf(input.slug)}${STEP_FUNCTIONS_DEFINITION_FILE}`)),
      ]),
      statusLine(input, "code"),
    ].join("\n"),
    "## Qué lo dispara",
    starters.length ? starters.map((c) => `- ${connectionEffect(c)}`).join("\n") : "Nada en el diagrama lo inicia todavía. Se puede iniciar a mano con StartExecution.",
    "### Entrada de ejemplo",
    fence("json", json(stateInput(t, n, place))),
    "## Pasos",
    steps.length
      ? steps.map((c, i) => `${i + 1}. Estado ${code(c.to.statementId)}, invoca ${title(c.to)} con la entrada del estado y pasa su respuesta al siguiente.`).join("\n")
      : "No tiene pasos todavía. Dibuja flechas hacia Lambdas o agrega estados en la definición.",
    "### Definición de partida",
    fence("json", json(stateMachineDefinition(t, n))),
    "## Variables de la plantilla",
    sections(
      `Terraform lee ${code(STEP_FUNCTIONS_DEFINITION_FILE)} con ${code("templatefile")}, así que las referencias de abajo se reemplazan por el ARN real al desplegar. Cualquier otro ${code("${")} del archivo debe escribirse como ${code("$${")}.`,
      vars.length ? ["| Variable | Qué es | Valor |", "| --- | --- | --- |", ...vars].join("\n") : "No hay variables porque no hay Lambdas conectadas.",
    ).trimEnd(),
    "## Permisos IAM",
    permissionList(steps.map((c) => ({ sid: `Invoke${c.to.statementId}`, actions: ["lambda:InvokeFunction"], on: title(c.to) }))),
    "## Contrato de salida",
    "La salida de la ejecución es la respuesta de la última Lambda. Si un paso falla tras sus reintentos, la ejecución termina en FAILED.",
    "## Probar",
    sections(
      "Después de desplegar, inicia una ejecución con la entrada de ejemplo y revísala en la consola de Step Functions.",
      fence(
        "bash",
        `aws stepfunctions start-execution --state-machine-arn ${arnOf(n, place)} --input file://${SAMPLE_EVENT_FILE} --region ${place.region}`,
      ),
    ).trimEnd(),
    "## Desplegar",
    "Edita la definición, guarda y pulsa **Desplegar** en Bifrost. Un estado que invoque una Lambda nueva necesita su flecha en el diagrama, que crea el permiso y la variable de la plantilla.",
    "## Pendientes por decidir",
    [
      todo(`Diseñar los estados reales en ${code(STEP_FUNCTIONS_DEFINITION_FILE)}`, !input.placeholder),
      todo("Agregar Catch para los errores de negocio y decidir qué pasa cuando el flujo falla"),
      todo("Definir la forma de la entrada y de la salida de cada paso"),
      todo(`Confirmar el tipo ${code(settings.stepFunctions(n).workflowType)} (EXPRESS para flujos cortos de alto volumen)`),
    ].join("\n"),
  );
}

export const stepFunctionsHandoff: HandoffBehavior = {
  doc: stepFunctionsDoc,
  summary: (t, n) => `Invoca ${outgoing(t, n, "sfnInvoke").length} Lambda(s) en orden.`,
  starter: stepFunctionsStarter,
  arn: (name, place, account) => `arn:aws:states:${place.region}:${account}:stateMachine:${name}`,
  env: {
    STATE_MACHINE_ARN: (to, place) => ({ meaning: `ARN de la máquina de estados ${plainTitle(to)}, para StartExecution`, example: arnOf(to, place, SAMPLE_ACCOUNT) }),
  },
  sdk: {
    node: (env) => [
      'import { SFNClient, StartExecutionCommand } from "@aws-sdk/client-sfn";',
      `await new SFNClient({}).send(new StartExecutionCommand({ stateMachineArn: ${env("STATE_MACHINE_ARN")}, input: JSON.stringify({ id: "1" }) }));`,
    ],
    python: (env) => ["import boto3", `boto3.client("stepfunctions").start_execution(stateMachineArn=${env("STATE_MACHINE_ARN")}, input=json.dumps({"id": "1"}))`],
  },
  sampleEvent: (t, trigger, place) => stateInput(t, trigger.from, place),
  connections: {
    sfnInvoke: { effect: (c) => `${title(c.from)} invoca a ${title(c.to)} como uno de sus pasos.`, trigger: () => "sfn" },
  },
};
