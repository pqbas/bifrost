import { settings } from "#server/features/terraform/domain/topology.js";
import { GCP_PROJECT_TEXT } from "#server/features/handoff/domain/google/context.js";
import { title } from "#server/features/handoff/domain/context.js";
import { bullet, type DocInput } from "#server/features/handoff/domain/doc-kit.js";
import { configDoc } from "../docs.js";
import { GoogleBlockHandoff } from "../contract.js";
import type { EnvMeanings } from "#server/blocks/contract/handoff.js";

class MemorystoreHandoff extends GoogleBlockHandoff {
  override readonly buildRank = 2;

  doc(input: DocInput): string {
    const s = settings.memorystore(input.n);
    return configDoc(input, {
      what: "Redis cache in the project's default network. Only the connected code reaches it, through that network.",
      facts: [bullet("Version", `Redis ${s.redisVersion}`), bullet("Memory", `${s.memorySizeGb} GiB`), bullet("Tier", s.tier === "standard" ? "standard, with a replica in another zone" : "basic, a single node")],
      idle: "Nothing in the diagram uses it yet.",
      notes: ["It asks for a password (AUTH), which lives in Secret Manager. Read it at runtime with the name in the environment variable.", "The network named default must exist in the Google Cloud project."],
      decisions: ["Define the keys and how long each one lives", "Decide what the code does when the cache doesn't answer", "Decide which keys to evict when memory runs out"],
    });
  }

  summary(): string {
    return "Keys and expiration to define.";
  }

  override env(): EnvMeanings {
    return {
      HOST: (to) => ({ meaning: `Private host of ${title(to)}`, example: "10.0.0.3" }),
      PORT: (to) => ({ meaning: `Port of ${title(to)}`, example: "6379" }),
      AUTH_SECRET_NAME: (to, place) => ({ meaning: `Full name of the secret with the password of ${title(to)}. Read it at runtime, never log it`, example: `projects/${GCP_PROJECT_TEXT}/secrets/${place.project}-${to.tfName.replace(/_/g, "-")}--auth` }),
    };
  }
}

export const memorystoreHandoff = new MemorystoreHandoff();
