import { SAMPLE_ACCOUNT, type Place, type TriggerFact } from "../../../features/handoff/domain/context.js";
import { title } from "../../../features/handoff/domain/doc-kit.js";
import type { HandoffBehavior } from "../../model.js";
import { targetPath } from "./terraform.js";

function albEvent(trigger: TriggerFact, place: Place): Record<string, unknown> {
  return {
    requestContext: { elb: { targetGroupArn: `arn:aws:elasticloadbalancing:${place.region}:${SAMPLE_ACCOUNT}:targetgroup/tg/0123456789abcdef` } },
    httpMethod: "GET",
    path: targetPath(trigger.connection),
    queryStringParameters: {},
    headers: { host: "my-alb-123.elb.amazonaws.com", "user-agent": "curl/8.7.1" },
    body: "",
    isBase64Encoded: false,
  };
}

export const albHandoff: HandoffBehavior = {
  sampleEvent: (_t, trigger, place) => albEvent(trigger, place),
  connections: {
    albTarget: { effect: (c) => `${title(c.from)} sends HTTP traffic to ${title(c.to)}.`, trigger: () => "alb" },
  },
};
