import { REDIS_ENGINE_VERSIONS, REDIS_NODE_TYPES } from "@bifrost/shared";
import { plain, type FormSpec } from "./spec-form";

export const redisSpec: FormSpec = {
  sections: [
    {
      title: "Redis",
      fields: [
        { type: "name", key: "clusterId", label: "Id del clúster", hint: "Hasta 40 caracteres en minúsculas." },
        [
          { type: "select", key: "nodeType", label: "Nodo", options: plain(REDIS_NODE_TYPES) },
          { type: "select", key: "engineVersion", label: "Versión", options: plain(REDIS_ENGINE_VERSIONS) },
        ],
      ],
      note: "Un solo nodo en la VPC por defecto, accesible solo desde los bloques conectados.",
    },
  ],
};
