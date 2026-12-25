import { CODE_DIR, handlerParts, lambdaEntryCandidates, runtimeFamily, type LambdaSettings } from "@bifrost/shared";
import { codeFolder, codePathValue, missingFile, zipExcludes } from "../../../features/terraform/domain/code.js";
import { accessEnvironment, accessStatements } from "../../../features/terraform/domain/compute.js";
import { attr, block, bool, comment, list, lit, num, obj, raw, str, type Item, type Value } from "../../../features/terraform/domain/hcl.js";
import { managedPolicy, roleResources, statement } from "../../../features/terraform/domain/iam.js";
import { HTTP_API_INTEGRATION_TIMEOUT_SECONDS } from "../api-gateway/terraform.js";
import { DEFAULT_SUBNET_IDS, reachesPrivateNetwork, securityGroup, securityGroupId } from "../../../features/terraform/domain/network.js";
import type { NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import { incoming, interp, outgoing, ref, settings } from "../../../features/terraform/domain/topology.js";
import type { TerraformBehavior } from "../../model.js";
import { title } from "../../../features/terraform/domain/topology.js";

const VPC_ACCESS_POLICY = "arn:aws:iam::aws:policy/service-role/AWSLambdaVPCAccessExecutionRole";

export function lambdaEntryFiles(s: LambdaSettings): string[] {
  return lambdaEntryCandidates(handlerParts(s.handler).file, runtimeFamily(s.runtime) === "python");
}

function lambdaStatements(t: Topology, fn: NamedNode): Value[] {
  const consumed = incoming(t, fn, "consumeQueue").map((c) =>
    statement(`ConsumeFrom${c.from.statementId}`, ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"], [ref("aws_sqs_queue", c.from, "arn")]),
  );
  return [
    statement("WriteOwnLogs", ["logs:CreateLogStream", "logs:PutLogEvents"], [str(`${interp("aws_cloudwatch_log_group", fn, "arn")}:*`)]),
    ...accessStatements(t, fn),
    ...consumed,
  ];
}

export function shadowedEnvKeys(t: Topology, fn: NamedNode): string[] {
  const wired = new Set(accessEnvironment(t, fn).map(([key]) => key));
  return settings.lambda(fn).environment.filter((v) => wired.has(v.key)).map((v) => v.key);
}

function lambdaEnvironment(t: Topology, fn: NamedNode): Array<[string, Value]> {
  const wired = accessEnvironment(t, fn);
  const taken = new Set(wired.map(([key]) => key));
  const manual = settings.lambda(fn).environment.filter((v) => !taken.has(v.key)).map((v): [string, Value] => [v.key, lit(v.value)]);
  return [...wired, ...manual];
}

function resources(t: Topology, fn: NamedNode): Item[] {
  const env = lambdaEnvironment(t, fn);
  const s = settings.lambda(fn);
  const inVpc = reachesPrivateNetwork(t, fn);
  const dependsOn = [raw(`aws_cloudwatch_log_group.${fn.tfName}`), raw(`aws_iam_role_policy.${fn.tfName}`)];
  if (inVpc) dependsOn.push(raw(`aws_iam_role_policy_attachment.${fn.tfName}_vpc`));
  return [
    block("resource", ["aws_cloudwatch_log_group", fn.tfName], [
      attr("name", str(`/aws/lambda/${fn.awsName}`)),
      attr("retention_in_days", raw("var.log_retention_days")),
    ]),
    ...roleResources(fn, fn.awsName, "lambda.amazonaws.com", lambdaStatements(t, fn)),
    ...(inVpc ? [managedPolicy(fn, "_vpc", "", VPC_ACCESS_POLICY), ...securityGroup(fn, true)] : []),
    comment(`Code from ${CODE_DIR}/${codeFolder(t, fn).slug}/ in the project folder, scaffolded once by Bifrost and never overwritten.`),
    block("data", ["archive_file", fn.tfName], [
      attr("type", str("zip")),
      attr("source_dir", codePathValue(t, fn)),
      attr("output_path", str(`\${path.module}/build/${fn.tfName}.zip`)),
      attr("excludes", zipExcludes()),
      attr("exclude_symlink_directories", bool(true)),
    ]),
    block("resource", ["aws_lambda_function", fn.tfName], [
      attr("function_name", str(fn.awsName)),
      attr("role", ref("aws_iam_role", fn, "arn")),
      attr("runtime", str(s.runtime)),
      attr("handler", str(s.handler)),
      attr("filename", raw(`data.archive_file.${fn.tfName}.output_path`)),
      attr("source_code_hash", raw(`data.archive_file.${fn.tfName}.output_base64sha256`)),
      attr("memory_size", num(s.memoryMb)),
      attr("timeout", num(s.timeoutSeconds)),
      ...(env.length ? [block("environment", [], [attr("variables", obj(env))])] : []),
      ...(inVpc ? [block("vpc_config", [], [attr("subnet_ids", DEFAULT_SUBNET_IDS), attr("security_group_ids", list([securityGroupId(fn)]))])] : []),
      attr("depends_on", list(dependsOn)),
    ]),
  ];
}

function warnings(t: Topology, fn: NamedNode): string[] {
  const out = shadowedEnvKeys(t, fn).map((key) => `${title(fn)}: ${key} is set by a connection, so the manual value is ignored.`);
  const s = settings.lambda(fn);
  const entries = lambdaEntryFiles(s);
  if (missingFile(t, fn, entries))
    out.push(`${title(fn)}: ${CODE_DIR}/${codeFolder(t, fn).slug}/ has no ${entries.join(" or ")} for the handler ${s.handler}, so the function fails on its first call.`);
  const timeout = s.timeoutSeconds;
  const behindApi = incoming(t, fn, "apiRoute").length > 0;
  if (behindApi && timeout > HTTP_API_INTEGRATION_TIMEOUT_SECONDS)
    out.push(`${title(fn)}: HTTP API requests time out after ${HTTP_API_INTEGRATION_TIMEOUT_SECONDS} s, so a ${timeout} s timeout only helps other callers.`);
  if (reachesPrivateNetwork(t, fn)) {
    const publicApis = outgoing(t, fn, "access").filter((c) => c.to.kind !== "rds" && c.to.kind !== "redis");
    if (publicApis.length)
      out.push(
        `${title(fn)}: runs in the default VPC to reach the database, where it has no internet access, so calls to ${publicApis.map((c) => c.to.label).join(", ")} need a NAT gateway or VPC endpoints.`,
      );
  }
  return out;
}

export const lambdaTerraform: TerraformBehavior = {
  securityGroup: reachesPrivateNetwork,
  roleNoun: "Lambda",
  needs: ["archive", "logRetention", "codeDir"],
  grant: (to) => ({
    statements: [statement(`Invoke${to.statementId}`, ["lambda:InvokeFunction"], [ref("aws_lambda_function", to, "arn")])],
    env: [[`${to.envPrefix}_FUNCTION_NAME`, ref("aws_lambda_function", to, "function_name")]],
    summary: "lambda:InvokeFunction + function name env var",
  }),
  resources,
  warnings,
  outputs: (n) => [{ suffix: "function_name", value: ref("aws_lambda_function", n, "function_name"), description: `Function name of ${n.label}` }],
};
