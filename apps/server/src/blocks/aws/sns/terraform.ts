import { attr, bool, str, type Item } from "#server/features/terraform/domain/hcl.js";
import { lambdaPermission, statement, statementIdOf } from "#server/features/terraform/domain/aws/iam.js";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { ref, resource } from "#server/features/terraform/domain/topology.js";
import { AwsBlockTerraform, type AwsTerraformConnections, type AwsAccessGrant } from "../contract.js";
import type { Output } from "#server/blocks/contract/terraform.js";

class SnsTerraform extends AwsBlockTerraform {
  override readonly connections: AwsTerraformConnections = {
    snsSubscription: {
      resources: (_t, c) => {
        if (c.to.kind === "lambda")
          return [
            lambdaPermission(c, "sns.amazonaws.com", ref("aws_sns_topic", c.from, "arn")),
            resource("aws_sns_topic_subscription", c, [
              attr("topic_arn", ref("aws_sns_topic", c.from, "arn")),
              attr("protocol", str("lambda")),
              attr("endpoint", ref("aws_lambda_function", c.to, "arn")),
            ]),
          ];
        return [
          resource("aws_sns_topic_subscription", c, [
            attr("topic_arn", ref("aws_sns_topic", c.from, "arn")),
            attr("protocol", str("sqs")),
            attr("endpoint", ref("aws_sqs_queue", c.to, "arn")),
            attr("raw_message_delivery", bool(true)),
          ]),
        ];
      },
      summary: (c) => (c.to.kind === "lambda" ? "subscription + invoke permission" : "raw subscription + queue policy for the topic"),
      shapes: (c) => (c.to.kind === "sqs" ? [c.to] : []),
    },
  };

  resources(_t: Topology, topic: NamedNode): Item[] {
    return [resource("aws_sns_topic", topic, [attr("name", str(topic.resourceName))])];
  }

  outputs(n: NamedNode): Output[] {
    return [{ suffix: "topic_arn", value: ref("aws_sns_topic", n, "arn"), description: `Topic ARN of ${n.label}` }];
  }

  override grant(to: NamedNode): AwsAccessGrant {
    return {
      statements: [statement(`PublishTo${statementIdOf(to)}`, ["sns:Publish"], [ref("aws_sns_topic", to, "arn")])],
      env: [[`${to.envPrefix}_TOPIC_ARN`, ref("aws_sns_topic", to, "arn")]],
      summary: "sns:Publish + topic ARN env var",
    };
  }
}

export const snsTerraform = new SnsTerraform();
