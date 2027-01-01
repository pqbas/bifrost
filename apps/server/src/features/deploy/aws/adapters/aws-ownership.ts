import type { AWS_ADOPTABLE_TYPES } from "@bifrost/shared";
import type { NamedResource, OwnershipQuery, OwnershipReader } from "#server/features/deploy/adoption/domain/ports.js";
import { CloudCheckFailure } from "#server/features/deploy/check/domain/failures.js";
import { isRecord, records, text, type JsonRecord } from "#server/features/deploy/check/domain/json.js";
import { AWS_IMPORT_IDS } from "../domain/adoptable.js";
import { awsCalls, confirmAccount, type AwsCall } from "./aws-calls.js";

type AwsType = keyof typeof AWS_ADOPTABLE_TYPES;
type TagReader = (call: AwsCall, name: string) => Promise<JsonRecord | null>;

const fromList = (tags: unknown): JsonRecord => Object.fromEntries(records(tags).map((t) => [text(t.Key), t.Value]));

async function answerOf(call: AwsCall, args: readonly string[]): Promise<JsonRecord | null> {
  const answer = await call(args);
  if (answer !== null && !isRecord(answer)) throw new CloudCheckFailure("check_failed", { reason: "exit code 0" });
  return answer;
}

const TAG_READERS: Readonly<Record<AwsType, TagReader>> = {
  aws_iam_role: async (call, name) => {
    const found = await answerOf(call, ["iam", "list-role-tags", "--role-name", name, "--query", "{tags: Tags}"]);
    return found && fromList(found.tags);
  },
  aws_lambda_function: async (call, name) => {
    const found = await answerOf(call, ["lambda", "get-function", "--function-name", name, "--query", "{tags: Tags, tagsError: TagsError}"]);
    const tagsAreHidden = Boolean(found?.tagsError);
    if (tagsAreHidden) throw new CloudCheckFailure("access_denied");
    return found && (isRecord(found.tags) ? found.tags : {});
  },
  aws_dynamodb_table: async (call, name) => {
    const table = await answerOf(call, ["dynamodb", "describe-table", "--table-name", name, "--query", "{arn: Table.TableArn}"]);
    if (!table) return null;
    const found = await answerOf(call, ["dynamodb", "list-tags-of-resource", "--resource-arn", text(table.arn), "--query", "{tags: Tags}"]);
    return found && fromList(found.tags);
  },
};

const isAwsType = (type: string): type is AwsType => Object.hasOwn(TAG_READERS, type);

export class AwsOwnership implements OwnershipReader<"aws"> {
  constructor(private readonly binary: string) {}

  async readTags({ type, name, place }: OwnershipQuery<"aws">, signal: AbortSignal): Promise<JsonRecord | null> {
    if (!isAwsType(type)) throw new CloudCheckFailure("check_failed");
    const call = awsCalls(this.binary, place, signal);
    await confirmAccount(call, place);
    return TAG_READERS[type](call, name);
  }

  stateId({ type, name }: NamedResource): string {
    return isAwsType(type) ? AWS_IMPORT_IDS[type](name) : name;
  }
}
