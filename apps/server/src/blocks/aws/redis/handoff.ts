import { physical, title, type Place } from "#server/features/handoff/domain/context.js";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import type { DocInput } from "#server/features/handoff/domain/doc-kit.js";
import { AwsBlockHandoff } from "../contract.js";
import type { EnvMeanings, SdkHints } from "#server/blocks/contract/handoff.js";

class RedisHandoff extends AwsBlockHandoff {
  doc(_input: DocInput): null {
    return null;
  }

  summary(_t: Topology, _n: NamedNode): null {
    return null;
  }

  override arn(name: string, place: Place, account: string): string {
    return `arn:aws:elasticache:${place.region}:${account}:cluster:${name}`;
  }

  override env(): EnvMeanings {
    return {
      REDIS_HOST: (to, place) => ({ meaning: `Node host of ${title(to)}`, example: `${physical(to, place)}.abcdef.0001.use1.cache.amazonaws.com` }),
      REDIS_PORT: (to) => ({ meaning: `Port of ${title(to)}`, example: "6379" }),
    };
  }

  override sdk(): SdkHints {
    return {
      node: (env) => [`Connect with a Redis client (for example "redis") to ${env("REDIS_HOST")}:${env("REDIS_PORT")}.`],
      python: (env) => [`Connect with redis-py to ${env("REDIS_HOST")}:${env("REDIS_PORT")}.`],
    };
  }
}

export const redisHandoff = new RedisHandoff();
