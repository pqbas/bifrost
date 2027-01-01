import type { GcpTarget, TerraformFile } from "@bifrost/shared";
import { GOOGLE_PROJECT_ID_LABEL } from "#server/blocks/google/provider.js";
import type { CloudDrift } from "#server/features/deploy/check/adapters/terraform-drift.js";
import { expectedNames } from "#server/features/deploy/check/domain/generated-names.js";
import { isRecord, records, text, type JsonRecord } from "#server/features/deploy/check/domain/json.js";
import type { CloudFindings, ExpectedResource, FoundOrphan, TrackedResource } from "#server/features/deploy/check/domain/model.js";
import type { CheckInput, CloudReader } from "#server/features/deploy/check/domain/ports.js";
import { googleTerraformFailure, isApiDisabled } from "../domain/check-failure.js";
import type { GoogleAccounts } from "../domain/ports.js";
import { isServiceDisabled, type Fetch } from "./gcloud-cli.js";
import { ensureAnswered, GoogleCalls } from "./google-calls.js";
import { GOOGLE_KINDS, withoutProject, type GoogleKind } from "./google-kinds.js";

const MADE_BY_ANOTHER_SERVICE = "goog-managed-by";

type ListAll = (url: string, items: string) => Promise<JsonRecord[]>;

const idOf = (item: JsonRecord): string => text(item.selfLink).includes("/compute/") ? text(item.selfLink) : text(item.name);
const isBeingDeleted = (item: JsonRecord): boolean => item.state === "DELETING" || Boolean(item.deleteTime);

function belongsTo(projectId: string, { labels }: JsonRecord): boolean {
  return isRecord(labels) && labels["managed-by"] === "bifrost" && labels[GOOGLE_PROJECT_ID_LABEL] === projectId && !(MADE_BY_ANOTHER_SERVICE in labels);
}

export class GoogleReader implements CloudReader<"gcp"> {
  private readonly calls: GoogleCalls;

  constructor(
    binary: string,
    accounts: GoogleAccounts,
    private readonly drift: CloudDrift,
    fetch?: Fetch,
  ) {
    this.calls = new GoogleCalls(binary, accounts, fetch);
  }

  async check({ place, ...input }: CheckInput<"gcp">, signal: AbortSignal): Promise<CloudFindings> {
    const token = await this.calls.signIn(place);
    signal.throwIfAborted();
    const found = await this.drift.find({ ...input, cloud: "gcp", targets: { aws: null, gcp: place }, failure: googleTerraformFailure, isApiDisabled }, signal);
    const list = this.listsWith(token, place, signal);
    const orphans = await Promise.all(GOOGLE_KINDS.map((kind) => this.orphansOf(kind, place, input.projectId, input.tracked, list)));
    return { ...found, orphans: orphans.flat() };
  }

  expected(files: readonly TerraformFile[], { project, region }: GcpTarget): ExpectedResource[] {
    return expectedNames("gcp", files, { gcp_project: project, gcp_region: region });
  }

  private async orphansOf({ type, items, url, children }: GoogleKind, place: GcpTarget, projectId: string, tracked: readonly TrackedResource[], list: ListAll): Promise<FoundOrphan[]> {
    const existing = await list(url(place), items);
    const nested = children ? (await Promise.all(existing.map((parent) => list(children.url(text(parent.name)), children.items)))).flat() : [];
    const outside = (kind: string, found: readonly JsonRecord[]): FoundOrphan[] => {
      const inState = new Set(tracked.filter((r) => r.type === kind).flatMap((r) => r.ids.map(withoutProject)));
      return found
        .filter((item) => belongsTo(projectId, item) && !isBeingDeleted(item) && !inState.has(withoutProject(idOf(item))))
        .map((item) => ({ type: kind, name: text(item.name).split("/").at(-1) ?? "", id: idOf(item) }));
    };
    return [...outside(type, existing), ...(children ? outside(children.type, nested) : [])];
  }

  private listsWith(token: string, place: GcpTarget, signal: AbortSignal): ListAll {
    return async (url, items) => {
      const found: JsonRecord[] = [];
      let pageToken = "";
      do {
        const page = new URL(url);
        if (pageToken) page.searchParams.set("pageToken", pageToken);
        const answer = await this.calls.get(page.href, token, place, signal);
        if (answer.status === 404 || isServiceDisabled(answer)) return found;
        const body = ensureAnswered(answer);
        found.push(...records(body[items]));
        pageToken = text(body.nextPageToken);
      } while (pageToken);
      return found;
    };
  }
}
