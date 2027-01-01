import { attr, block, list, raw, str, strList, type Item, type Value } from "../hcl.js";
import { awsSide } from "../../../../blocks/aws/side.js";
import type { NamedNode, Topology } from "../model.js";
import { outgoing, ref, resource, type Addressable } from "../topology.js";
import { tags } from "./resources.js";

export const SUBNET_PROBE_INSTANCE_TYPE = "t3.micro";
export const DEFAULT_VPC_ID: Value = raw("data.aws_vpc.default.id");
export const DEFAULT_SUBNET_IDS: Value = raw("data.aws_subnets.default.ids");

export const reachesPrivateNetwork = (t: Topology, n: NamedNode): boolean =>
  outgoing(t, n, "access").some((c) => awsSide(c.to.kind).terraform.privateNetwork);

export const hasSecurityGroup = (t: Topology, n: NamedNode): boolean => awsSide(n.kind).terraform.securityGroup(t, n);

export const usesDefaultNetwork = (t: Topology, nodes: readonly NamedNode[]): boolean => nodes.some((n) => hasSecurityGroup(t, n));

export function subnetsInZonesOffering(name: string, instanceType: string): Item[] {
  return [
    block("data", ["aws_ec2_instance_type_offerings", name], [
      attr("location_type", str("availability-zone")),
      block("filter", [], [attr("name", str("instance-type")), attr("values", strList([instanceType]))]),
    ]),
    block("data", ["aws_subnets", name], [
      block("filter", [], [attr("name", str("vpc-id")), attr("values", list([DEFAULT_VPC_ID]))]),
      block("filter", [], [attr("name", str("default-for-az")), attr("values", strList(["true"]))]),
      block("filter", [], [attr("name", str("availability-zone")), attr("values", raw(`data.aws_ec2_instance_type_offerings.${name}.locations`))]),
    ]),
  ];
}

export function defaultNetworkItems(): Item[] {
  return [
    block("data", ["aws_vpc", "default"], [attr("default", raw("true"))]),
    ...subnetsInZonesOffering("default", SUBNET_PROBE_INSTANCE_TYPE),
  ];
}

export const securityGroupId = (n: Addressable): Value => ref("aws_security_group", n, "id");

export function securityGroup(n: NamedNode, egress: boolean): Item[] {
  const items: Item[] = [
    resource("aws_security_group", n, [
      attr("name", str(`${n.resourceName}-sg`)),
      attr("description", str(`Bifrost ${n.kind} ${n.tfName}`)),
      attr("vpc_id", DEFAULT_VPC_ID),
      tags(`${n.resourceName}-sg`),
    ]),
  ];
  if (egress)
    items.push(
      resource(
        "aws_vpc_security_group_egress_rule",
        n,
        [attr("security_group_id", securityGroupId(n)), attr("cidr_ipv4", str("0.0.0.0/0")), attr("ip_protocol", str("-1"))],
        "_all_out",
      ),
    );
  return items;
}

export function ingressFromGroup(owner: Addressable, target: NamedNode, source: NamedNode, port: number, description: string): Item {
  return resource("aws_vpc_security_group_ingress_rule", owner, [
    attr("security_group_id", securityGroupId(target)),
    attr("referenced_security_group_id", securityGroupId(source)),
    attr("from_port", raw(String(port))),
    attr("to_port", raw(String(port))),
    attr("ip_protocol", str("tcp")),
    attr("description", str(description)),
  ]);
}

export function ingressFromInternet(n: NamedNode, port: number, description: string): Item {
  return resource(
    "aws_vpc_security_group_ingress_rule",
    n,
    [
      attr("security_group_id", securityGroupId(n)),
      attr("cidr_ipv4", str("0.0.0.0/0")),
      attr("from_port", raw(String(port))),
      attr("to_port", raw(String(port))),
      attr("ip_protocol", str("tcp")),
      attr("description", str(description)),
    ],
    "_public",
  );
}

