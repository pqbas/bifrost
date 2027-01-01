import { comment, str, type Item } from "../../../features/terraform/domain/hcl.js";
import { notInUse } from "../../../features/terraform/domain/google/warnings.js";
import { settings } from "../../../features/terraform/domain/topology.js";
import type { NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import { GoogleBlockTerraform, type GoogleAccessGrant } from "../contract.js";
import type { Output } from "../../contract/terraform.js";

class VertexAiTerraform extends GoogleBlockTerraform {
  resources(_t: Topology, n: NamedNode): Item[] {
    return [comment(`Google hosts the model ${settings.vertexAi(n).model}. Its only resource is the Vertex AI API, in apis.tf.`)];
  }

  outputs(): Output[] {
    return [];
  }

  override warnings(t: Topology, n: NamedNode): string[] {
    return notInUse(t, n);
  }

  override grant(to: NamedNode): GoogleAccessGrant {
    return {
      roles: [{ role: "roles/aiplatform.user", scope: { on: "project" } }],
      env: [
        [`${to.envPrefix}_MODEL`, str(settings.vertexAi(to).model)],
        [`${to.envPrefix}_LOCATION`, str(settings.vertexAi(to).location)],
      ],
      summary: "roles/aiplatform.user + model and location env vars",
    };
  }

  apis(): readonly string[] {
    return ["aiplatform"];
  }
}

export const vertexAiTerraform = new VertexAiTerraform();
