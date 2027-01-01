import { physicalNameOverride } from "@bifrost/shared";
import { attr, block, bool, list, raw, str, strList, type Item } from "#server/features/terraform/domain/hcl.js";
import { lambdaPermission, statement, statementIdOf } from "#server/features/terraform/domain/aws/iam.js";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { interp, outgoing, ref, resource, settings } from "#server/features/terraform/domain/topology.js";
import { AwsBlockTerraform, type AwsTerraformConnections, type AwsAccessGrant } from "../contract.js";
import type { Output } from "#server/blocks/contract/terraform.js";

export const BUCKET_PREFIX_MAX = 37;

class S3Terraform extends AwsBlockTerraform {
  override readonly connections: AwsTerraformConnections = {
    s3Notification: {
      resources: (_t, c) => [lambdaPermission(c, "s3.amazonaws.com", ref("aws_s3_bucket", c.from, "arn"))],
      summary: () => "ObjectCreated notification + invoke permission",
      shapes: (c) => [c.from],
    },
  };

  resources(t: Topology, bucket: NamedNode): Item[] {
    const s = settings.s3(bucket);
    const notified = outgoing(t, bucket, "s3Notification");
    const items: Item[] = [resource("aws_s3_bucket", bucket, [this.bucketName(bucket), attr("force_destroy", bool(true))])];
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

  outputs(n: NamedNode): Output[] {
    return [{ suffix: "bucket_name", value: ref("aws_s3_bucket", n, "bucket"), description: `Bucket name of ${n.label}` }];
  }

  override grant(to: NamedNode): AwsAccessGrant {
    return {
      statements: [
        statement(`ReadWriteObjectsIn${statementIdOf(to)}`, ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], [str(`${interp("aws_s3_bucket", to, "arn")}/*`)]),
        statement(`List${statementIdOf(to)}`, ["s3:ListBucket"], [ref("aws_s3_bucket", to, "arn")]),
      ],
      env: [[`${to.envPrefix}_BUCKET_NAME`, ref("aws_s3_bucket", to, "bucket")]],
      summary: "object read/write + bucket name env var",
    };
  }

  private bucketName(bucket: NamedNode): Item {
    if (physicalNameOverride(bucket.node.properties)) return attr("bucket", str(bucket.resourceName));
    return attr("bucket_prefix", raw(`format("%s-", trimsuffix(substr("${bucket.resourceName}", 0, ${BUCKET_PREFIX_MAX - 1}), "-"))`));
  }
}

export const s3Terraform = new S3Terraform();
