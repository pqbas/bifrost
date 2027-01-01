import type { GoogleServerBlock } from "#server/blocks/model.js";
import { cloudSchedulerHandoff } from "./handoff.js";
import { cloudSchedulerTerraform } from "./terraform.js";

export const cloudSchedulerServer: GoogleServerBlock<"cloudScheduler"> = { kind: "cloudScheduler", terraform: cloudSchedulerTerraform, handoff: cloudSchedulerHandoff };
