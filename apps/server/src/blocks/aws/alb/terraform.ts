import { attr, block, bool, list, num, raw, str, strList, type Item } from "../../../features/terraform/domain/hcl.js";
import type { Connection, NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import { lambdaPermission } from "../../../features/terraform/domain/iam.js";
import { DEFAULT_SUBNET_IDS, DEFAULT_VPC_ID, ingressFromGroup, ingressFromInternet, securityGroup, securityGroupId } from "../../../features/terraform/domain/network.js";
import { fittedName, outgoing, ref, resource, settings, tags } from "../../../features/terraform/domain/topology.js";
import type { ConnectionTerraform, TerraformBehavior } from "../../model.js";

export const ALB_NAME_MAX = 32;
export const ALB_RULE_BASE_PRIORITY = 100;

export const albTargets = (t: Topology, alb: NamedNode): Connection[] => outgoing(t, alb, "albTarget");
export const isDefaultTarget = (t: Topology, c: Connection): boolean => albTargets(t, c.from)[0] === c;
export const targetPath = (c: Connection): string => `/${c.to.tfName.replace(/_/g, "-")}`;

function defaultAction(t: Topology, alb: NamedNode): Item {
  const first = albTargets(t, alb)[0];
  if (first) return block("default_action", [], [attr("type", str("forward")), attr("target_group_arn", ref("aws_lb_target_group", first, "arn"))]);
  return block("default_action", [], [
    attr("type", str("fixed-response")),
    block("fixed_response", [], [attr("content_type", str("text/plain")), attr("message_body", str("ok")), attr("status_code", str("200"))]),
  ]);
}

function resources(t: Topology, alb: NamedNode): Item[] {
  const s = settings.alb(alb);
  return [
    ...securityGroup(alb, true),
    ingressFromInternet(alb, s.listenerPort, "HTTP from the internet"),
    resource("aws_lb", alb, [
      attr("name", fittedName(alb, ALB_NAME_MAX)),
      attr("load_balancer_type", str("application")),
      attr("internal", bool(false)),
      attr("subnets", DEFAULT_SUBNET_IDS),
      attr("security_groups", list([securityGroupId(alb)])),
      attr("enable_deletion_protection", bool(false)),
      tags(alb.awsName),
    ]),
    resource("aws_lb_listener", alb, [
      attr("load_balancer_arn", ref("aws_lb", alb, "arn")),
      attr("port", num(s.listenerPort)),
      attr("protocol", str("HTTP")),
      defaultAction(t, alb),
    ]),
  ];
}

export const albUrl = (alb: NamedNode): string => {
  const port = settings.alb(alb).listenerPort;
  return `http://\${aws_lb.${alb.tfName}.dns_name}${port === 80 ? "" : `:${port}`}`;
};

function albTarget(t: Topology, c: Connection): Item[] {
  const alb = settings.alb(c.from);
  const target = c.to;
  const port = target.kind === "ec2" ? settings.ec2(target).appPort : target.kind === "fargate" ? settings.fargate(target).containerPort : undefined;
  const group: Item[] =
    port === undefined
      ? [attr("target_type", str("lambda"))]
      : [
          attr("target_type", str(target.kind === "ec2" ? "instance" : "ip")),
          attr("port", num(port)),
          attr("protocol", str("HTTP")),
          attr("vpc_id", DEFAULT_VPC_ID),
          attr("deregistration_delay", num(10)),
          block("health_check", [], [attr("path", str(alb.healthCheckPath)), attr("matcher", str("200-399"))]),
        ];
  const items: Item[] = [resource("aws_lb_target_group", c, group)];
  if (!isDefaultTarget(t, c)) {
    const path = targetPath(c);
    items.push(
      resource("aws_lb_listener_rule", c, [
        attr("listener_arn", ref("aws_lb_listener", c.from, "arn")),
        attr("priority", num(ALB_RULE_BASE_PRIORITY + albTargets(t, c.from).indexOf(c))),
        block("action", [], [attr("type", str("forward")), attr("target_group_arn", ref("aws_lb_target_group", c, "arn"))]),
        block("condition", [], [block("path_pattern", [], [attr("values", strList([path, `${path}/*`]))])]),
      ]),
    );
  }
  if (port !== undefined) items.push(ingressFromGroup(c, target, c.from, port, `HTTP from load balancer ${c.from.tfName}`));
  if (target.kind === "ec2")
    items.push(
      resource("aws_lb_target_group_attachment", c, [
        attr("target_group_arn", ref("aws_lb_target_group", c, "arn")),
        attr("target_id", ref("aws_instance", target, "id")),
        attr("port", num(port ?? 80)),
      ]),
    );
  if (target.kind === "lambda")
    items.push(
      lambdaPermission(c, "elasticloadbalancing.amazonaws.com", ref("aws_lb_target_group", c, "arn")),
      resource("aws_lb_target_group_attachment", c, [
        attr("target_group_arn", ref("aws_lb_target_group", c, "arn")),
        attr("target_id", ref("aws_lambda_function", target, "arn")),
        attr("depends_on", list([raw(`aws_lambda_permission.${c.tfName}`)])),
      ]),
    );
  return items;
}

const target: ConnectionTerraform = {
  resources: albTarget,
  summary: () => "target group + listener routing + access from the load balancer",
  shapes: (c) => (c.to.kind === "fargate" ? [c.from, c.to] : [c.from]),
};

export const albTerraform: TerraformBehavior = {
  securityGroup: () => true,
  connections: { albTarget: target },
  resources,
  outputs: (n) => [{ suffix: "url", value: str(albUrl(n)), description: `HTTP URL of ${n.label}` }],
};
