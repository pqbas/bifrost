import { cloudFunctionsFamily } from "@bifrost/shared";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { settings } from "#server/features/terraform/domain/topology.js";
import { title as plainTitle, type Place } from "#server/features/handoff/domain/context.js";
import { bullet, code, type DocInput } from "#server/features/handoff/domain/doc-kit.js";
import { json } from "#server/features/handoff/domain/events.js";
import type { Starter } from "#server/features/handoff/domain/model.js";
import { renderTemplate } from "#server/features/handoff/domain/template.js";
import { jsComment, pyDocstring } from "#server/shared/escape.js";
import { computeDoc, computeEnv, computeSummary, readsSecrets } from "../compute-docs.js";
import { GoogleBlockHandoff } from "../contract.js";
import type { EnvMeanings } from "#server/blocks/contract/handoff.js";
import nodeTemplate from "./index.mjs.tmpl" with { type: "text" };
import pythonTemplate from "./main.py.tmpl" with { type: "text" };

const NODE_ENTRY = "index.mjs";
const PYTHON_ENTRY = "main.py";

class CloudFunctionsHandoff extends GoogleBlockHandoff {
  override readonly accessTrigger = "workflow";

  doc(input: DocInput): string {
    const s = settings.cloudFunctions(input.n);
    const family = cloudFunctionsFamily(s.runtime);
    return computeDoc(input, {
      what: "Function on Cloud Functions (2nd gen), with its own URL.",
      facts: [
        bullet("Runtime", code(s.runtime)),
        bullet("Entry point", `${code(s.entryPoint)}, exported by ${code(input.entry ?? "")}`),
        bullet("Memory", `${s.memoryMb} MiB`),
        bullet("Timeout", `${s.timeoutSeconds} s`),
        bullet("Instances", `up to ${s.maxInstances}`),
      ],
      family,
      localRun:
        family === "python"
          ? ["pip install -r requirements.txt", `functions-framework --target ${s.entryPoint} --port 8080`]
          : ["pnpm install", `pnpm exec functions-framework --target=${s.entryPoint} --port=8080`],
      codeNotes: [
        `Add dependencies to ${code(family === "python" ? "requirements.txt" : "package.json")}, and Google installs them when it builds.`,
        "If you rename the exported function, also change the entry point in the block properties.",
      ],
      publicAccess: s.publicAccess,
      decisions: [`Tune memory (${s.memoryMb} MiB) and timeout (${s.timeoutSeconds} s) with real measurements`, "Make event processing safe to repeat, because the same event can arrive more than once"],
    });
  }

  summary(t: Topology, n: NamedNode): string {
    return computeSummary(t, n);
  }

  override starter(t: Topology, n: NamedNode, place: Place): Starter {
    const s = settings.cloudFunctions(n);
    const env = computeEnv(t, n, place);
    const view = {
      label: n.label,
      summary: computeSummary(t, n),
      hasEnv: env.length > 0,
      env: env.map((e) => ({ name: e.key, meaning: e.meaning })),
      secrets: readsSecrets(env),
      entryPoint: s.entryPoint,
    };
    if (cloudFunctionsFamily(s.runtime) === "python")
      return {
        entry: PYTHON_ENTRY,
        files: [
          { path: PYTHON_ENTRY, content: renderTemplate(pythonTemplate, view, pyDocstring) },
          { path: "requirements.txt", content: "functions-framework==3.*\n" },
        ],
      };
    return {
      entry: NODE_ENTRY,
      files: [
        { path: NODE_ENTRY, content: renderTemplate(nodeTemplate, view, jsComment) },
        {
          path: "package.json",
          content: json({ name: n.tfName.replace(/_/g, "-"), private: true, type: "module", main: NODE_ENTRY, dependencies: { "@google-cloud/functions-framework": "^3.0.0 || ^4.0.0" } }),
        },
      ],
    };
  }

  override env(): EnvMeanings {
    return { URL: (to) => ({ meaning: `URL of ${plainTitle(to)}`, example: "https://function-example.a.run.app" }) };
  }
}

export const cloudFunctionsHandoff = new CloudFunctionsHandoff();
