import { MEMORYSTORE_TIERS, MEMORYSTORE_VERSIONS, type MemorystoreTier } from "@bifrost/shared";
import { labelled, name } from "../spec-form";
import { googleSpecInspector } from "./contract";

const TIER_LABELS: Record<MemorystoreTier, string> = { basic: "Basic", standard: "Standard" };

export const memorystoreInspector = googleSpecInspector("memorystore", {
  sections: [
    {
      title: "Redis",
      fields: [
        name("instanceName", "Instance name"),
        [
          { type: "select", key: "redisVersion", label: "Version", options: MEMORYSTORE_VERSIONS.map((v) => ({ value: v, label: `Redis ${v}` })) },
          { type: "int", key: "memorySizeGb", label: "Memory", suffix: "GiB" },
        ],
        { type: "segmented", key: "tier", label: "Tier", options: labelled(MEMORYSTORE_TIERS, TIER_LABELS) },
      ],
    },
  ],
});
