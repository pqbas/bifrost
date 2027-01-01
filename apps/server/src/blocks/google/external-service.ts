import { cloudOfKind, externalServiceKeyLabel } from "@bifrost/shared";
import { physical, title, type Place } from "#server/features/handoff/domain/context.js";
import { GCP_PROJECT_TEXT } from "#server/features/handoff/domain/google/context.js";
import { secretIdOf } from "#server/features/terraform/domain/google/names.js";
import { secretFullName, secretResource } from "#server/features/terraform/domain/google/resources.js";
import { notInUse } from "#server/features/terraform/domain/google/warnings.js";
import { comment, type Item } from "#server/features/terraform/domain/hcl.js";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { incoming, settings } from "#server/features/terraform/domain/topology.js";
import type { ExternalServiceClouds } from "../external-service/model.js";

function googleSecret(t: Topology, n: NamedNode): Item[] {
  const readers = incoming(t, n, "access").filter((c) => cloudOfKind(c.from.kind) === "gcp");
  return [
    comment(
      `Holds the ${externalServiceKeyLabel(settings.externalService(n))}. The value is never in Terraform code or state: Bifrost adds it as a version after apply, from the key saved in the app.\nOnly these can read it: ${readers.map((c) => c.from.label).join(", ") || "nobody yet"}.`,
    ),
    secretResource(n.tfName, secretIdOf(t, n)),
  ];
}

/** Keeps the key of an external service in Google Secret Manager. */
export const googleExternalService: ExternalServiceClouds["gcp"] = {
  outputSuffix: "secret_name",
  outputValue: (n) => secretFullName(n.tfName),
  outputDescription: (n) => `Secret with the key of ${n.label}`,
  secret: googleSecret,
  grant: (to) => ({
    roles: [{ role: "roles/secretmanager.secretAccessor", scope: { on: "secret", secret: secretFullName(to.tfName) } }],
    env: [`${to.envPrefix}_SECRET_NAME`, secretFullName(to.tfName)],
    permission: "roles/secretmanager.secretAccessor",
  }),
  unused: (t, n) => notInUse(t, n),
  apis: ["secretmanager"],
  words: { outside: "Google Cloud", store: "Secret Manager", writer: "the Google Cloud CLI", reference: "name" },
  handoff: {
    sdk: null,
    env: {
      SECRET_NAME: (to: NamedNode, place: Place) => ({
        meaning: `Full name of the Secret Manager secret with the ${externalServiceKeyLabel(settings.externalService(to))} of ${title(to)}. Read it at runtime, never log it`,
        example: `projects/${GCP_PROJECT_TEXT}/secrets/${physical(to, place).replace(/[^A-Za-z0-9_-]/g, "-")}`,
      }),
    },
  },
};
