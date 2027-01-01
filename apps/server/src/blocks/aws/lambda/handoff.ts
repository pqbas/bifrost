import { HANDOFF_FILE, handlerParts, lambdaBlock, runtimeFamily, SAMPLE_EVENT_FILE } from "@bifrost/shared";
import type { NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import { reachesPrivateNetwork } from "../../../features/terraform/domain/aws/network.js";
import { incoming, settings } from "../../../features/terraform/domain/topology.js";
import { manualEnv, physical, title as plainTitle, triggerKinds, triggersOf, wiredEnv, type EnvVarFact, type PermissionFact, type Place, type TriggerFact } from "../../../features/handoff/domain/context.js";
import type { AwsTriggerKind } from "../../../features/handoff/domain/aws/context.js";
import { bullet, code, connectedList, envTable, fence, folderOf, header, identity, mdAccessPermissions, permissionList, sections, statusLine, title, todo, type DocInput } from "../../../features/handoff/domain/doc-kit.js";
import { json, sampleEvent } from "../../../features/handoff/domain/events.js";
import { sdkHints } from "../../../features/handoff/domain/hints.js";
import type { Starter } from "../../../features/handoff/domain/model.js";
import { renderTemplate } from "../../../features/handoff/domain/template.js";
import { jsComment, markdown, pyDocstring } from "../../../shared/escape.js";
import { HTTP_API_INTEGRATION_TIMEOUT_SECONDS, routeKey } from "../api-gateway/terraform.js";
import { dlqName } from "../sqs/handoff.js";
import { statementIdOf } from "../../../features/terraform/domain/aws/iam.js";
import { AwsBlockHandoff } from "../contract.js";
import type { EnvMeanings, SdkHints } from "../../contract/handoff.js";
import nodeTemplate from "./handler.mjs.tmpl" with { type: "text" };
import pythonTemplate from "./handler.py.tmpl" with { type: "text" };

const TRIGGER_TEXT: Record<AwsTriggerKind, (from: NamedNode) => string> = {
  http: (from) => `Answers HTTP requests from ${plainTitle(from)}.`,
  alb: (from) => `Answers HTTP requests from ${plainTitle(from)}.`,
  sqs: (from) => `Consumes messages from ${plainTitle(from)} in batches.`,
  sns: (from) => `Receives every message published to ${plainTitle(from)}.`,
  eventbridge: (from) => `Receives the events from ${plainTitle(from)} that match its rule.`,
  s3: (from) => `Runs when an object is created in ${plainTitle(from)}.`,
  sfn: (from) => `Is a step of the ${plainTitle(from)} workflow.`,
  invoke: (from) => `Invoked directly by ${plainTitle(from)} through the SDK.`,
};

const PY_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const DEFAULT_HANDLER = handlerParts(lambdaBlock.defaults.handler).fn;

class LambdaHandoff extends AwsBlockHandoff {
  override readonly accessTrigger = "invoke";

  doc(input: DocInput): string {
    const { t, n, place } = input;
    const s = settings.lambda(n);
    const python = runtimeFamily(s.runtime) === "python";
    const { fn } = handlerParts(s.handler);
    const entry = input.entry ?? "";
    const triggers = triggersOf(t, n);
    const kinds = [...new Set(triggers.map((tr) => tr.kind))];
    const env = this.lambdaEnv(t, n, place);
    const inVpc = reachesPrivateNetwork(t, n);
    const perms: PermissionFact[] = [
      { sid: "WriteOwnLogs", actions: ["logs:CreateLogStream", "logs:PutLogEvents"], on: `its log group ${code(`/aws/lambda/${physical(n, place)}`)}` },
      ...mdAccessPermissions(t, n),
      ...incoming(t, n, "consumeQueue").map((c) => ({
        sid: `ConsumeFrom${statementIdOf(c.from)}`,
        actions: ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"],
        on: title(c.from),
      })),
      ...(inVpc ? [{ sid: "AWSLambdaVPCAccessExecutionRole", actions: ["ec2:CreateNetworkInterface", "ec2:DescribeNetworkInterfaces", "ec2:DeleteNetworkInterface"], on: "the default VPC" }] : []),
    ];
    const sqsTrigger = triggers.find((tr) => tr.kind === "sqs");
    const checklist = [
      todo(`Replace the starter logic in ${code(entry)} with the real one`, !input.placeholder),
      todo("Agree on the exact message shape with the event producer and validate it on input"),
      ...(kinds.some((k) => k === "sqs" || k === "sns" || k === "eventbridge" || k === "s3")
        ? [todo("Make processing idempotent, because the same event can arrive more than once")]
        : []),
      ...(sqsTrigger
        ? [todo(`Confirm the batch size (${settings.sqs(sqsTrigger.from).batchSize}) and window (${settings.sqs(sqsTrigger.from).batchWindowSeconds} s) in the queue properties`)]
        : []),
      ...(kinds.some((k) => k === "sns" || k === "eventbridge" || k === "s3")
        ? [todo("Decide what happens to events that fail after retries (on-failure destination or dead-letter queue, which Bifrost does not configure yet)")]
        : []),
      ...(kinds.includes("http") ? [todo("Define authentication (the API has no authorizer), CORS and input validation")] : []),
      todo(`Tune memory (${s.memoryMb} MB) and timeout (${s.timeoutSeconds} s) with real measurements`),
      todo("Add CloudWatch alarms for errors and duration"),
      todo("Store secrets in Secrets Manager, never in environment variables or code"),
      ...(env.some((e) => e.target?.kind === "externalService") ? [todo("Read each API key with readSecret at runtime and never log it or return it")] : []),
      ...(inVpc ? [todo("If it calls AWS APIs other than the database, add VPC endpoints or a NAT, because it has no internet access in the default VPC")] : []),
    ];
    return sections(
      header(input, markdown(this.lambdaSummary(triggers))),
      [
        identity(input, [
          bullet("Runtime", code(s.runtime)),
          bullet("Handler", `${code(s.handler)}, that is, the function ${code(fn)} in the file ${code(entry)}`),
          bullet("Memory", `${s.memoryMb} MB`),
          bullet("Timeout", `${s.timeoutSeconds} s`),
          bullet("Logs", `${code(`/aws/lambda/${physical(n, place)}`)}, with 14-day retention`),
          ...(inVpc ? [bullet("Network", "runs in the default VPC to reach the database")] : []),
        ]),
        statusLine(input, "code"),
      ].join("\n"),
      "## What triggers it",
      triggers.length ? triggers.flatMap((tr) => this.triggerDetails(t, tr, place)).map((x) => `- ${x}`).join("\n") : markdown(this.lambdaSummary(triggers)),
      "### Sample event",
      `This is how the event reaches the function. It is also in ${code(SAMPLE_EVENT_FILE)}, for local testing.`,
      fence("json", json(sampleEvent(t, triggers[0], place))),
      "## What it can access",
      "### Environment variables",
      envTable(env),
      "### IAM permissions",
      permissionList(perms),
      "### Connected resources",
      connectedList(t, n, place),
      "## Output contract",
      this.outputContract(kinds, python ? "python" : "node"),
      "## Code",
      [
        `The folder ${code(folderOf(input.slug))} is the source of truth. On every deploy Bifrost zips the whole folder, without ${code(HANDOFF_FILE)} or ${code(SAMPLE_EVENT_FILE)}, and uploads it as the function code.\n`,
        python
          ? `- Extra dependencies go in ${code("requirements.txt")} and are installed inside the folder with ${code("pip install -r requirements.txt -t .")}, because the zip must include them. boto3 is already in the runtime.`
          : `- Extra dependencies are installed inside the folder (for example ${code("pnpm install --prod --config.node-linker=hoisted")}), because the zip must include ${code("node_modules")}. The AWS SDK v3 is already in the runtime.`,
        python ? "" : `- Event types come from ${code("@types/aws-lambda")}, already listed in ${code("package.json")}.`,
        `- If you rename the file or the function, also change the handler in the block properties.`,
      ]
        .filter((l) => l !== "")
        .join("\n"),
      "## Run locally",
      `From ${code(folderOf(input.slug))}, with the sample event. To call real services you need AWS credentials and the environment variables from the table above.`,
      this.lambdaLocalRun(entry, fn, python),
      "## Deploy",
      sections(
        "Save your changes and click **Deploy** in Bifrost. The plan shows changes to the function only if its folder changed. After the deploy you can invoke it and watch its logs like this.",
        fence(
          "bash",
          [
            `aws lambda invoke --function-name ${physical(n, place)} --payload fileb://${SAMPLE_EVENT_FILE} --region ${place.region} response.json`,
            `aws logs tail /aws/lambda/${physical(n, place)} --follow --region ${place.region}`,
          ].join("\n"),
        ),
      ).trimEnd(),
      "## Open decisions",
      checklist.join("\n"),
    );
  }

  summary(t: Topology, n: NamedNode): string {
    return this.lambdaSummary(triggersOf(t, n));
  }

  override starter(t: Topology, fn: NamedNode, place: Place): Starter {
    const s = settings.lambda(fn);
    const family = runtimeFamily(s.runtime);
    const { file, fn: handlerName } = handlerParts(s.handler);
    const triggers = triggersOf(t, fn);
    const kinds = triggerKinds(triggers);
    const single = kinds.length === 1 ? kinds[0] : undefined;
    const typed = single && single !== "invoke" ? single : undefined;
    const queue = typed === "sqs" ? triggers[0]?.from : undefined;
    const env = this.lambdaEnv(t, fn, place).filter((e) => PY_IDENTIFIER.test(e.key));
    const hints = sdkHints(family, env);
    const view = {
      label: fn.label,
      fn: this.codeIdentifierOr(handlerName, DEFAULT_HANDLER),
      summary: this.lambdaSummary(triggers),
      hasEnv: env.length > 0,
      env: env.map((e) => ({ name: e.key, meaning: e.meaning })),
      secrets: env.some((e) => e.target?.kind === "externalService"),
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
      resultKey: this.codeIdentifierOr(fn.tfName, "result"),
      generic: typed === undefined,
      genericDoc: kinds.length > 1 ? `Receives events from several sources (${kinds.join(", ")}). Tell each shape apart before processing it.` : "Receives the payload it is invoked with.",
    };
    const python = family === "python";
    const entry = `${file}.${python ? "py" : "mjs"}`;
    const files = [
      { path: entry, content: renderTemplate(python ? pythonTemplate : nodeTemplate, view, python ? pyDocstring : jsComment) },
      { path: SAMPLE_EVENT_FILE, content: json(sampleEvent(t, triggers[0], place)) },
      python
        ? { path: "requirements.txt", content: "# Extra dependencies for this Lambda. boto3 is already in the runtime.\n" }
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

  override arn(name: string, place: Place, account: string): string {
    return `arn:aws:lambda:${place.region}:${account}:function:${name}`;
  }

  override env(): EnvMeanings {
    return {
      FUNCTION_NAME: (to, place) => ({ meaning: `Name of the function ${plainTitle(to)}, for Invoke`, example: physical(to, place) }),
    };
  }

  override sdk(): SdkHints {
    return {
      node: (env) => [
        'import { LambdaClient, InvokeCommand } from "@aws-sdk/client-lambda";',
        `await new LambdaClient({}).send(new InvokeCommand({ FunctionName: ${env("FUNCTION_NAME")}, Payload: JSON.stringify({ id: "1" }) }));`,
      ],
      python: (env) => ["import boto3", `boto3.client("lambda").invoke(FunctionName=${env("FUNCTION_NAME")}, Payload=json.dumps({"id": "1"}))`],
    };
  }

  private triggerSentence(tr: TriggerFact): string {
    return TRIGGER_TEXT[tr.kind as AwsTriggerKind](tr.from);
  }

  private lambdaSummary(triggers: readonly TriggerFact[]): string {
    if (!triggers.length) return "It has no triggers in the diagram yet, so it only runs when someone invokes it.";
    return triggers.map((tr) => this.triggerSentence(tr)).join(" ");
  }

  private lambdaEnv(t: Topology, fn: NamedNode, place: Place): EnvVarFact[] {
    const wired = wiredEnv(t, fn, place);
    return [...wired, ...manualEnv(fn, wired)];
  }

  private codeIdentifierOr(value: string, fallback: string): string {
    return (PY_IDENTIFIER.test(value) ? value : fallback);
  }

  private triggerDetails(t: Topology, tr: TriggerFact, place: Place): string[] {
    const base = markdown(this.triggerSentence(tr));
    switch (tr.kind) {
      case "http":
        return [`${base} Route ${code(routeKey(t, tr.connection))} with payload 2.0. API Gateway cuts the request off after ${HTTP_API_INTEGRATION_TIMEOUT_SECONDS} s.`];
      case "sqs": {
        const q = settings.sqs(tr.from);
        const window = q.batchWindowSeconds > 0 ? `, waiting up to ${q.batchWindowSeconds} s to gather them` : "";
        const dlq = q.deadLetterQueue
          ? `A message that fails ${q.maxReceiveCount} times moves to the dead-letter queue ${code(dlqName(tr.from, place))}.`
          : "The queue has no dead-letter queue, so a message that always fails is retried until its retention expires.";
        return [
          `${base} Receives up to ${q.batchSize} messages per invocation${window}. The connection uses ReportBatchItemFailures, so the function returns only the failed messages and the rest are deleted from the queue. ${dlq}`,
        ];
      }
      case "sns":
      case "eventbridge":
      case "s3":
        return [`${base} It is an asynchronous invocation, so if the function throws, Lambda retries it up to 2 times and then drops the event.`];
      default:
        return [base];
    }
  }

  private outputContract(kinds: readonly string[], family: "node" | "python"): string {
    if (kinds.includes("sqs"))
      return sections(
        "It must return the failed messages, and only those. An empty list means the whole batch succeeded. If the function throws, the whole batch is retried.",
        fence("json", json({ batchItemFailures: [{ itemIdentifier: "059f36b4-87a3-44ab-83d2-661975345671" }] })),
      );
    if (kinds.includes("http") || kinds.includes("alb"))
      return sections(
        "It must return an HTTP response with statusCode, headers and body as text.",
        fence("json", json({ statusCode: 200, headers: { "content-type": "application/json" }, body: JSON.stringify({ ok: true }) })),
      );
    if (kinds.includes("sfn"))
      return "What it returns becomes the input of the next workflow state (the state uses OutputPath $.Payload). If it throws, the state retries it and then the workflow fails.";
    if (kinds.length)
      return `Its return value is ignored, because the invocation is asynchronous. To mark an event as failed, ${family === "python" ? "raise an exception" : "throw an error"}.`;
    return "The caller receives whatever it returns. Agree on the shape with that consumer.";
  }

  private lambdaLocalRun(entry: string, fn: string, python: boolean): string {
    if (python)
      return fence("bash", `python3 -c "import json, ${entry.replace(/\.py$/, "").replace(/\//g, ".")} as m; print(json.dumps(m.${fn}(json.load(open('${SAMPLE_EVENT_FILE}')), None), indent=2))"`);
    return fence(
      "bash",
      `node -e "import('./${entry}').then(async (m) => console.log(JSON.stringify(await m.${fn}(JSON.parse(require('fs').readFileSync('${SAMPLE_EVENT_FILE}', 'utf8'))), null, 2)))"`,
    );
  }
}

export const lambdaHandoff = new LambdaHandoff();
