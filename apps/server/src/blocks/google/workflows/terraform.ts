import { attr, bool, call, list, lit, obj, str, type Item, type Value } from "../../../features/terraform/domain/hcl.js";
import { accessEnvironment } from "../../../features/terraform/domain/compute.js";
import { isGoogleCompute } from "../../../features/terraform/domain/google/compute.js";
import { serviceAccount } from "../../../features/terraform/domain/google/iam.js";
import { GCP_REGION, PROJECT_REF, REGION_REF } from "../../../features/terraform/domain/google/names.js";
import { accountEmail, googleResource } from "../../../features/terraform/domain/google/resources.js";
import { notInUse } from "../../../features/terraform/domain/google/warnings.js";
import type { NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import { outgoing, ref } from "../../../features/terraform/domain/topology.js";
import { GoogleBlockTerraform, type GoogleAccessGrant } from "../contract.js";
import type { Output } from "../../contract/terraform.js";

class WorkflowsTerraform extends GoogleBlockTerraform {
  resources(t: Topology, n: NamedNode): Item[] {
    const env = accessEnvironment(t, n);
    return [
      serviceAccount(t, n),
      googleResource("google_workflows_workflow", n.tfName, [
        attr("name", str(n.resourceName)),
        attr("region", GCP_REGION),
        attr("service_account", accountEmail(n)),
        attr("deletion_protection", bool(false)),
        ...(env.length ? [attr("user_env_vars", obj(env))] : []),
        attr("source_contents", this.definition(t, n)),
      ]),
    ];
  }

  outputs(n: NamedNode): Output[] {
    return [{ suffix: "workflow", value: ref("google_workflows_workflow", n, "id"), description: `Workflow ${n.label}` }];
  }

  override warnings(t: Topology, n: NamedNode): string[] {
    return notInUse(t, n);
  }

  override grant(to: NamedNode): GoogleAccessGrant {
    return {
      roles: [{ role: "roles/workflows.invoker", scope: { on: "project" } }],
      // Written in full instead of a reference: a service and a workflow that call each other would be a cycle.
      env: [[`${to.envPrefix}_WORKFLOW`, str(`projects/${PROJECT_REF}/locations/${REGION_REF}/workflows/${to.resourceName}`)]],
      summary: "roles/workflows.invoker + workflow env var",
    };
  }

  override serviceAccount(): boolean {
    return true;
  }

  apis(): readonly string[] {
    return ["workflows", "workflowexecutions"];
  }

  private step(name: string, body: Array<[string, Value]>): Value {
    return obj([[name, obj(body)]]);
  }

  private envOf(to: NamedNode, suffix: string): string {
    return `\${sys.get_env("${to.envPrefix}_${suffix}")}`;
  }

  private callService(to: NamedNode): Value {
    return this.step(`call_${to.tfName}`, [
      ["call", str("http.post")],
      ["args", obj([["url", lit(this.envOf(to, "URL"))], ["auth", obj([["type", str("OIDC")]])], ["body", lit("${args}")]])],
      ["result", str(`${to.tfName}_result`)],
    ]);
  }

  private publishTo(to: NamedNode): Value {
    return this.step(`publish_${to.tfName}`, [
      ["call", str("googleapis.pubsub.v1.projects.topics.publish")],
      ["args", obj([["topic", lit(this.envOf(to, "TOPIC"))], ["body", obj([["messages", list([obj([["data", lit("${base64.encode(json.encode(args))}")]])])]])]])],
      ["result", str(`${to.tfName}_result`)],
    ]);
  }

  /** Calls each connected service in order. Firestore and Vertex AI only get their permission and variables, so running it creates no data and no AI cost. */
  private definition(t: Topology, n: NamedNode): Value {
    const steps = outgoing(t, n, "access").flatMap(({ to }) => (isGoogleCompute(to) ? [this.callService(to)] : to.kind === "pubsub" ? [this.publishTo(to)] : []));
    return call("jsonencode", obj([["main", obj([["params", list([str("args")])], ["steps", list([...steps, this.step("finish", [["return", str("done")]])])]])]]));
  }
}

export const workflowsTerraform = new WorkflowsTerraform();
