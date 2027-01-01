import type { GoogleServerBlock } from "#server/blocks/model.js";
import { cloudStorageHandoff } from "./handoff.js";
import { cloudStorageTerraform } from "./terraform.js";

export const cloudStorageServer: GoogleServerBlock<"cloudStorage"> = { kind: "cloudStorage", terraform: cloudStorageTerraform, handoff: cloudStorageHandoff };
