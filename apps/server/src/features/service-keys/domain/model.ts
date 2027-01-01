import {
  BLOCKS,
  blockLabel,
  EXTERNAL_SERVICES,
  externalServiceKeyLabel,
  settingsOf,
  SERVICE_KEY_MAX,
  type Diagram,
  type DiagramNode,
  type ExternalServiceId,
  type SaveServiceKeyRequest,
  type TerraformWarning,
} from "@bifrost/shared";
import { InvalidInput } from "../../../shared/errors.js";

export interface KeyOwner {
  nodeId: string;
  service: ExternalServiceId;
}

export interface KeyRef extends KeyOwner {
  projectId: string;
}

export type StaleKey = (key: KeyOwner) => boolean;

export interface ServiceKeyStore {
  has(ref: KeyRef): Promise<boolean>;
  read(ref: KeyRef): Promise<string | null>;
  write(ref: KeyRef, value: string): Promise<void>;
  prune(projectId: string, stale: StaleKey): Promise<void>;
  forget(projectId: string): Promise<void>;
  savedValues(): readonly string[];
}

const REF_PART = /^[A-Za-z0-9_-]{1,80}$/;

export function checkProjectId(projectId: string): string {
  if (!REF_PART.test(projectId)) throw new InvalidInput("invalid project id");
  return projectId;
}

export function checkRef(ref: KeyRef): KeyRef {
  checkProjectId(ref.projectId);
  if (!REF_PART.test(ref.nodeId)) throw new InvalidInput("invalid block id");
  return ref;
}

export function parseKeyValue(raw: unknown): string {
  if (typeof raw !== "string") throw new InvalidInput("value must be a string");
  const value = raw.trim();
  if (!value) throw new InvalidInput("Paste the key. It can't be empty.");
  if (value.length > SERVICE_KEY_MAX) throw new InvalidInput(`The key allows up to ${SERVICE_KEY_MAX} characters.`);
  if (!/^[\x20-\x7e]+$/.test(value)) throw new InvalidInput("The key can only have printable ASCII characters, without line breaks.");
  return value;
}

export function parseSaveKeyBody(input: unknown): SaveServiceKeyRequest {
  const body = typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
  const service = EXTERNAL_SERVICES.find((s) => s === body.service);
  if (!service) throw new InvalidInput(`service must be one of ${EXTERNAL_SERVICES.join(", ")}`);
  return { service, value: parseKeyValue(body.value) };
}

export const externalServices = (diagram: Pick<Diagram, "nodes">): DiagramNode[] => diagram.nodes.filter((n) => n.kind === "externalService");

const serviceOf = (node: DiagramNode): ExternalServiceId => settingsOf("externalService", node.properties).service;

export const keyRefOf = (projectId: string, node: DiagramNode): KeyRef => checkRef({ projectId, nodeId: node.id, service: serviceOf(node) });

const servicesOf = (diagram: Pick<Diagram, "nodes">): Map<string, ExternalServiceId> => new Map(externalServices(diagram).map((n) => [n.id, serviceOf(n)]));

export function staleAfter(before: Pick<Diagram, "nodes">, after: Pick<Diagram, "nodes">): StaleKey | null {
  const now = servicesOf(after);
  const changed = new Set([...servicesOf(before)].filter(([id, service]) => now.get(id) !== service).map(([id]) => id));
  return changed.size ? (key) => changed.has(key.nodeId) && now.get(key.nodeId) !== key.service : null;
}

export function keyLabelOf(node: DiagramNode): string {
  return externalServiceKeyLabel(settingsOf("externalService", node.properties));
}

export const missingKeyMessage = (node: DiagramNode): string =>
  `Add the ${keyLabelOf(node)}: open ${BLOCKS[node.kind].label} "${blockLabel(node)}" and save the key to deploy.`;

export function missingKeyWarnings(diagram: Pick<Diagram, "nodes">, saved: ReadonlySet<string>): TerraformWarning[] {
  return externalServices(diagram)
    .filter((n) => !saved.has(n.id))
    .map((n) => ({ message: missingKeyMessage(n), nodeIds: [n.id], edgeIds: [], blocksDeploy: true }));
}
