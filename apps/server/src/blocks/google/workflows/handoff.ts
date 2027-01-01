import { outgoing } from "../../../features/terraform/domain/topology.js";
import { GCP_PROJECT_TEXT } from "../../../features/handoff/domain/google/context.js";
import { physical, title } from "../../../features/handoff/domain/context.js";
import { configDoc } from "../docs.js";
import type { NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import type { DocInput } from "../../../features/handoff/domain/doc-kit.js";
import { GoogleBlockHandoff } from "../contract.js";
import type { EnvMeanings } from "../../contract/handoff.js";

class WorkflowsHandoff extends GoogleBlockHandoff {
  override readonly buildRank = 3;

  doc(input: DocInput): string {
    return configDoc(input, {
      what: "Workflow. Bifrost generates its definition, which calls each connected service in order and publishes to each connected topic.",
      idle: "Nothing starts it and it calls nothing yet.",
      notes: [
        "It passes the argument it was started with to every service it calls.",
        "Firestore and Vertex AI blocks only give it the permission and the variables. The generated definition doesn't call them, so running it creates no data and no AI cost.",
      ],
      decisions: ["Confirm the order of the steps", "Decide which steps can be tried again and what to do when one fails"],
    });
  }

  summary(t: Topology, n: NamedNode): string {
    return `Calls ${outgoing(t, n).length} service(s) in order.`;
  }

  override env(): EnvMeanings {
    return {
      WORKFLOW: (to, place) => ({ meaning: `Full name of the workflow ${title(to)}, to start an execution`, example: `projects/${GCP_PROJECT_TEXT}/locations/${place.gcpRegion}/workflows/${physical(to, place)}` }),
    };
  }
}

export const workflowsHandoff = new WorkflowsHandoff();
