import { attr, bool, str, type Item } from "../../../features/terraform/domain/hcl.js";
import { lambdaPermission, statement } from "../../../features/terraform/domain/iam.js";
import type { NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import { ref, resource } from "../../../features/terraform/domain/topology.js";
import type { ConnectionTerraform, TerraformBehavior } from "../../model.js";

const resources = (_t: Topology, topic: NamedNode): Item[] => [resource("aws_sns_topic", topic, [attr("name", str(topic.awsName))])];

const subscription: ConnectionTerraform = {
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
};

export const snsTerraform: TerraformBehavior = {
  connections: { snsSubscription: subscription },
  grant: (to) => ({
    statements: [statement(`PublishTo${to.statementId}`, ["sns:Publish"], [ref("aws_sns_topic", to, "arn")])],
    env: [[`${to.envPrefix}_TOPIC_ARN`, ref("aws_sns_topic", to, "arn")]],
    summary: "sns:Publish + topic ARN env var",
  }),
  resources,
  outputs: (n) => [{ suffix: "topic_arn", value: ref("aws_sns_topic", n, "arn"), description: `Topic ARN of ${n.label}` }],
};
