import { CLOUD_IDS, isCloudProvider, type CloudCheckCode, type CloudCheckError, type SyncIssue } from "@bifrost/shared";
import { storedGcpIdentity } from "#server/features/deploy/google/domain/target.js";
import { isRecord, records, strings, text, type JsonRecord } from "./json.js";
import type { CloudRecord, DeclaredResource, FoundIssue, SavedCheck, SavedCloudCheck, SavedTracked } from "./model.js";

const CODES: Readonly<Record<CloudCheckCode, true>> = { tool_missing: true, login_required: true, wrong_account: true, access_denied: true, no_answer: true, check_failed: true };
const ISSUES: Readonly<Record<SyncIssue, true>> = { missing: true, outside_state: true, differs: true, partial: true };

const isCode = (v: unknown): v is CloudCheckCode => typeof v === "string" && Object.hasOwn(CODES, v);
const isIssue = (v: unknown): v is SyncIssue => typeof v === "string" && Object.hasOwn(ISSUES, v);
const isTime = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v));
const isTimeOrNull = (v: unknown): v is string | null => v === null || isTime(v);

const isResource = (r: JsonRecord): boolean => typeof r.address === "string" && typeof r.type === "string" && Array.isArray(r.nodeIds);
const trackedOf = (r: JsonRecord): SavedTracked => ({ address: text(r.address), type: text(r.type), nodeIds: strings(r.nodeIds) });

function allOrNull<T>(raw: unknown, parse: (entry: JsonRecord) => T | null): T[] | null {
  if (!Array.isArray(raw)) return null;
  const parsed = records(raw).map(parse).filter((entry): entry is Awaited<T> & T => entry !== null);
  return parsed.length === raw.length ? parsed : null;
}

export function parseCloudRecord(raw: unknown): CloudRecord | null {
  if (!isRecord(raw) || !isRecord(raw.clouds)) return null;
  const declared = allOrNull<DeclaredResource>(raw.declared, (r) => (isResource(r) ? { ...trackedOf(r), sets: strings(r.sets) } : null));
  if (!declared) return null;
  const clouds: CloudRecord["clouds"] = {};
  const { aws, gcp } = raw.clouds;
  if (aws !== undefined) {
    if (!isRecord(aws) || typeof aws.account !== "string" || typeof aws.region !== "string") return null;
    clouds.aws = { account: aws.account, region: aws.region };
  }
  if (gcp !== undefined) {
    const place = storedGcpIdentity(gcp);
    if (!place) return null;
    clouds.gcp = place;
  }
  return { clouds, declared };
}

function errorOf(raw: unknown): CloudCheckError | null | undefined {
  if (raw === null) return null;
  return isRecord(raw) && isCode(raw.code) && typeof raw.message === "string" ? { code: raw.code, message: raw.message } : undefined;
}

function issueOf(raw: JsonRecord): FoundIssue | null {
  const { cloud, issue } = raw;
  return isResource(raw) && isCloudProvider(cloud) && isIssue(issue) ? { ...trackedOf(raw), cloud, issue } : null;
}

function cloudCheckOf(raw: unknown): SavedCloudCheck | null {
  if (!isRecord(raw) || !isTimeOrNull(raw.checkedAt) || !isTime(raw.attemptedAt)) return null;
  const error = errorOf(raw.error);
  const tracked = allOrNull<SavedTracked>(raw.tracked, (r) => (isResource(r) ? trackedOf(r) : null));
  const issues = allOrNull<FoundIssue>(raw.issues, issueOf);
  if (error === undefined || !tracked || !issues) return null;
  return { checkedAt: raw.checkedAt, attemptedAt: raw.attemptedAt, error, tracked, issues };
}

export function parseSavedCheck(raw: unknown): SavedCheck | null {
  if (!isRecord(raw) || !isTimeOrNull(raw.checkedAt) || !isRecord(raw.clouds)) return null;
  const clouds: SavedCheck["clouds"] = {};
  for (const cloud of CLOUD_IDS) {
    if (raw.clouds[cloud] === undefined) continue;
    const found = cloudCheckOf(raw.clouds[cloud]);
    if (!found) return null;
    clouds[cloud] = found;
  }
  return { checkedAt: raw.checkedAt, clouds };
}
