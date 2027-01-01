import { cloudOfKind, DEFAULT_PROVIDER, externalServiceBaseUrl, externalServiceKeyLabel, externalServiceLabel, type CloudProvider, type RuntimeFamily } from "@bifrost/shared";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { incoming, settings } from "#server/features/terraform/domain/topology.js";
import { title as plainTitle, type TriggerKind } from "#server/features/handoff/domain/context.js";
import { bullet, code, header, identity, sections, statusLine, title, todo, type DocInput } from "#server/features/handoff/domain/doc-kit.js";
import { markdown } from "#server/shared/escape.js";
import { BlockHandoff, type EnvMeanings, type HintBuilder, type SdkHints } from "../contract/handoff.js";
import { allServiceClouds, cloudsOfService, EXTERNAL_SERVICE_CLOUDS, partsOfService } from "./clouds.js";
import type { CloudWords } from "./model.js";

class ExternalServiceHandoff extends BlockHandoff<TriggerKind> {
  override readonly buildRank = 1;

  doc(input: DocInput): string {
    const { t, n } = input;
    const s = settings.externalService(n);
    const url = externalServiceBaseUrl(s);
    const keyLabel = externalServiceKeyLabel(s);
    const users = incoming(t, n, "access");
    const words = this.wordsFor(t, n);
    const both = cloudsOfService(t, n).length > 1;
    return sections(
      header(input, markdown(`${externalServiceLabel(s)}, an API outside ${words.outside}. Its ${keyLabel} lives in ${both ? "one secret per cloud, in" : "a"} ${words.store}${both ? "" : " secret"}, never in code, Terraform or environment variables.`)),
      [
        identity(input, [bullet("API", markdown(externalServiceLabel(s))), ...(url ? [bullet("Base URL", code(url))] : [])]),
        statusLine(input, "config"),
      ].join("\n"),
      "## How the key gets there",
      markdown(
        `The ${keyLabel} is saved once in the Bifrost app, which keeps it on the computer where it was saved, outside the project folder. On each deploy Terraform creates the empty secret${both ? "s" : ""} and Bifrost then writes the key into ${both ? "them" : "it"} with ${words.writer}, so the key is never in the Terraform code or state. Deploy stays blocked until the key is saved.`,
      ),
      "## Who uses it",
      users.length
        ? users.map((c) => `- ${title(c.from)}, with read access to this secret only and the secret ${EXTERNAL_SERVICE_CLOUDS[cloudOfKind(c.from.kind) ?? DEFAULT_PROVIDER].words.reference}${url ? " and base URL" : ""} in environment variables.`).join("\n")
        : "Nothing in the diagram uses it yet.",
      "## Open decisions",
      [
        todo(`Decide who owns the ${keyLabel} and how often it is rotated. To rotate it, save the new key in the app and deploy`),
        todo("Set spending limits or usage alerts in the service's own dashboard"),
        todo("Never log the key or return it in a response"),
      ].join("\n"),
    );
  }

  summary(t: Topology, n: NamedNode): string {
    return `Its ${externalServiceKeyLabel(settings.externalService(n))} lives in ${this.wordsFor(t, n).store}.`;
  }

  override cloud(t: Topology, n: NamedNode): CloudProvider {
    return cloudsOfService(t, n)[0] ?? DEFAULT_PROVIDER;
  }

  override env(): EnvMeanings {
    return {
      ...Object.assign({}, ...allServiceClouds().map((part) => part.handoff.env)),
      BASE_URL: (to: NamedNode) => ({ meaning: `Base URL of ${plainTitle(to)}`, example: externalServiceBaseUrl(settings.externalService(to)) ?? "" }),
    };
  }

  override sdk(): SdkHints {
    return { node: this.hintsOf("node"), python: this.hintsOf("python") };
  }

  private hintsOf(family: RuntimeFamily): HintBuilder {
    return (env, to) => allServiceClouds().flatMap((part) => part.handoff.sdk?.[family](env, to) ?? []);
  }

  private wordsFor(t: Topology, n: NamedNode): Omit<CloudWords, "reference"> {
    const words = partsOfService(t, n).map((part) => part.words);
    const [only, ...others] = words;
    if (only && !others.length) return only;
    return {
      outside: words.map((w) => w.outside).join(" and "),
      store: words.map((w) => `${w.store} in ${w.outside}`).join(" and "),
      writer: "the CLI of each cloud",
    };
  }
}

export const externalServiceHandoff = new ExternalServiceHandoff();
