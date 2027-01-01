import { cloudOfKind, settingsOf } from "@bifrost/shared";
import { googleSide } from "../../../../blocks/google/side.js";
import { accessGrant } from "../access.js";
import { attr, block, comment, raw, str, type Item, type Value } from "../hcl.js";
import type { Chunk, Connection, NamedNode, Topology } from "../model.js";
import { invokerRole } from "./compute.js";
import type { GoogleRole } from "./model.js";
import { accountId, GCP_PROJECT, GCP_REGION } from "./names.js";
import { accountMember, googleData, googleResource } from "./resources.js";

const STORAGE_AGENT = "bifrost__storage_agent";
const STORAGE_AGENT_DATA = "google_storage_project_service_account";
const ALL_USERS: Value = str("allUsers");

interface Member {
  /** Terraform name of who receives the role. */
  name: string;
  value: Value;
}

interface Binding {
  type: string;
  name: string;
  body: Item[];
  nodeIds: string[];
  edgeIds: string[];
}

const roleName = (role: string): string => role.replace(/^roles\//, "").replace(/([a-z])([A-Z])/g, "$1_$2").replace(/[^A-Za-z0-9]+/g, "_").toLowerCase();

/** One additive binding. `wire` names it; a project role with no condition is named after its member instead, so wires that share it share the resource. */
export function bindingResource(member: Member, wire: string, { role, scope }: GoogleRole): Omit<Binding, "nodeIds" | "edgeIds"> {
  const tail = [attr("role", str(role)), attr("member", member.value)];
  switch (scope.on) {
    case "project": {
      const { condition } = scope;
      return {
        type: "google_project_iam_member",
        name: condition ? wire : `${member.name}__${roleName(role)}`,
        body: [
          attr("project", GCP_PROJECT),
          ...tail,
          ...(condition ? [block("condition", [], [attr("title", str(condition.title)), attr("expression", str(condition.expression))])] : []),
        ],
      };
    }
    case "bucket":
      return { type: "google_storage_bucket_iam_member", name: wire, body: [attr("bucket", scope.bucket), ...tail] };
    case "topic":
      return { type: "google_pubsub_topic_iam_member", name: wire, body: [attr("topic", scope.topic), ...tail] };
    case "service":
      return { type: "google_cloud_run_v2_service_iam_member", name: wire, body: [attr("name", scope.service), attr("location", GCP_REGION), ...tail] };
    case "secret":
      return { type: "google_secret_manager_secret_iam_member", name: wire, body: [attr("secret_id", scope.secret), ...tail] };
    case "repository":
      return { type: "google_artifact_registry_repository_iam_member", name: wire, body: [attr("repository", scope.repository), attr("location", GCP_REGION), ...tail] };
  }
}

const accountOf = (n: NamedNode): Member => ({ name: n.tfName, value: accountMember(n) });

export const hasServiceAccount = (t: Topology, n: NamedNode): boolean => googleSide(n.kind).terraform.serviceAccount(t, n);

export const serviceAccount = (t: Topology, n: NamedNode): Item =>
  googleResource("google_service_account", n.tfName, [attr("account_id", str(accountId(t, n))), attr("display_name", str(`Bifrost ${n.tfName}`))]);

const isPublic = (n: NamedNode): boolean =>
  n.kind === "cloudRun" || n.kind === "cloudFunctions" ? settingsOf(n.kind, n.node.properties).publicAccess : false;

const EVENT_RECEIVER: GoogleRole = { role: "roles/eventarc.eventReceiver", scope: { on: "project" } };
const AGENT_PUBLISHER: GoogleRole = { role: "roles/pubsub.publisher", scope: { on: "project" } };
const storageAgent: Member = { name: STORAGE_AGENT, value: raw(`data.${STORAGE_AGENT_DATA}.${STORAGE_AGENT}.member`) };

function rolesOf(c: Connection): Array<{ member: Member; wire: string; role: GoogleRole }> {
  switch (c.kind) {
    case "balancerBackend":
      return [{ member: { name: c.to.tfName, value: ALL_USERS }, wire: `${c.to.tfName}__public`, role: invokerRole(c.to) }];
    case "eventarcSource":
      return c.from.kind === "cloudStorage"
        ? [
            { member: accountOf(c.to), wire: c.tfName, role: EVENT_RECEIVER },
            { member: storageAgent, wire: c.tfName, role: AGENT_PUBLISHER },
          ]
        : [];
    default:
      return (accessGrant(c).roles ?? []).map((role) => ({ member: accountOf(c.from), wire: c.tfName, role }));
  }
}

/** Addresses of the bindings a trigger fed by Cloud Storage needs before it can be created. */
export const storageTriggerRoles = (eventarc: NamedNode): string[] => [
  `google_project_iam_member.${bindingResource(accountOf(eventarc), "", EVENT_RECEIVER).name}`,
  `google_project_iam_member.${bindingResource(storageAgent, "", AGENT_PUBLISHER).name}`,
];

/** Every role of the diagram, one resource per binding even when several wires need it. */
export function googleBindings(t: Topology, nodes: readonly NamedNode[]): Binding[] {
  const found = new Map<string, Binding>();
  const add = (member: Member, wire: string, role: GoogleRole, nodeIds: string[], edgeIds: string[]): void => {
    const next = bindingResource(member, wire, role);
    const key = `${next.type}.${next.name}`;
    const known = found.get(key);
    if (!known) found.set(key, { ...next, nodeIds, edgeIds });
    else {
      known.nodeIds = [...new Set([...known.nodeIds, ...nodeIds])];
      known.edgeIds = [...new Set([...known.edgeIds, ...edgeIds])];
    }
  };
  for (const n of nodes) if (isPublic(n)) add({ name: n.tfName, value: ALL_USERS }, `${n.tfName}__public`, invokerRole(n), [n.node.id], []);
  for (const c of t.connections) {
    if (cloudOfKind(c.from.kind) !== "gcp") continue;
    for (const { member, wire, role } of rolesOf(c)) add(member, wire, role, [c.from.node.id, c.to.node.id], c.edgeIds);
  }
  return [...found.values()];
}

export const usesProjectRoles = (bindings: readonly Pick<Binding, "type">[]): boolean => bindings.some((b) => b.type === "google_project_iam_member");

export function iamChunks(t: Topology, bindings: readonly Binding[]): Chunk[] {
  if (!bindings.length) return [];
  const agent = t.connections.some((c) => c.kind === "eventarcSource" && c.from.kind === "cloudStorage");
  const header: Item[] = [
    comment("One role per connection, on that resource only. Every binding is additive, so roles given outside Bifrost stay."),
    ...(agent ? [googleData(STORAGE_AGENT_DATA, STORAGE_AGENT)] : []),
  ];
  return [
    { items: header, nodeIds: [], edgeIds: [] },
    ...bindings.map((b) => ({ items: [googleResource(b.type, b.name, b.body)], nodeIds: b.nodeIds, edgeIds: b.edgeIds })),
  ];
}
