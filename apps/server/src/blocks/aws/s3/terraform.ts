import { physicalNameOverride } from "@bifrost/shared";
import { attr, block, bool, list, raw, str, strList, type Item } from "../../../features/terraform/domain/hcl.js";
import { lambdaPermission, statement } from "../../../features/terraform/domain/iam.js";
import type { NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import { interp, outgoing, ref, resource, settings } from "../../../features/terraform/domain/topology.js";
import type { ConnectionTerraform, TerraformBehavior } from "../../model.js";

export const BUCKET_PREFIX_MAX = 37;

function bucketName(bucket: NamedNode): Item {
  if (physicalNameOverride(bucket.node.properties)) return attr("bucket", str(bucket.awsName));
  return attr("bucket_prefix", raw(`format("%s-", trimsuffix(substr("${bucket.awsName}", 0, ${BUCKET_PREFIX_MAX - 1}), "-"))`));
}

function resources(t: Topology, bucket: NamedNode): Item[] {
  const s = settings.s3(bucket);
  const notified = outgoing(t, bucket, "s3Notification");
  const items: Item[] = [resource("aws_s3_bucket", bucket, [bucketName(bucket), attr("force_destroy", bool(true))])];
  if (s.versioning)
    items.push(
      resource("aws_s3_bucket_versioning", bucket, [
        attr("bucket", ref("aws_s3_bucket", bucket, "id")),
        block("versioning_configuration", [], [attr("status", str("Enabled"))]),
      ]),
    );
  if (notified.length)
    items.push(
      resource("aws_s3_bucket_notification", bucket, [
        attr("bucket", ref("aws_s3_bucket", bucket, "id")),
        ...notified.map((c) =>
          block("lambda_function", [], [attr("lambda_function_arn", ref("aws_lambda_function", c.to, "arn")), attr("events", strList(["s3:ObjectCreated:*"]))]),
        ),
        attr("depends_on", list(notified.map((c) => raw(`aws_lambda_permission.${c.tfName}`)))),
      ]),
    );
  return items;
}

const notification: ConnectionTerraform = {
  resources: (_t, c) => [lambdaPermission(c, "s3.amazonaws.com", ref("aws_s3_bucket", c.from, "arn"))],
  summary: () => "ObjectCreated notification + invoke permission",
  shapes: (c) => [c.from],
};

export const s3Terraform: TerraformBehavior = {
  connections: { s3Notification: notification },
  grant: (to) => ({
    statements: [
      statement(`ReadWriteObjectsIn${to.statementId}`, ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], [str(`${interp("aws_s3_bucket", to, "arn")}/*`)]),
      statement(`List${to.statementId}`, ["s3:ListBucket"], [ref("aws_s3_bucket", to, "arn")]),
    ],
    env: [[`${to.envPrefix}_BUCKET_NAME`, ref("aws_s3_bucket", to, "bucket")]],
    summary: "object read/write + bucket name env var",
  }),
  resources,
  outputs: (n) => [{ suffix: "bucket_name", value: ref("aws_s3_bucket", n, "bucket"), description: `Bucket name of ${n.label}` }],
};
