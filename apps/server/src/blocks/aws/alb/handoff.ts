import { SAMPLE_ACCOUNT } from "../../../features/handoff/domain/aws/context.js";
import type { Place, TriggerFact } from "../../../features/handoff/domain/context.js";
import { title, type DocInput } from "../../../features/handoff/domain/doc-kit.js";
import { targetPath } from "./terraform.js";
import type { NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import { AwsBlockHandoff, type AwsHandoffConnections } from "../contract.js";

class AlbHandoff extends AwsBlockHandoff {
  override readonly connections: AwsHandoffConnections = {
    albTarget: { effect: (c) => `${title(c.from)} sends HTTP traffic to ${title(c.to)}.`, trigger: () => "alb" },
  };

  doc(_input: DocInput): null {
    return null;
  }

  summary(_t: Topology, _n: NamedNode): null {
    return null;
  }

  override sampleEvent(_t: Topology, trigger: TriggerFact, place: Place): unknown {
    return this.albEvent(trigger, place);
  }

  private albEvent(trigger: TriggerFact, place: Place): Record<string, unknown> {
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
}

export const albHandoff = new AlbHandoff();
