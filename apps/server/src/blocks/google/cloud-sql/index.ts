import type { GoogleServerBlock } from "#server/blocks/model.js";
import { cloudSqlHandoff } from "./handoff.js";
import { cloudSqlTerraform } from "./terraform.js";

export const cloudSqlServer: GoogleServerBlock<"cloudSql"> = { kind: "cloudSql", terraform: cloudSqlTerraform, handoff: cloudSqlHandoff };
