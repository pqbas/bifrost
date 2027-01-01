import { awsSpecInspector } from "./contract";

export const s3Inspector = awsSpecInspector("s3", {
  sections: [
    {
      title: "Bucket",
      fields: [
        { type: "name", key: "bucketName", label: "Bucket name" },
        { type: "switch", key: "versioning", label: "Versioning" },
      ],
    },
  ],
});
