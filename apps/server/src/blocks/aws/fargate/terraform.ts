import { CODE_DIR, DEFAULTS, fargateCpuMemory } from "@bifrost/shared";
import { codeFolder } from "../../../features/terraform/domain/code.js";
import { accessEnvironment, accessStatements } from "../../../features/terraform/domain/compute.js";
import { attr, block, bool, call, comment, list, num, obj, raw, str, type Item, type Value } from "../../../features/terraform/domain/hcl.js";
import { managedPolicy, roleResources } from "../../../features/terraform/domain/iam.js";
import type { NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import { DEFAULT_SUBNET_IDS, securityGroup, securityGroupId } from "../../../features/terraform/domain/network.js";
import { incoming, named, ref, resource, settings } from "../../../features/terraform/domain/topology.js";
import { isDefaultTarget } from "../alb/terraform.js";
import type { TerraformBehavior } from "../../model.js";
import { title } from "../../../features/terraform/domain/topology.js";

export const CONTAINER_NAME = "app";
const EXECUTION_POLICY = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy";

function containerDefinitions(t: Topology, svc: NamedNode): Value {
  const s = settings.fargate(svc);
  const env = accessEnvironment(t, svc).map(([name, value]) => obj([["name", str(name)], ["value", value]]));
  return call(
    "jsonencode",
    list([
      obj([
        ["name", str(CONTAINER_NAME)],
        ["image", str(s.image)],
        ["essential", bool(true)],
        ["portMappings", list([obj([["containerPort", num(s.containerPort)], ["protocol", str("tcp")]])])],
        ["environment", list(env)],
        [
          "logConfiguration",
          obj([
            ["logDriver", str("awslogs")],
            [
              "options",
              obj([
                ["awslogs-group", ref("aws_cloudwatch_log_group", svc, "name")],
                ["awslogs-region", raw("var.aws_region")],
                ["awslogs-stream-prefix", str(CONTAINER_NAME)],
              ]),
            ],
          ]),
        ],
      ]),
    ]),
  );
}

function resources(t: Topology, svc: NamedNode): Item[] {
  const s = settings.fargate(svc);
  const { cpu, memoryMb } = fargateCpuMemory(s.size);
  const targets = incoming(t, svc, "albTarget");
  const dependsOn = targets.map((c) => raw(isDefaultTarget(t, c) ? `aws_lb_listener.${c.from.tfName}` : `aws_lb_listener_rule.${c.tfName}`));
  return [
    resource("aws_ecs_cluster", svc, [attr("name", str(svc.awsName))]),
    resource("aws_cloudwatch_log_group", svc, [attr("name", str(`/ecs/${svc.awsName}`)), attr("retention_in_days", raw("var.log_retention_days"))]),
    ...roleResources(svc, `${svc.awsName}-execution`, "ecs-tasks.amazonaws.com", [], "_execution"),
    managedPolicy(svc, "_execution", "_execution", EXECUTION_POLICY),
    ...roleResources(svc, `${svc.awsName}-task`, "ecs-tasks.amazonaws.com", accessStatements(t, svc)),
    ...securityGroup(svc, true),
    comment(`Runs the image set in the block properties. Build it from ${CODE_DIR}/${codeFolder(t, svc).slug}/ and push it to a registry first.`),
    resource("aws_ecs_task_definition", svc, [
      attr("family", str(svc.awsName)),
      attr("requires_compatibilities", list([str("FARGATE")])),
      attr("network_mode", str("awsvpc")),
      attr("cpu", str(String(cpu))),
      attr("memory", str(String(memoryMb))),
      attr("execution_role_arn", ref("aws_iam_role", named(svc, "_execution"), "arn")),
      attr("task_role_arn", ref("aws_iam_role", svc, "arn")),
      block("runtime_platform", [], [attr("operating_system_family", str("LINUX")), attr("cpu_architecture", str("X86_64"))]),
      attr("container_definitions", containerDefinitions(t, svc)),
    ]),
    resource("aws_ecs_service", svc, [
      attr("name", str(svc.awsName)),
      attr("cluster", ref("aws_ecs_cluster", svc, "id")),
      attr("task_definition", ref("aws_ecs_task_definition", svc, "arn")),
      attr("desired_count", num(s.desiredCount)),
      attr("launch_type", str("FARGATE")),
      block("network_configuration", [], [
        attr("subnets", DEFAULT_SUBNET_IDS),
        attr("security_groups", list([securityGroupId(svc)])),
        attr("assign_public_ip", bool(true)),
      ]),
      ...targets.map((c) =>
        block("load_balancer", [], [
          attr("target_group_arn", ref("aws_lb_target_group", c, "arn")),
          attr("container_name", str(CONTAINER_NAME)),
          attr("container_port", num(s.containerPort)),
        ]),
      ),
      ...(dependsOn.length ? [attr("depends_on", list(dependsOn))] : []),
    ]),
  ];
}

function warnings(_t: Topology, svc: NamedNode): string[] {
  const s = settings.fargate(svc);
  if (s.image === DEFAULTS.fargate.image && s.containerPort !== DEFAULTS.fargate.containerPort)
    return [`${title(svc)}: the placeholder nginx image listens on port ${DEFAULTS.fargate.containerPort}, so port ${s.containerPort} fails health checks until you change the image.`];
  return [];
}

export const fargateTerraform: TerraformBehavior = {
  securityGroup: () => true,
  roleNoun: "task",
  needs: ["logRetention"],
  resources,
  warnings,
  outputs: (n) => [
    { suffix: "cluster_name", value: ref("aws_ecs_cluster", n, "name"), description: `ECS cluster of ${n.label}` },
    { suffix: "service_name", value: ref("aws_ecs_service", n, "name"), description: `ECS service of ${n.label}` },
  ],
};
