import { physical, title } from "../../../features/handoff/domain/context.js";
import type { HandoffBehavior } from "../../model.js";

export const redisHandoff: HandoffBehavior = {
  arn: (name, place, account) => `arn:aws:elasticache:${place.region}:${account}:cluster:${name}`,
  env: {
    REDIS_HOST: (to, place) => ({ meaning: `Host del nodo de ${title(to)}`, example: `${physical(to, place)}.abcdef.0001.use1.cache.amazonaws.com` }),
    REDIS_PORT: (to) => ({ meaning: `Puerto de ${title(to)}`, example: "6379" }),
  },
  sdk: {
    node: (env) => [`Conecta con un cliente Redis (por ejemplo "redis") a ${env("REDIS_HOST")}:${env("REDIS_PORT")}.`],
    python: (env) => [`Conecta con redis-py a ${env("REDIS_HOST")}:${env("REDIS_PORT")}.`],
  },
};
