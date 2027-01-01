import { attr, block, call, lit, obj, list, str, type Item } from "#server/features/terraform/domain/hcl.js";
import { lambdaPermission, roleResources, statement, statementIdOf } from "#server/features/terraform/domain/aws/iam.js";
import type { Connection, NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { fittedName } from "#server/features/terraform/domain/aws/resources.js";
import { outgoing, ref, resource, settings, title } from "#server/features/terraform/domain/topology.js";
import { AwsBlockTerraform, type AwsTerraformConnections, type AwsAccessGrant } from "../contract.js";
import type { Output } from "#server/blocks/contract/terraform.js";

export const RULE_NAME_MAX = 64;

class EventbridgeTerraform extends AwsBlockTerraform {
  override readonly connections: AwsTerraformConnections = {
    eventTarget: {
      resources: (_t, c) => this.eventTarget(c),
      summary: (c) =>
        c.to.kind === "lambda" ? "rule target + invoke permission" : c.to.kind === "sqs" ? "rule target + queue policy for the rule" : "rule target + role to start executions",
      shapes: (c) => (c.to.kind === "sqs" ? [c.to] : []),
    },
  };

  resources(_t: Topology, bus: NamedNode): Item[] {
    const s = settings.eventbridge(bus);
    return [
      resource("aws_cloudwatch_event_bus", bus, [attr("name", str(bus.resourceName))]),
      resource("aws_cloudwatch_event_rule", bus, [
        attr("name", fittedName(bus, RULE_NAME_MAX)),
        attr("event_bus_name", ref("aws_cloudwatch_event_bus", bus, "name")),
        attr("event_pattern", call("jsonencode", obj([["source", list([lit(s.eventSource)])]]))),
      ]),
    ];
  }

  outputs(n: NamedNode): Output[] {
    return [{ suffix: "bus_name", value: ref("aws_cloudwatch_event_bus", n, "name"), description: `Event bus of ${n.label} (rule matches source "${settings.eventbridge(n).eventSource}")` }];
  }

  override warnings(t: Topology, bus: NamedNode): string[] {
    if (outgoing(t, bus).length) return [];
    return [`${title(bus)}: the rule has no targets yet, so matching events go nowhere. Draw an arrow to a Lambda, SQS queue or Step Functions.`];
  }

  override grant(to: NamedNode): AwsAccessGrant {
    return {
      statements: [statement(`PutEventsOn${statementIdOf(to)}`, ["events:PutEvents"], [ref("aws_cloudwatch_event_bus", to, "arn")])],
      env: [[`${to.envPrefix}_EVENT_BUS_NAME`, ref("aws_cloudwatch_event_bus", to, "name")]],
      summary: "events:PutEvents + bus name env var",
    };
  }

  private eventTarget(c: Connection): Item[] {
    const base = [attr("rule", ref("aws_cloudwatch_event_rule", c.from, "name")), attr("event_bus_name", ref("aws_cloudwatch_event_bus", c.from, "name"))];
    const targetId = attr("target_id", str(c.to.tfName));
    if (c.to.kind === "lambda")
      return [
        lambdaPermission(c, "events.amazonaws.com", ref("aws_cloudwatch_event_rule", c.from, "arn")),
        resource("aws_cloudwatch_event_target", c, [...base, targetId, attr("arn", ref("aws_lambda_function", c.to, "arn"))]),
      ];
    if (c.to.kind === "sqs")
      return [
        resource("aws_cloudwatch_event_target", c, [
          ...base,
          targetId,
          attr("arn", ref("aws_sqs_queue", c.to, "arn")),
          ...(settings.sqs(c.to).fifo ? [block("sqs_target", [], [attr("message_group_id", str(c.from.tfName))])] : []),
        ]),
      ];
    return [
      ...roleResources(c, `${c.from.resourceName}-to-${c.to.tfName.replace(/_/g, "-")}`, "events.amazonaws.com", [
        statement(`Start${statementIdOf(c.to)}`, ["states:StartExecution"], [ref("aws_sfn_state_machine", c.to, "arn")]),
      ]),
      resource("aws_cloudwatch_event_target", c, [
        ...base,
        targetId,
        attr("arn", ref("aws_sfn_state_machine", c.to, "arn")),
        attr("role_arn", ref("aws_iam_role", c, "arn")),
      ]),
    ];
  }
}

export const eventbridgeTerraform = new EventbridgeTerraform();
