import { shortHash } from "@bifrost/shared";
import { attr, block, call, list, lit, obj, str, type Item } from "#server/features/terraform/domain/hcl.js";
import { jsonHeaders, oidcToken, serviceUrl } from "#server/features/terraform/domain/google/compute.js";
import { serviceAccount } from "#server/features/terraform/domain/google/iam.js";
import { GCP_REGION } from "#server/features/terraform/domain/google/names.js";
import { accountEmail, googleResource } from "#server/features/terraform/domain/google/resources.js";
import type { Connection, Topology, NamedNode } from "#server/features/terraform/domain/model.js";
import { outgoing, settings, title } from "#server/features/terraform/domain/topology.js";
import { GoogleBlockTerraform, type GoogleTerraformConnections } from "../contract.js";
import type { Output } from "#server/blocks/contract/terraform.js";

const MESSAGE = '{"source":"cloud-scheduler"}';

class CloudSchedulerTerraform extends GoogleBlockTerraform {
  override readonly connections: GoogleTerraformConnections = { schedulerTarget: { resources: (t, c) => this.job(t, c), summary: () => "scheduled job that calls it with its service account", shapes: () => [] } };

  resources(t: Topology, n: NamedNode): Item[] {
    return [serviceAccount(t, n)];
  }

  outputs(): Output[] {
    return [];
  }

  override warnings(t: Topology, n: NamedNode): string[] {
    return (outgoing(t, n, "schedulerTarget").length ? [] : [`${title(n)}: connect it to the service it should call. No job is created until then.`]);
  }

  override serviceAccount(): boolean {
    return true;
  }

  apis(): readonly string[] {
    return ["cloudscheduler"];
  }

  private target(c: Connection): Item {
    const email = accountEmail(c.from);
    const post = [attr("http_method", str("POST")), attr("headers", jsonHeaders)];
    const oauth = block("oauth_token", [], [attr("service_account_email", email)]);
    if (c.to.kind === "pubsub")
      return block("http_target", [], [
        attr("uri", str(`https://pubsub.googleapis.com/v1/\${google_pubsub_topic.${c.to.tfName}.id}:publish`)),
        ...post,
        attr("body", call("base64encode", call("jsonencode", obj([["messages", list([obj([["data", call("base64encode", lit(MESSAGE))]])])]])))),
        oauth,
      ]);
    if (c.to.kind === "workflows")
      return block("http_target", [], [
        attr("uri", str(`https://workflowexecutions.googleapis.com/v1/\${google_workflows_workflow.${c.to.tfName}.id}/executions`)),
        ...post,
        attr("body", call("base64encode", call("jsonencode", obj([["argument", lit(MESSAGE)]])))),
        oauth,
      ]);
    return block("http_target", [], [attr("uri", serviceUrl(c.to)), ...post, attr("body", call("base64encode", lit(MESSAGE))), oidcToken(email, serviceUrl(c.to))]);
  }

  /** The oldest wire keeps the name of the block and the others add a stable ending. */
  private job(t: Topology, c: Connection): Item[] {
    const s = settings.cloudScheduler(c.from);
    const oldest = outgoing(t, c.from, "schedulerTarget")[0] === c;
    return [
      googleResource("google_cloud_scheduler_job", c.tfName, [
        attr("name", str(oldest ? c.from.resourceName : `${c.from.resourceName}-${shortHash(c.to.tfName)}`)),
        attr("region", GCP_REGION),
        attr("schedule", str(s.schedule)),
        attr("time_zone", str(s.timeZone)),
        this.target(c),
      ]),
    ];
  }
}

export const cloudSchedulerTerraform = new CloudSchedulerTerraform();
