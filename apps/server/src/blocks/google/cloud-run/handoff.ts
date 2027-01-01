import { cloudRunCpuMemory } from "@bifrost/shared";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { settings } from "#server/features/terraform/domain/topology.js";
import { title as plainTitle, type Place } from "#server/features/handoff/domain/context.js";
import { bullet, code, type DocInput } from "#server/features/handoff/domain/doc-kit.js";
import { json } from "#server/features/handoff/domain/events.js";
import type { Starter } from "#server/features/handoff/domain/model.js";
import { renderTemplate } from "#server/features/handoff/domain/template.js";
import { hashComment, jsComment } from "#server/shared/escape.js";
import { computeDoc, computeEnv, computeSummary, readsSecrets } from "../compute-docs.js";
import { GoogleBlockHandoff } from "../contract.js";
import type { EnvMeanings } from "#server/blocks/contract/handoff.js";
import dockerfileTemplate from "./Dockerfile.tmpl" with { type: "text" };
import serverTemplate from "./server.mjs.tmpl" with { type: "text" };

const ENTRY = "server.mjs";

class CloudRunHandoff extends GoogleBlockHandoff {
  override readonly accessTrigger = "workflow";

  doc(input: DocInput): string {
    const s = settings.cloudRun(input.n);
    const { cpu, memoryMb } = cloudRunCpuMemory(s.size);
    return computeDoc(input, {
      what: "Container service on Cloud Run, with its own URL.",
      facts: [
        bullet("Image", s.image ? code(s.image) : "built by Google from this folder"),
        bullet("Container port", String(s.containerPort)),
        bullet("CPU and memory", `${cpu} vCPU and ${memoryMb} MiB`),
        bullet("Instances", `from ${s.minInstances} to ${s.maxInstances}`),
      ],
      family: s.image ? null : "node",
      localRun: [`PORT=${s.containerPort} node ${ENTRY}`],
      codeNotes: s.image ? [] : [`The image comes from the ${code("Dockerfile")}. You can change the language, as long as the container listens on the port in ${code("PORT")}.`],
      publicAccess: s.publicAccess,
      decisions: ["Size CPU, memory and instances with real load", "Decide who can call it and how it checks each request"],
    });
  }

  summary(t: Topology, n: NamedNode): string {
    return computeSummary(t, n);
  }

  override starter(t: Topology, n: NamedNode, place: Place): Starter {
    const env = computeEnv(t, n, place);
    const view = {
      label: n.label,
      summary: computeSummary(t, n),
      hasEnv: env.length > 0,
      env: env.map((e) => ({ name: e.key, meaning: e.meaning })),
      secrets: readsSecrets(env),
    };
    return {
      entry: ENTRY,
      files: [
        { path: ENTRY, content: renderTemplate(serverTemplate, view, jsComment) },
        { path: "package.json", content: json({ name: n.tfName.replace(/_/g, "-"), private: true, type: "module", scripts: { start: `node ${ENTRY}` } }) },
        { path: "Dockerfile", content: renderTemplate(dockerfileTemplate, { label: n.label, port: settings.cloudRun(n).containerPort }, hashComment) },
      ],
    };
  }

  override placeholder(n: NamedNode): boolean | undefined {
    return (settings.cloudRun(n).image ? false : undefined);
  }

  override env(): EnvMeanings {
    return { URL: (to) => ({ meaning: `URL of ${plainTitle(to)}`, example: "https://service-example.a.run.app" }) };
  }
}

export const cloudRunHandoff = new CloudRunHandoff();
