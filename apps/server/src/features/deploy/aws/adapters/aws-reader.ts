import { projectSlug, type TerraformFile } from "@bifrost/shared";
import { AWS_PROJECT_ID_TAG } from "#server/blocks/aws/provider.js";
import type { CloudDrift } from "#server/features/deploy/check/adapters/terraform-drift.js";
import { expectedNames } from "#server/features/deploy/check/domain/generated-names.js";
import { isRecord, records, strings, text, type JsonRecord } from "#server/features/deploy/check/domain/json.js";
import type { CloudFindings, ExpectedResource, FoundOrphan } from "#server/features/deploy/check/domain/model.js";
import type { CheckInput, CloudReader } from "#server/features/deploy/check/domain/ports.js";
import { awsCheckFailure } from "../domain/check-failure.js";
import { awsCalls, confirmAccount, type AwsCall, type AwsPlace } from "./aws-calls.js";
import { AWS_KINDS, isGone, type AwsKind } from "./aws-kinds.js";

const AT_ONCE = 6;

interface IamList {
  type: string;
  list: string;
  items: string;
  nameField: string;
  tags: string;
  nameOption: string;
}

const IAM_LISTS: readonly IamList[] = [
  { type: "aws_iam_role", list: "list-roles", items: "Roles", nameField: "RoleName", tags: "list-role-tags", nameOption: "--role-name" },
  { type: "aws_iam_instance_profile", list: "list-instance-profiles", items: "InstanceProfiles", nameField: "InstanceProfileName", tags: "list-instance-profile-tags", nameOption: "--instance-profile-name" },
];

async function inGroups<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let start = 0; start < items.length; start += AT_ONCE) results.push(...(await Promise.all(items.slice(start, start + AT_ONCE).map(work))));
  return results;
}

function kindOf(arn: string): { kind: AwsKind; parts: string[] } | null {
  for (const kind of AWS_KINDS) {
    const found = kind.arn.exec(arn);
    if (found) return { kind, parts: found.slice(1) };
  }
  return null;
}

const hasTag = (tags: readonly JsonRecord[], key: string, value: string): boolean => tags.some((t) => t.Key === key && t.Value === value);

export class AwsReader implements CloudReader<"aws"> {
  constructor(
    private readonly binary: string,
    private readonly drift: CloudDrift,
  ) {}

  async check({ place, ...input }: CheckInput<"aws">, signal: AbortSignal): Promise<CloudFindings> {
    const call = awsCalls(this.binary, place, signal);
    await confirmAccount(call, place);
    const { profile, region } = place;
    const found = await this.drift.find({ ...input, cloud: "aws", targets: { aws: { profile, region }, gcp: null }, failure: awsCheckFailure }, signal);
    const inState = new Set(input.tracked.flatMap((r) => r.ids.map((id) => id.replace(/:\*$/, ""))));
    const tagged = await this.tagged(call, input.projectId, inState);
    const iam = await this.iam(call, input.projectId, projectSlug(input.projectName), inState);
    return { ...found, orphans: [...tagged, ...iam] };
  }

  expected(files: readonly TerraformFile[], { region }: AwsPlace): ExpectedResource[] {
    return expectedNames("aws", files, { aws_region: region });
  }

  private async tagged(call: AwsCall, projectId: string, inState: ReadonlySet<string>): Promise<FoundOrphan[]> {
    const listed = await call([
      "resourcegroupstaggingapi",
      "get-resources",
      "--tag-filters",
      "Key=ManagedBy,Values=bifrost",
      `Key=${AWS_PROJECT_ID_TAG},Values=${projectId}`,
      "--query",
      "ResourceTagMappingList[].ResourceARN",
    ]);
    const outside = [...new Set(strings(listed))].filter((arn) => !inState.has(arn.replace(/:\*$/, "")));
    return (await inGroups(outside, (arn) => this.confirm(call, arn))).flat();
  }

  private async confirm(call: AwsCall, arn: string): Promise<FoundOrphan[]> {
    const known = kindOf(arn);
    if (!known) return [];
    const { kind, parts } = known;
    const answer = await call(kind.read(parts, arn));
    if (!isRecord(answer) || isGone(text(answer.state)) || answer.deletedAt) return [];
    const type = answer.egress === true ? "aws_vpc_security_group_egress_rule" : kind.type;
    return [{ type, name: text(answer.name) || (parts.at(-1) ?? ""), id: arn }];
  }

  private async iam(call: AwsCall, projectId: string, slug: string, inState: ReadonlySet<string>): Promise<FoundOrphan[]> {
    const found = await Promise.all(
      IAM_LISTS.map(async ({ type, list, items, nameField, tags, nameOption }) => {
        const listed = records(await call(["iam", list, "--query", `${items}[?starts_with(${nameField}, '${slug}')].{name: ${nameField}, arn: Arn}`]));
        const outside = listed.filter((r) => !inState.has(text(r.arn)));
        const owned = await inGroups(outside, async ({ name, arn }) => {
          const own = records(await call(["iam", tags, nameOption, text(name), "--query", "Tags"]));
          return hasTag(own, "ManagedBy", "bifrost") && hasTag(own, AWS_PROJECT_ID_TAG, projectId) ? [{ type, name: text(name), id: text(arn) }] : [];
        });
        return owned.flat();
      }),
    );
    return found.flat();
  }
}
