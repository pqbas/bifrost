import type { RuntimeFamily } from "@bifrost/shared";
import { serverBlock } from "../../../blocks/registry.js";
import type { EnvVarFact } from "./context.js";

export function sdkHints(family: RuntimeFamily, env: readonly EnvVarFact[]): string[] {
  const targets = [...new Map(env.filter((e) => e.target).map((e) => [e.target?.node.id, e.target])).values()];
  return targets.flatMap((target, i) => {
    const build = target ? serverBlock(target.kind).handoff.sdk()?.[family] : undefined;
    if (!target || !build) return [];
    const envName = (suffix: string): string => `${target.envPrefix}_${suffix}`;
    return [...(i > 0 ? [""] : []), ...build(envName, target)];
  });
}
