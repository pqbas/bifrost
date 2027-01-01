import { FARGATE_DOCKERFILE, fargateBlock, fargateCpuMemory } from "@bifrost/shared";
import type { NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import { incoming, settings } from "../../../features/terraform/domain/topology.js";
import { physical, wiredEnv, type Place } from "../../../features/handoff/domain/context.js";
import { bullet, code, connectionEffect, envTable, fence, header, identity, mdAccessPermissions, permissionList, sections, todo, type DocInput } from "../../../features/handoff/domain/doc-kit.js";
import type { Starter } from "../../../features/handoff/domain/model.js";
import { renderTemplate } from "../../../features/handoff/domain/template.js";
import { hashComment, html } from "../../../shared/escape.js";
import { AwsBlockHandoff } from "../contract.js";
import dockerfileTemplate from "./Dockerfile.tmpl" with { type: "text" };

const DEFAULT_IMAGE = fargateBlock.defaults.image;

class FargateHandoff extends AwsBlockHandoff {
  doc(input: DocInput): string {
    const { t, n, place } = input;
    const s = settings.fargate(n);
    const { cpu, memoryMb } = fargateCpuMemory(s.size);
    const env = wiredEnv(t, n, place);
    return sections(
      header(input, "Container service on ECS Fargate. It runs the image you set in its properties."),
      [
        identity(input, [
          bullet("Image", code(s.image)),
          bullet("Container port", String(s.containerPort)),
          bullet("CPU and memory", `${cpu} units and ${memoryMb} MB`),
          bullet("Tasks", String(s.desiredCount)),
          bullet("Logs", code(`/ecs/${physical(n, place)}`)),
        ]),
        bullet("Status", input.placeholder ? "placeholder, still running the default nginx image" : "uses its own image"),
      ].join("\n"),
      "## What reaches it",
      incoming(t, n).length ? incoming(t, n).map((c) => `- ${connectionEffect(c)}`).join("\n") : "Nothing in the diagram sends it traffic.",
      "## What it can access",
      "The container receives these environment variables.",
      envTable(env),
      "### Task role IAM permissions",
      permissionList(mdAccessPermissions(t, n)),
      "## Code and image",
      sections(
        `Bifrost does not build images. The folder includes a starter ${code(FARGATE_DOCKERFILE)}. Build it, push it to ECR and put the URI in the block's **Image** property.`,
        fence(
          "bash",
          [
            `aws ecr create-repository --repository-name ${physical(n, place)} --region ${place.region}`,
            `aws ecr get-login-password --region ${place.region} | docker login --username AWS --password-stdin ${place.accountKnown ? place.account : "<account>"}.dkr.ecr.${place.region}.amazonaws.com`,
            `docker build --platform linux/amd64 -t ${place.accountKnown ? place.account : "<account>"}.dkr.ecr.${place.region}.amazonaws.com/${physical(n, place)}:v1 .`,
            `docker push ${place.accountKnown ? place.account : "<account>"}.dkr.ecr.${place.region}.amazonaws.com/${physical(n, place)}:v1`,
          ].join("\n"),
        ),
        `The task runs on x86_64. The image must listen on port ${s.containerPort} and return 200 on the load balancer health check.`,
      ).trimEnd(),
      "## Deploy",
      "Change the image in the block properties and click **Deploy** in Bifrost. Use new tags (v2, v3) instead of reusing latest, so the plan detects the change.",
      "## Open decisions",
      [
        todo("Publish your own image and set it on the block", s.image !== DEFAULT_IMAGE),
        todo("Size CPU, memory and task count with real load"),
        todo("Set up autoscaling and alarms for the service"),
      ].join("\n"),
    );
  }

  summary(_t: Topology, n: NamedNode): string {
    return `Image ${settings.fargate(n).image}.`;
  }

  override starter(_t: Topology, n: NamedNode): Starter {
    return this.fargateStarter(n);
  }

  override placeholder(n: NamedNode): boolean | undefined {
    return settings.fargate(n).image === DEFAULT_IMAGE;
  }

  override arn(name: string, place: Place, account: string): string {
    return `arn:aws:ecs:${place.region}:${account}:service/${name}/${name}`;
  }

  private fargateStarter(svc: NamedNode): Starter {
    const port = settings.fargate(svc).containerPort;
    return {
      entry: FARGATE_DOCKERFILE,
      files: [
        { path: FARGATE_DOCKERFILE, content: renderTemplate(dockerfileTemplate, { label: svc.label, port }, hashComment) },
        { path: "index.html", content: `<!doctype html>\n<title>${html(svc.label)}</title>\n<p>ok</p>\n` },
      ],
    };
  }
}

export const fargateHandoff = new FargateHandoff();
