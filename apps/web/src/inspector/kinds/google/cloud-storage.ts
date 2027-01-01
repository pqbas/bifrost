import { CLOUD_STORAGE_CLASSES, type CloudStorageClass } from "@bifrost/shared";
import { labelled } from "../spec-form";
import { googleSpecInspector } from "./contract";

const CLASS_LABELS: Record<CloudStorageClass, string> = { STANDARD: "Standard", NEARLINE: "Nearline", COLDLINE: "Coldline" };

export const cloudStorageInspector = googleSpecInspector("cloudStorage", {
  sections: [
    {
      title: "Bucket",
      fields: [
        { type: "name", key: "bucketName", label: "Bucket name", prefix: "<project>-" },
        { type: "select", key: "storageClass", label: "Storage class", options: labelled(CLOUD_STORAGE_CLASSES, CLASS_LABELS) },
        { type: "switch", key: "versioning", label: "Versioning" },
      ],
    },
  ],
});
