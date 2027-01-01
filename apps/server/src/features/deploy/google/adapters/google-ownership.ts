import type { GcpTarget, GOOGLE_ADOPTABLE_TYPES } from "@bifrost/shared";
import type { NamedResource, OwnershipQuery, OwnershipReader } from "#server/features/deploy/adoption/domain/ports.js";
import { CloudCheckFailure } from "#server/features/deploy/check/domain/failures.js";
import { isRecord, type JsonRecord } from "#server/features/deploy/check/domain/json.js";
import { GOOGLE_IMPORT_IDS } from "../domain/adoptable.js";
import type { GoogleAccounts } from "../domain/ports.js";
import { isServiceDisabled, type Fetch } from "./gcloud-cli.js";
import { ensureAnswered, GoogleCalls } from "./google-calls.js";

type GoogleType = keyof typeof GOOGLE_ADOPTABLE_TYPES;

const inUrl = encodeURIComponent;

const URLS: Readonly<Record<GoogleType, (name: string, place: GcpTarget) => string>> = {
  google_api_gateway_api: (name, { project }) => `https://apigateway.googleapis.com/v1/projects/${inUrl(project)}/locations/global/apis/${inUrl(name)}`,
};

const isGoogleType = (type: string): type is GoogleType => Object.hasOwn(URLS, type);

export class GoogleOwnership implements OwnershipReader<"gcp"> {
  private readonly calls: GoogleCalls;

  constructor(binary: string, accounts: GoogleAccounts, fetch?: Fetch) {
    this.calls = new GoogleCalls(binary, accounts, fetch);
  }

  async readTags({ type, name, place }: OwnershipQuery<"gcp">, signal: AbortSignal): Promise<JsonRecord | null> {
    if (!isGoogleType(type)) throw new CloudCheckFailure("check_failed");
    const token = await this.calls.signIn(place);
    signal.throwIfAborted();
    const answer = await this.calls.get(URLS[type](name, place), token, place, signal);
    if (answer.status === 404 || isServiceDisabled(answer)) return null;
    const { labels } = ensureAnswered(answer);
    return isRecord(labels) ? labels : {};
  }

  stateId({ type, name }: NamedResource, place: GcpTarget): string {
    return isGoogleType(type) ? GOOGLE_IMPORT_IDS[type](name, place) : name;
  }
}
