import { externalServiceKeyLabel, externalServiceLabel } from "@bifrost/shared";
import { SAMPLE_ACCOUNT } from "#server/features/handoff/domain/aws/context.js";
import { title, type Place } from "#server/features/handoff/domain/context.js";
import { grantedBy, unusedAccessTarget } from "#server/features/terraform/domain/aws/compute.js";
import { statement, statementIdOf } from "#server/features/terraform/domain/aws/iam.js";
import { tags } from "#server/features/terraform/domain/aws/resources.js";
import { attr, comment, lit, num, str, type Item } from "#server/features/terraform/domain/hcl.js";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { ref, resource, settings } from "#server/features/terraform/domain/topology.js";
import { keyVar, NODE_CALL, PYTHON_CALL, serviceOf } from "../external-service/calls.js";
import type { ExternalServiceClouds } from "../external-service/model.js";

function awsSecret(t: Topology, n: NamedNode): Item[] {
  const s = settings.externalService(n);
  return [
    comment(
      `Holds the ${externalServiceKeyLabel(s)}. The value is never in Terraform code or state: Bifrost puts it in the secret after apply, from the key saved in the app.\nRead access goes in the roles of: ${grantedBy(t, n)}.`,
    ),
    resource("aws_secretsmanager_secret", n, [
      attr("name", str(n.resourceName)),
      attr("description", lit(`${externalServiceKeyLabel(s)}${n.label === externalServiceLabel(s) ? "" : ` for ${n.label}`}, set by Bifrost`)),
      attr("recovery_window_in_days", num(0)),
      tags(n.resourceName),
    ]),
  ];
}

/** Keeps the key of an external service in Secrets Manager. */
export const awsExternalService: ExternalServiceClouds["aws"] = {
  outputSuffix: "secret_arn",
  outputValue: (n) => ref("aws_secretsmanager_secret", n, "arn"),
  outputDescription: (n) => `ARN of the secret with the key of ${n.label}`,
  secret: awsSecret,
  grant: (to) => {
    const arn = ref("aws_secretsmanager_secret", to, "arn");
    return {
      statements: [statement(`ReadKeyOf${statementIdOf(to)}`, ["secretsmanager:GetSecretValue"], [arn])],
      env: [`${to.envPrefix}_SECRET_ARN`, arn],
      permission: "secretsmanager:GetSecretValue",
    };
  },
  unused: (t, n) => unusedAccessTarget(t, n),
  words: { outside: "AWS", store: "Secrets Manager", writer: "the AWS CLI", reference: "ARN" },
  handoff: {
    arn: (name, place, account) => `arn:aws:secretsmanager:${place.region}:${account}:secret:${name}-AbCdEf`,
    env: {
      SECRET_ARN: (to: NamedNode, place: Place) => ({
        meaning: `ARN of the Secrets Manager secret with the ${externalServiceKeyLabel(settings.externalService(to))} of ${title(to)}. Read it at runtime, never log it`,
        example: `arn:aws:secretsmanager:${place.region}:${SAMPLE_ACCOUNT}:secret:${place.project}-${to.tfName.replace(/_/g, "-")}-AbCdEf`,
      }),
    },
    sdk: {
      node: (env, to) => [`const ${keyVar(to, "node")} = await readSecret(${env("SECRET_ARN")});`, ...NODE_CALL[serviceOf(to)](env("BASE_URL"), keyVar(to, "node"))],
      python: (env, to) => [`${keyVar(to, "python")} = read_secret(${env("SECRET_ARN")})`, ...PYTHON_CALL[serviceOf(to)](env("BASE_URL"), keyVar(to, "python"))],
    },
  },
};
