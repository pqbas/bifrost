import { CODE_DIR, EC2_USER_DATA_FILE, isArmInstanceType } from "@bifrost/shared";
import { codeFolder, codePathValue, missingFile } from "../../../features/terraform/domain/code.js";
import { accessEnvironment, accessStatements } from "../../../features/terraform/domain/compute.js";
import { attr, block, bool, call, comment, list, raw, str, type Item, type Value } from "../../../features/terraform/domain/hcl.js";
import { managedPolicy, roleResources } from "../../../features/terraform/domain/iam.js";
import type { NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import { ingressFromInternet, securityGroup, securityGroupId, subnetsInZonesOffering } from "../../../features/terraform/domain/network.js";
import { ref, resource, settings, tags } from "../../../features/terraform/domain/topology.js";
import type { TerraformBehavior } from "../../model.js";
import { title } from "../../../features/terraform/domain/topology.js";

const SSM_CORE_POLICY = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore";
export const ENV_FILE = "/etc/bifrost/app.env";

const amiParameter = (instanceType: string): string =>
  `/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-${isArmInstanceType(instanceType) ? "arm64" : "x86_64"}`;

function envLine([key, value]: [string, Value]): string {
  if (value.k === "raw") return `${key}=\${${value.v}}`;
  if (value.k === "str") return `${key}=${value.v}`;
  throw new Error(`unsupported env value for ${key}`);
}

export function userDataPreamble(env: Array<[string, Value]>): string {
  return ["#!/bin/bash", "set -euo pipefail", "mkdir -p /etc/bifrost /opt/app", `cat > ${ENV_FILE} <<'ENV'`, ...env.map(envLine), "ENV", ""].join("\n");
}

export function placeholderAppScript(port: number): string {
  return [
    "echo 'ok' > /opt/app/index.html",
    "cat > /etc/systemd/system/app.service <<'UNIT'",
    "[Unit]",
    "Description=App",
    "After=network-online.target",
    "[Service]",
    `EnvironmentFile=${ENV_FILE}`,
    "WorkingDirectory=/opt/app",
    `ExecStart=/usr/bin/python3 -m http.server ${port}`,
    "Restart=always",
    "[Install]",
    "WantedBy=multi-user.target",
    "UNIT",
    "systemctl daemon-reload",
    "systemctl enable --now app.service",
  ].join("\n");
}

const userData = (t: Topology, vm: NamedNode): Value =>
  call("join", str("\n"), list([str(userDataPreamble(accessEnvironment(t, vm))), call("file", codePathValue(t, vm, EC2_USER_DATA_FILE))]));

function resources(t: Topology, vm: NamedNode): Item[] {
  const s = settings.ec2(vm);
  const statements = accessStatements(t, vm);
  return [
    block("data", ["aws_ssm_parameter", `${vm.tfName}_ami`], [attr("name", str(amiParameter(s.instanceType)))]),
    ...subnetsInZonesOffering(vm.tfName, s.instanceType),
    ...roleResources(vm, vm.awsName, "ec2.amazonaws.com", statements),
    managedPolicy(vm, "_ssm", "", SSM_CORE_POLICY),
    resource("aws_iam_instance_profile", vm, [attr("name", str(vm.awsName)), attr("role", ref("aws_iam_role", vm, "name"))]),
    ...securityGroup(vm, true),
    ...(s.openToInternet ? [ingressFromInternet(vm, s.appPort, "App port from the internet")] : []),
    comment(`User data is the env file of the connections plus ${CODE_DIR}/${codeFolder(t, vm).slug}/${EC2_USER_DATA_FILE}, so editing that script replaces the instance.`),
    resource("aws_instance", vm, [
      attr("ami", raw(`data.aws_ssm_parameter.${vm.tfName}_ami.insecure_value`)),
      attr("instance_type", str(s.instanceType)),
      attr("subnet_id", raw(`sort(data.aws_subnets.${vm.tfName}.ids)[0]`)),
      attr("vpc_security_group_ids", list([securityGroupId(vm)])),
      attr("iam_instance_profile", ref("aws_iam_instance_profile", vm, "name")),
      attr("associate_public_ip_address", bool(true)),
      attr("user_data", userData(t, vm)),
      attr("user_data_replace_on_change", bool(true)),
      block("metadata_options", [], [attr("http_tokens", str("required"))]),
      tags(vm.awsName),
    ]),
  ];
}

function warnings(t: Topology, vm: NamedNode): string[] {
  if (!missingFile(t, vm, [EC2_USER_DATA_FILE])) return [];
  return [`${title(vm)}: ${CODE_DIR}/${codeFolder(t, vm).slug}/${EC2_USER_DATA_FILE} is missing, so the plan fails.`];
}

export const ec2Terraform: TerraformBehavior = {
  securityGroup: () => true,
  roleNoun: "instance",
  needs: ["codeDir"],
  resources,
  warnings,
  outputs: (n) => [
    { suffix: "instance_id", value: ref("aws_instance", n, "id"), description: `Instance id of ${n.label} (connect with Session Manager)` },
    { suffix: "public_ip", value: ref("aws_instance", n, "public_ip"), description: `Public IP of ${n.label}` },
  ],
};
