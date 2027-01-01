import { settings } from "#server/features/terraform/domain/topology.js";
import { title } from "#server/features/handoff/domain/context.js";
import { bullet, code, type DocInput } from "#server/features/handoff/domain/doc-kit.js";
import { configDoc } from "../docs.js";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { GoogleBlockHandoff } from "../contract.js";
import type { EnvMeanings } from "#server/blocks/contract/handoff.js";

class VertexAiHandoff extends GoogleBlockHandoff {
  override readonly buildRank = 2;

  doc(input: DocInput): string {
    const s = settings.vertexAi(input.n);
    return configDoc(input, {
      what: "AI models hosted by Google. The code calls them with its service account, so there is no API key.",
      facts: [bullet("Model", code(s.model)), bullet("Location", code(s.location))],
      idle: "Nothing in the diagram uses it yet.",
      notes: ["Use the Google Gen AI SDK of your language in Vertex AI mode, with the model and location in the environment variables."],
      decisions: ["Write the prompts and how to measure the quality of the answers", "Set limits for tokens and requests, and a budget alert", "Decide what the code does when the model fails or takes too long"],
    });
  }

  summary(_t: Topology, n: NamedNode): string {
    return `Model ${settings.vertexAi(n).model}, prompts and limits to define.`;
  }

  override env(): EnvMeanings {
    return {
      MODEL: (to) => ({ meaning: `Model of ${title(to)}`, example: settings.vertexAi(to).model }),
      LOCATION: (to) => ({ meaning: `Location where ${title(to)} is called`, example: settings.vertexAi(to).location }),
    };
  }
}

export const vertexAiHandoff = new VertexAiHandoff();
