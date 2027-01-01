import type { BlockKind } from "../../blocks.js";
import type { AwsWiring } from "../../blocks/aws/contract.js";
import { AWS_BLOCKS, type AwsKind } from "../../blocks/aws/index.js";
import { receiverOnlyReason } from "../../blocks/aws/receivers.js";
import type { RefusalReason } from "../refusal.js";
import { isCompute } from "./compute.js";

type OwnReasons = Pick<AwsWiring<never>, "targets" | "receiveReason" | "sendReason">;

const NO_REASONS: OwnReasons = { targets: {} };

const isAws = (kind: BlockKind): kind is AwsKind => Object.hasOwn(AWS_BLOCKS, kind);

const reasonsOf = (kind: BlockKind): OwnReasons => (isAws(kind) ? AWS_BLOCKS[kind].wiring : NO_REASONS);

export const awsRefusal: RefusalReason = (from, to, rules) => {
  const reason = reasonsOf(to).receiveReason ?? reasonsOf(from).sendReason;
  if (reason) return reason;
  if (!rules.belongsToCloud(from)) return receiverOnlyReason(rules.labelOf(from));
  if (isCompute(from) && isCompute(to)) return `To call ${rules.labelOf(to)}, put a Load Balancer in front.`;
  return "This connection has no AWS equivalent yet.";
};
