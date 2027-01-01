import { RDS_ENGINE_VERSIONS, RDS_INSTANCE_CLASSES } from "@bifrost/shared";
import { plain } from "../spec-form";
import { awsSpecInspector } from "./contract";

export const rdsInspector = awsSpecInspector("rds", {
  sections: [
    {
      title: "PostgreSQL",
      fields: [
        { type: "name", key: "instanceIdentifier", label: "Identifier" },
        [
          { type: "select", key: "engineVersion", label: "Version", options: RDS_ENGINE_VERSIONS.map((v) => ({ value: v, label: `PostgreSQL ${v}` })) },
          { type: "select", key: "instanceClass", label: "Class", options: plain(RDS_INSTANCE_CLASSES) },
        ],
        { type: "int", key: "allocatedStorageGb", label: "Storage", suffix: "GB" },
        [
          { type: "text", key: "databaseName", label: "Database", mono: true },
          { type: "text", key: "masterUsername", label: "Master username", mono: true },
        ],
      ],
    },
  ],
});
