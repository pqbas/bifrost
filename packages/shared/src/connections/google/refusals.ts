import type { RefusalReason } from "../refusal.js";

export const googleRefusal: RefusalReason = (from, to, rules) => {
  const label = rules.labelOf(from);
  const targets = rules.allowedTargets(from);
  if (targets.length) return `${label} can't connect to ${rules.labelOf(to)}. In Google Cloud it only connects to ${rules.orList(targets)}.`;
  return `${label} doesn't call other services. Draw the arrow to it from ${rules.orList(rules.allowedSources(from))}.`;
};
