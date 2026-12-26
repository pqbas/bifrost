import { physical, title } from "../../../features/handoff/domain/context.js";
import type { HandoffBehavior } from "../../model.js";

export const redisHandoff: HandoffBehavior = {
  arn: (name, place, account) => `arn:aws:elasticache:${place.region}:${account}:cluster:${name}`,
  env: {
    REDIS_HOST: (to, place) => ({ meaning: `Node host of ${title(to)}`, example: `${physical(to, place)}.abcdef.0001.use1.cache.amazonaws.com` }),
    REDIS_PORT: (to) => ({ meaning: `Port of ${title(to)}`, example: "6379" }),
  },
  sdk: {
    node: (env) => [`Connect with a Redis client (for example "redis") to ${env("REDIS_HOST")}:${env("REDIS_PORT")}.`],
    python: (env) => [`Connect with redis-py to ${env("REDIS_HOST")}:${env("REDIS_PORT")}.`],
  },
};
