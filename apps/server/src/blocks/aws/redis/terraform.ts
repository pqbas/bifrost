import { attr, bool, list, num, str, type Item } from "../../../features/terraform/domain/hcl.js";
import type { NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import { DEFAULT_SUBNET_IDS, securityGroup, securityGroupId } from "../../../features/terraform/domain/network.js";
import { fittedName, ref, resource, settings } from "../../../features/terraform/domain/topology.js";
import type { TerraformBehavior } from "../../model.js";

export const REDIS_PORT = 6379;
export const REDIS_CLUSTER_ID_MAX = 40;

function resources(_t: Topology, cache: NamedNode): Item[] {
  const s = settings.redis(cache);
  return [
    ...securityGroup(cache, false),
    resource("aws_elasticache_subnet_group", cache, [attr("name", str(cache.awsName)), attr("subnet_ids", DEFAULT_SUBNET_IDS)]),
    resource("aws_elasticache_cluster", cache, [
      attr("cluster_id", fittedName(cache, REDIS_CLUSTER_ID_MAX)),
      attr("engine", str("redis")),
      attr("engine_version", str(s.engineVersion)),
      attr("node_type", str(s.nodeType)),
      attr("num_cache_nodes", num(1)),
      attr("port", num(REDIS_PORT)),
      attr("subnet_group_name", ref("aws_elasticache_subnet_group", cache, "name")),
      attr("security_group_ids", list([securityGroupId(cache)])),
      attr("apply_immediately", bool(true)),
    ]),
  ];
}

export const redisTerraform: TerraformBehavior = {
  privateNetwork: true,
  securityGroup: () => true,
  grant: (to) => ({
    statements: [],
    env: [
      [`${to.envPrefix}_REDIS_HOST`, ref("aws_elasticache_cluster", to, "cache_nodes[0].address")],
      [`${to.envPrefix}_REDIS_PORT`, str(String(REDIS_PORT))],
    ],
    port: REDIS_PORT,
    summary: `port ${REDIS_PORT} from the caller's security group + endpoint env vars`,
  }),
  resources,
  outputs: (n) => [{ suffix: "endpoint", value: ref("aws_elasticache_cluster", n, "cache_nodes[0].address"), description: `Host of ${n.label}` }],
};
