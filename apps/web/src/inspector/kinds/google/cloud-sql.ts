import { CLOUD_SQL_TIERS, CLOUD_SQL_VERSIONS } from "@bifrost/shared";
import { name, plain } from "../spec-form";
import { googleSpecInspector } from "./contract";

export const cloudSqlInspector = googleSpecInspector("cloudSql", {
  sections: [
    {
      title: "PostgreSQL",
      fields: [
        name("instanceName", "Instance name"),
        [
          { type: "select", key: "engineVersion", label: "Version", options: CLOUD_SQL_VERSIONS.map((v) => ({ value: v, label: `PostgreSQL ${v}` })) },
          { type: "select", key: "tier", label: "Machine", options: plain(CLOUD_SQL_TIERS) },
        ],
        { type: "int", key: "storageGb", label: "Storage", suffix: "GB" },
        [
          { type: "text", key: "databaseName", label: "Database", mono: true },
          { type: "text", key: "userName", label: "User", mono: true },
        ],
      ],
    },
  ],
});
