import { CODE_DIR, HANDOFF_FILE, type RuntimeFamily } from "@bifrost/shared";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { GCP_PROJECT_TEXT, type GoogleTriggerKind } from "#server/features/handoff/domain/google/context.js";
import { manualEnv, physical, title as plainTitle, triggersOf, wiredEnv, type EnvVarFact, type Place, type TriggerFact } from "#server/features/handoff/domain/context.js";
import { bullet, code, connectedList, envTable, fence, folderOf, header, identity, mdAccessPermissions, permissionList, sections, statusLine, todo, type DocInput } from "#server/features/handoff/domain/doc-kit.js";
import { behindBalancer } from "#server/features/terraform/domain/google/compute.js";
import { markdown } from "#server/shared/escape.js";

const TRIGGER_TEXT: Readonly<Record<GoogleTriggerKind, (from: NamedNode) => string>> = {
  gateway: (from) => `Answers HTTP requests from ${plainTitle(from)}.`,
  balancer: (from) => `Answers HTTP requests from ${plainTitle(from)}.`,
  pubsub: (from) => `Receives each message of ${plainTitle(from)} as an HTTP POST, with the data in message.data in base64.`,
  eventarc: (from) => `Receives the events of ${plainTitle(from)} as an HTTP POST in CloudEvents format.`,
  scheduler: (from) => `Is called on a schedule by ${plainTitle(from)}, with an HTTP POST.`,
  workflow: (from) => `Is a step of the ${plainTitle(from)} workflow, called with an HTTP POST.`,
};

const triggerSentence = (tr: TriggerFact): string => TRIGGER_TEXT[tr.kind as GoogleTriggerKind](tr.from);

export function computeSummary(t: Topology, n: NamedNode): string {
  const triggers = triggersOf(t, n);
  return triggers.length ? triggers.map(triggerSentence).join(" ") : "Nothing in the diagram calls it yet. Whoever has permission can call its URL.";
}

export function computeEnv(t: Topology, n: NamedNode, place: Place): EnvVarFact[] {
  const wired = wiredEnv(t, n, place);
  return [...wired, ...manualEnv(n, wired)];
}

export const readsSecrets = (env: readonly EnvVarFact[]): boolean => env.some((e) => e.target !== null && e.key.endsWith("_SECRET_NAME"));

export interface ComputeDoc {
  what: string;
  facts: string[];
  /** Null when the block runs an image and its folder is not used. */
  family: RuntimeFamily | null;
  localRun: string[];
  codeNotes: string[];
  publicAccess: boolean;
  decisions: string[];
}

function whoCanCall(t: Topology, n: NamedNode, publicAccess: boolean): string {
  if (behindBalancer(t, n)) return "only through the load balancer, which is open to the internet. Its own URL doesn't answer from outside";
  return publicAccess ? "anyone on the internet" : "only the connected blocks and accounts with roles/run.invoker";
}

export function computeDoc(input: DocInput, doc: ComputeDoc): string {
  const { t, n, place } = input;
  const env = computeEnv(t, n, place);
  const triggers = triggersOf(t, n);
  return sections(
    header(input, doc.what),
    [identity(input, [...doc.facts, bullet("Who can call it", whoCanCall(t, n, doc.publicAccess))]), statusLine(input, "code")].join("\n"),
    "## What triggers it",
    triggers.length ? triggers.map((tr) => `- ${markdown(triggerSentence(tr))}`).join("\n") : markdown(computeSummary(t, n)),
    "It must answer with a 2xx status. Pub/Sub, Eventarc and Cloud Scheduler treat any other answer as a failure and may call again.",
    "## What it can access",
    "### Environment variables",
    envTable(env),
    readsSecrets(env) && `The variables that end in ${code("_SECRET_NAME")} hold the name of a secret, not its value. Read the value at runtime with ${code(doc.family === "python" ? "read_secret" : "readSecret")}, which the starter includes, and never log it.`,
    "If a manual variable has the same name as one from a connection, the one from the connection wins.",
    "### IAM roles",
    permissionList(mdAccessPermissions(t, n)),
    "### Connected resources",
    connectedList(t, n, place),
    "## Code",
    [
      doc.family
        ? `The folder ${code(folderOf(input.slug))} is the source of truth. On every deploy Google builds it, without ${code(HANDOFF_FILE)}, and builds again only if something in it changed. You don't need Docker.`
        : `This block runs the image in its properties, so the code in ${code(`${CODE_DIR}/${input.slug}/`)} is not used. Clear the image to deploy the folder instead.`,
      ...doc.codeNotes,
    ].join("\n\n"),
    ...(doc.family ? ["## Run locally", fence("bash", doc.localRun.join("\n"))] : []),
    "## Deploy",
    "Save your changes and click **Deploy** in Bifrost. You can then call it with your own login like this.",
    fence("bash", [`curl -H "Authorization: Bearer $(gcloud auth print-identity-token)" \\`, `  "$(gcloud run services describe ${physical(n, place)} --project ${GCP_PROJECT_TEXT} --region ${place.gcpRegion} --format 'value(status.url)')"`].join("\n")),
    "## Open decisions",
    [
      todo(`Replace the starter in ${code(input.entry ?? "")} with the real code`, !input.placeholder),
      ...doc.decisions.map((d) => todo(d)),
      todo("Add Cloud Monitoring alerts for errors and latency"),
    ].join("\n"),
  );
}
