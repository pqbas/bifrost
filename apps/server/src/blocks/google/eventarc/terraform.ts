import { shortHash } from "@bifrost/shared";
import { attr, block, comment, str, type Item } from "#server/features/terraform/domain/hcl.js";
import { serviceName } from "#server/features/terraform/domain/google/compute.js";
import { serviceAccount, storageTriggerRoles } from "#server/features/terraform/domain/google/iam.js";
import { GCP_REGION } from "#server/features/terraform/domain/google/names.js";
import { accountEmail, googleResource } from "#server/features/terraform/domain/google/resources.js";
import type { Chunk, Connection, NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { incoming, outgoing, ref, settings, title } from "#server/features/terraform/domain/topology.js";
import { GoogleBlockTerraform, type GoogleTerraformConnections } from "../contract.js";
import type { Output } from "#server/blocks/contract/terraform.js";

class EventarcTerraform extends GoogleBlockTerraform {
  override readonly connections: GoogleTerraformConnections = {
    eventarcSource: { resources: () => [], summary: () => "source of its triggers", shapes: () => [] },
    eventarcTarget: { resources: () => [], summary: () => "one trigger per source, called with its service account", shapes: () => [] },
  };

  resources(t: Topology, n: NamedNode): Item[] {
    return [serviceAccount(t, n)];
  }

  /** One trigger per pair. The oldest pair keeps the name of the block and the others add a stable ending. */
  override chunks(t: Topology, n: NamedNode): Chunk[] {
    const targets = outgoing(t, n, "eventarcTarget");
    const pairs = incoming(t, n, "eventarcSource").flatMap((source) => targets.map((target): [Connection, Connection] => [source, target]));
    return pairs.map(([source, target], i) => {
      const pair = `${source.from.tfName}__${target.to.tfName}`;
      return {
        items: [
          comment(`${source.from.label} -> ${n.label} -> ${target.to.label}`),
          googleResource(
            "google_eventarc_trigger",
            `${n.tfName}__${pair}`,
            [
              attr("name", str(i === 0 ? n.resourceName : `${n.resourceName}-${shortHash(pair)}`)),
              attr("location", GCP_REGION),
              attr("service_account", accountEmail(n)),
              ...this.sourceItems(source.from, n),
              this.destination(target.to),
            ],
            source.from.kind === "cloudStorage" ? storageTriggerRoles(n) : [],
          ),
        ],
        nodeIds: [source.from.node.id, n.node.id, target.to.node.id],
        edgeIds: [...source.edgeIds, ...target.edgeIds],
      };
    });
  }

  outputs(): Output[] {
    return [];
  }

  override warnings(t: Topology, n: NamedNode): string[] {
    return [
      ...(incoming(t, n, "eventarcSource").length ? [] : [`${title(n)}: connect a Pub/Sub or Cloud Storage block to it, or it won't receive events.`]),
      ...(outgoing(t, n, "eventarcTarget").length ? [] : [`${title(n)}: connect it to Cloud Run, Cloud Functions or Workflows, or its events go nowhere.`]),
    ];
  }

  override serviceAccount(): boolean {
    return true;
  }

  apis(): readonly string[] {
    return ["eventarc", "pubsub"];
  }

  private criterion(attribute: string, value: Item): Item {
    return block("matching_criteria", [], [attr("attribute", str(attribute)), value]);
  }

  private sourceItems(source: NamedNode, eventarc: NamedNode): Item[] {
    if (source.kind === "pubsub")
      return [
        this.criterion("type", attr("value", str("google.cloud.pubsub.topic.v1.messagePublished"))),
        block("transport", [], [block("pubsub", [], [attr("topic", ref("google_pubsub_topic", source, "id"))])]),
      ];
    return [
      this.criterion("type", attr("value", str(`google.cloud.storage.object.v1.${settings.eventarc(eventarc).storageEvent}`))),
      this.criterion("bucket", attr("value", ref("google_storage_bucket", source, "name"))),
    ];
  }

  private destination(target: NamedNode): Item {
    return block("destination", [], [
      target.kind === "workflows"
        ? attr("workflow", ref("google_workflows_workflow", target, "id"))
        : block("cloud_run_service", [], [attr("service", serviceName(target)), attr("region", GCP_REGION)]),
    ]);
  }
}

export const eventarcTerraform = new EventarcTerraform();
