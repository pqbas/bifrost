import { REDIS_ENGINE_VERSIONS, REDIS_NODE_TYPES } from "@bifrost/shared";
import { plain } from "../spec-form";
import { awsSpecInspector } from "./contract";

export const redisInspector = awsSpecInspector("redis", {
  sections: [
    {
      title: "Redis",
      fields: [
        { type: "name", key: "clusterId", label: "Cluster ID" },
        [
          { type: "select", key: "nodeType", label: "Node", options: plain(REDIS_NODE_TYPES) },
          { type: "select", key: "engineVersion", label: "Version", options: plain(REDIS_ENGINE_VERSIONS) },
        ],
      ],
    },
  ],
});
