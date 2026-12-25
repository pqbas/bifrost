import { REDIS_ENGINE_VERSIONS, REDIS_NODE_TYPES } from "@bifrost/shared";
import { plain, type FormSpec } from "./spec-form";

export const redisSpec: FormSpec = {
  sections: [
    {
      title: "Redis",
      fields: [
        { type: "name", key: "clusterId", label: "Id del clúster" },
        [
          { type: "select", key: "nodeType", label: "Nodo", options: plain(REDIS_NODE_TYPES) },
          { type: "select", key: "engineVersion", label: "Versión", options: plain(REDIS_ENGINE_VERSIONS) },
        ],
      ],
    },
  ],
};
