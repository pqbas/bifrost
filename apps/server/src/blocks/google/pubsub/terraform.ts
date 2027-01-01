import { attr, block, num, str, type Item } from "#server/features/terraform/domain/hcl.js";
import { oidcToken, serviceUrl } from "#server/features/terraform/domain/google/compute.js";
import { serviceAccount } from "#server/features/terraform/domain/google/iam.js";
import { subscriptionName } from "#server/features/terraform/domain/google/names.js";
import { accountEmail, googleResource } from "#server/features/terraform/domain/google/resources.js";
import { notInUse } from "#server/features/terraform/domain/google/warnings.js";
import type { Connection, NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { outgoing, ref, settings } from "#server/features/terraform/domain/topology.js";
import { GoogleBlockTerraform, type GoogleTerraformConnections, type GoogleAccessGrant } from "../contract.js";
import type { Output } from "#server/blocks/contract/terraform.js";

class PubsubTerraform extends GoogleBlockTerraform {
  override readonly connections: GoogleTerraformConnections = {
    pubsubPush: { resources: (t, c) => this.subscription(t, c), summary: () => "push subscription signed with its service account", shapes: () => [] },
  };

  resources(t: Topology, n: NamedNode): Item[] {
    return [...(this.serviceAccount(t, n) ? [serviceAccount(t, n)] : []), googleResource("google_pubsub_topic", n.tfName, [attr("name", str(n.resourceName))])];
  }

  outputs(n: NamedNode): Output[] {
    return [{ suffix: "topic", value: ref("google_pubsub_topic", n, "id"), description: `Topic of ${n.label}` }];
  }

  override warnings(t: Topology, n: NamedNode): string[] {
    return notInUse(t, n);
  }

  override grant(to: NamedNode): GoogleAccessGrant {
    return {
      roles: [{ role: "roles/pubsub.publisher", scope: { on: "topic", topic: ref("google_pubsub_topic", to, "name") } }],
      env: [[`${to.envPrefix}_TOPIC`, ref("google_pubsub_topic", to, "id")]],
      summary: "roles/pubsub.publisher on the topic + topic env var",
    };
  }

  override serviceAccount(t: Topology, n: NamedNode): boolean {
    return outgoing(t, n, "pubsubPush").length > 0;
  }

  apis(): readonly string[] {
    return ["pubsub"];
  }

  private subscription(t: Topology, c: Connection): Item[] {
    return [
      googleResource("google_pubsub_subscription", c.tfName, [
        attr("name", str(subscriptionName(t, c))),
        attr("topic", ref("google_pubsub_topic", c.from, "id")),
        attr("ack_deadline_seconds", num(settings.pubsub(c.from).ackDeadlineSeconds)),
        block("expiration_policy", [], [attr("ttl", str(""))]),
        block("push_config", [], [attr("push_endpoint", serviceUrl(c.to)), oidcToken(accountEmail(c.from), serviceUrl(c.to))]),
      ]),
    ];
  }
}

export const pubsubTerraform = new PubsubTerraform();
