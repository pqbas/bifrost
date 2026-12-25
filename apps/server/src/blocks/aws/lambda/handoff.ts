import { CODE_DIR, HANDOFF_FILE, handlerParts, lambdaBlock, runtimeFamily, SAMPLE_EVENT_FILE } from "@bifrost/shared";
import type { NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import { reachesPrivateNetwork } from "../../../features/terraform/domain/network.js";
import { incoming, settings } from "../../../features/terraform/domain/topology.js";
import { manualEnv, physical, title as plainTitle, triggerKinds, triggersOf, wiredEnv, type EnvVarFact, type PermissionFact, type Place, type TriggerFact, type TriggerKind } from "../../../features/handoff/domain/context.js";
import { bullet, code, connectedList, envTable, fence, folderOf, header, identity, mdAccessPermissions, permissionList, sections, statusLine, title, todo, type DocInput } from "../../../features/handoff/domain/doc-kit.js";
import { json, sampleEvent } from "../../../features/handoff/domain/events.js";
import { sdkHints } from "../../../features/handoff/domain/hints.js";
import type { Starter } from "../../../features/handoff/domain/model.js";
import { renderTemplate } from "../../../features/handoff/domain/template.js";
import { jsComment, markdown, pyDocstring } from "../../../shared/escape.js";
import type { HandoffBehavior } from "../../model.js";
import { HTTP_API_INTEGRATION_TIMEOUT_SECONDS, routeKey } from "../api-gateway/terraform.js";
import { dlqName } from "../sqs/handoff.js";
import nodeTemplate from "./handler.mjs.tmpl" with { type: "text" };
import pythonTemplate from "./handler.py.tmpl" with { type: "text" };

const TRIGGER_TEXT: Record<TriggerKind, (from: NamedNode) => string> = {
  http: (from) => `Responde peticiones HTTP de ${plainTitle(from)}.`,
  alb: (from) => `Responde peticiones HTTP de ${plainTitle(from)}.`,
  sqs: (from) => `Consume en lotes los mensajes de ${plainTitle(from)}.`,
  sns: (from) => `Recibe cada mensaje publicado en ${plainTitle(from)}.`,
  eventbridge: (from) => `Recibe los eventos de ${plainTitle(from)} que coinciden con su regla.`,
  s3: (from) => `Se ejecuta cuando se crea un objeto en ${plainTitle(from)}.`,
  sfn: (from) => `Es un paso del flujo ${plainTitle(from)}.`,
  invoke: (from) => `La invoca directamente ${plainTitle(from)} con el SDK.`,
};

export const triggerSentence = (tr: TriggerFact): string => TRIGGER_TEXT[tr.kind](tr.from);

export function lambdaSummary(triggers: readonly TriggerFact[]): string {
  if (!triggers.length) return "Todavía no tiene disparadores en el diagrama, así que solo se ejecuta si alguien la invoca.";
  return triggers.map(triggerSentence).join(" ");
}

export const lambdaEnv = (t: Topology, fn: NamedNode, place: Place): EnvVarFact[] => {
  const wired = wiredEnv(t, fn, place);
  return [...wired, ...manualEnv(fn, wired)];
};

const PY_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const DEFAULT_HANDLER = handlerParts(lambdaBlock.defaults.handler).fn;

const codeIdentifierOr = (value: string, fallback: string): string => (PY_IDENTIFIER.test(value) ? value : fallback);

function lambdaStarter(t: Topology, fn: NamedNode, place: Place): Starter {
  const s = settings.lambda(fn);
  const family = runtimeFamily(s.runtime);
  const { file, fn: handlerName } = handlerParts(s.handler);
  const triggers = triggersOf(t, fn);
  const kinds = triggerKinds(triggers);
  const single = kinds.length === 1 ? kinds[0] : undefined;
  const typed = single && single !== "invoke" ? single : undefined;
  const queue = typed === "sqs" ? triggers[0]?.from : undefined;
  const env = lambdaEnv(t, fn, place).filter((e) => PY_IDENTIFIER.test(e.key));
  const hints = sdkHints(family, env);
  const view = {
    label: fn.label,
    fn: codeIdentifierOr(handlerName, DEFAULT_HANDLER),
    summary: lambdaSummary(triggers),
    hasEnv: env.length > 0,
    env: env.map((e) => ({ name: e.key, meaning: e.meaning })),
    hasHints: hints.length > 0,
    hints: hints.map((line) => ({ line })),
    http: typed === "http",
    alb: typed === "alb",
    sqs: typed === "sqs",
    fifo: queue ? settings.sqs(queue).fifo : false,
    dlq: queue ? settings.sqs(queue).deadLetterQueue : false,
    maxReceiveCount: queue ? settings.sqs(queue).maxReceiveCount : 0,
    sns: typed === "sns",
    eventbridge: typed === "eventbridge",
    s3: typed === "s3",
    sfn: typed === "sfn",
    resultKey: codeIdentifierOr(fn.tfName, "result"),
    generic: typed === undefined,
    genericDoc: kinds.length > 1 ? `Recibe eventos de varias fuentes (${kinds.join(", ")}). Distingue cada forma antes de procesarla.` : "Recibe el payload con que la invocan.",
  };
  const python = family === "python";
  const entry = `${file}.${python ? "py" : "mjs"}`;
  const files = [
    { path: entry, content: renderTemplate(python ? pythonTemplate : nodeTemplate, view, python ? pyDocstring : jsComment) },
    { path: SAMPLE_EVENT_FILE, content: json(sampleEvent(t, triggers[0], place)) },
    python
      ? { path: "requirements.txt", content: "# Dependencias extra de esta Lambda. boto3 ya viene en el runtime.\n" }
      : {
          path: "package.json",
          content: json({
            name: fn.tfName.replace(/_/g, "-"),
            private: true,
            type: "module",
            description: `Lambda "${fn.label}" (${s.runtime})`,
            devDependencies: { "@types/aws-lambda": "^8.10.0" },
          }),
        },
  ];
  return { entry, files };
}

function triggerDetails(t: Topology, tr: TriggerFact, place: Place): string[] {
  const base = markdown(triggerSentence(tr));
  switch (tr.kind) {
    case "http":
      return [`${base} Ruta ${code(routeKey(t, tr.connection))} con payload 2.0. API Gateway corta la petición a los ${HTTP_API_INTEGRATION_TIMEOUT_SECONDS} s.`];
    case "sqs": {
      const q = settings.sqs(tr.from);
      const window = q.batchWindowSeconds > 0 ? `, esperando hasta ${q.batchWindowSeconds} s para juntarlos` : "";
      const dlq = q.deadLetterQueue
        ? `Un mensaje que falla ${q.maxReceiveCount} veces pasa a la cola de fallidos ${code(dlqName(tr.from, place))}.`
        : "La cola no tiene cola de mensajes fallidos, así que un mensaje que siempre falla se reintenta hasta que vence su retención.";
      return [
        `${base} Recibe hasta ${q.batchSize} mensajes por invocación${window}. La conexión usa ReportBatchItemFailures, así que la función devuelve solo los mensajes que fallaron y el resto se borra de la cola. ${dlq}`,
      ];
    }
    case "sns":
    case "eventbridge":
    case "s3":
      return [`${base} Es una invocación asíncrona, así que si la función lanza un error Lambda la reintenta hasta 2 veces y después descarta el evento.`];
    default:
      return [base];
  }
}

function outputContract(kinds: readonly string[], family: "node" | "python"): string {
  if (kinds.includes("sqs"))
    return sections(
      "Debe devolver los mensajes que fallaron, y solo esos. Una lista vacía significa que todo el lote salió bien. Si la función lanza un error, se reintenta el lote completo.",
      fence("json", json({ batchItemFailures: [{ itemIdentifier: "059f36b4-87a3-44ab-83d2-661975345671" }] })),
    );
  if (kinds.includes("http") || kinds.includes("alb"))
    return sections(
      "Debe devolver una respuesta HTTP con statusCode, headers y body como texto.",
      fence("json", json({ statusCode: 200, headers: { "content-type": "application/json" }, body: JSON.stringify({ ok: true }) })),
    );
  if (kinds.includes("sfn"))
    return "Lo que devuelve se convierte en la entrada del siguiente estado del flujo (el estado usa OutputPath $.Payload). Si lanza un error, el estado lo reintenta y después el flujo falla.";
  if (kinds.length)
    return `No se usa lo que devuelve, porque la invocación es asíncrona. Para marcar un evento como fallido, ${family === "python" ? "lanza una excepción" : "lanza un error"}.`;
  return "Quien la invoque recibe lo que devuelva. Acuerda la forma con ese consumidor.";
}

function lambdaLocalRun(entry: string, fn: string, python: boolean): string {
  if (python)
    return fence("bash", `python3 -c "import json, ${entry.replace(/\.py$/, "").replace(/\//g, ".")} as m; print(json.dumps(m.${fn}(json.load(open('${SAMPLE_EVENT_FILE}')), None), indent=2))"`);
  return fence(
    "bash",
    `node -e "import('./${entry}').then(async (m) => console.log(JSON.stringify(await m.${fn}(JSON.parse(require('fs').readFileSync('${SAMPLE_EVENT_FILE}', 'utf8'))), null, 2)))"`,
  );
}

function lambdaDoc(input: DocInput): string {
  const { t, n, place } = input;
  const s = settings.lambda(n);
  const python = runtimeFamily(s.runtime) === "python";
  const { fn } = handlerParts(s.handler);
  const entry = input.entry ?? "";
  const triggers = triggersOf(t, n);
  const kinds = [...new Set(triggers.map((tr) => tr.kind))];
  const env = lambdaEnv(t, n, place);
  const inVpc = reachesPrivateNetwork(t, n);
  const perms: PermissionFact[] = [
    { sid: "WriteOwnLogs", actions: ["logs:CreateLogStream", "logs:PutLogEvents"], on: `su grupo de logs ${code(`/aws/lambda/${physical(n, place)}`)}` },
    ...mdAccessPermissions(t, n),
    ...incoming(t, n, "consumeQueue").map((c) => ({
      sid: `ConsumeFrom${c.from.statementId}`,
      actions: ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"],
      on: title(c.from),
    })),
    ...(inVpc ? [{ sid: "AWSLambdaVPCAccessExecutionRole", actions: ["ec2:CreateNetworkInterface", "ec2:DescribeNetworkInterfaces", "ec2:DeleteNetworkInterface"], on: "la VPC por defecto" }] : []),
  ];
  const sqsTrigger = triggers.find((tr) => tr.kind === "sqs");
  const checklist = [
    todo(`Reemplazar la lógica de partida de ${code(entry)} por la real`, !input.placeholder),
    todo("Acordar con quien produce los eventos la forma exacta del mensaje y validarla al entrar"),
    ...(kinds.some((k) => k === "sqs" || k === "sns" || k === "eventbridge" || k === "s3")
      ? [todo("Hacer el procesamiento idempotente, porque el mismo evento puede llegar más de una vez")]
      : []),
    ...(sqsTrigger
      ? [todo(`Confirmar el tamaño de lote (${settings.sqs(sqsTrigger.from).batchSize}) y la ventana (${settings.sqs(sqsTrigger.from).batchWindowSeconds} s) en las propiedades de la cola`)]
      : []),
    ...(kinds.some((k) => k === "sns" || k === "eventbridge" || k === "s3")
      ? [todo("Decidir qué pasa con los eventos que fallan tras los reintentos (destino on-failure o cola de fallidos, que Bifrost todavía no configura)")]
      : []),
    ...(kinds.includes("http") ? [todo("Definir autenticación (la API no tiene autorizador), CORS y validación de la entrada")] : []),
    todo(`Ajustar memoria (${s.memoryMb} MB) y timeout (${s.timeoutSeconds} s) con mediciones reales`),
    todo("Agregar alarmas de errores y duración en CloudWatch"),
    todo("Guardar secretos en Secrets Manager, nunca en variables de entorno ni en el código"),
    ...(inVpc ? [todo("Si llama a APIs de AWS fuera de la base, agregar endpoints de VPC o un NAT, porque en la VPC por defecto no tiene salida a internet")] : []),
  ];
  return sections(
    header(input, markdown(lambdaSummary(triggers))),
    [
      identity(input, [
        bullet("Runtime", code(s.runtime)),
        bullet("Handler", `${code(s.handler)}, es decir la función ${code(fn)} del archivo ${code(entry)}`),
        bullet("Memoria", `${s.memoryMb} MB`),
        bullet("Timeout", `${s.timeoutSeconds} s`),
        bullet("Logs", `${code(`/aws/lambda/${physical(n, place)}`)}, con retención de 14 días`),
        ...(inVpc ? [bullet("Red", "corre en la VPC por defecto para llegar a la base de datos")] : []),
      ]),
      statusLine(input, "code"),
    ].join("\n"),
    "## Qué la dispara",
    triggers.length ? triggers.flatMap((tr) => triggerDetails(t, tr, place)).map((x) => `- ${x}`).join("\n") : markdown(lambdaSummary(triggers)),
    "### Evento de ejemplo",
    `Así llega el evento a la función. Está también en ${code(SAMPLE_EVENT_FILE)}, para probar en local.`,
    fence("json", json(sampleEvent(t, triggers[0], place))),
    "## A qué tiene acceso",
    "### Variables de entorno",
    envTable(env),
    "### Permisos IAM",
    permissionList(perms),
    "### Recursos conectados",
    connectedList(t, n, place),
    "## Contrato de salida",
    outputContract(kinds, python ? "python" : "node"),
    "## Código",
    [
      `La carpeta ${code(folderOf(input.slug))} es la fuente de verdad. En cada despliegue Bifrost la comprime entera, sin ${code(HANDOFF_FILE)} ni ${code(SAMPLE_EVENT_FILE)}, y la sube como el código de la función.\n`,
      python
        ? `- Las dependencias extra van en ${code("requirements.txt")} y se instalan dentro de la carpeta con ${code("pip install -r requirements.txt -t .")}, porque el zip debe llevarlas. boto3 ya viene en el runtime.`
        : `- Las dependencias extra se instalan dentro de la carpeta (por ejemplo ${code("pnpm install --prod --config.node-linker=hoisted")}), porque el zip debe llevar ${code("node_modules")}. El AWS SDK v3 ya viene en el runtime.`,
      python ? "" : `- Los tipos de los eventos salen de ${code("@types/aws-lambda")}, ya listado en ${code("package.json")}.`,
      `- Si cambias el nombre del archivo o de la función, cambia también el handler en las propiedades del bloque.`,
    ]
      .filter((l) => l !== "")
      .join("\n"),
    "## Probar en local",
    `Desde ${code(folderOf(input.slug))}, con el evento de ejemplo. Para llamar a servicios reales necesitas credenciales de AWS y las variables de entorno de la tabla de arriba.`,
    lambdaLocalRun(entry, fn, python),
    "## Desplegar",
    sections(
      "Guarda los cambios y pulsa **Desplegar** en Bifrost. El plan muestra la función con cambios solo si su carpeta cambió. Después del despliegue puedes invocarla y ver sus logs así.",
      fence(
        "bash",
        [
          `aws lambda invoke --function-name ${physical(n, place)} --payload fileb://${SAMPLE_EVENT_FILE} --region ${place.region} respuesta.json`,
          `aws logs tail /aws/lambda/${physical(n, place)} --follow --region ${place.region}`,
        ].join("\n"),
      ),
    ).trimEnd(),
    "## Pendientes por decidir",
    checklist.join("\n"),
  );
}

export const lambdaHandoff: HandoffBehavior = {
  doc: lambdaDoc,
  summary: (t, n) => lambdaSummary(triggersOf(t, n)),
  starter: lambdaStarter,
  accessTrigger: "invoke",
  arn: (name, place, account) => `arn:aws:lambda:${place.region}:${account}:function:${name}`,
  env: {
    FUNCTION_NAME: (to, place) => ({ meaning: `Nombre de la función ${plainTitle(to)}, para Invoke`, example: physical(to, place) }),
  },
  sdk: {
    node: (env) => [
      'import { LambdaClient, InvokeCommand } from "@aws-sdk/client-lambda";',
      `await new LambdaClient({}).send(new InvokeCommand({ FunctionName: ${env("FUNCTION_NAME")}, Payload: JSON.stringify({ id: "1" }) }));`,
    ],
    python: (env) => ["import boto3", `boto3.client("lambda").invoke(FunctionName=${env("FUNCTION_NAME")}, Payload=json.dumps({"id": "1"}))`],
  },
};
