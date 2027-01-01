import { CODE_DIR, handlerParts, lambdaEntryCandidates, runtimeFamily, type LambdaSettings } from "@bifrost/shared";
import { codeFolder, codePathValue, missingFile, zipExcludes } from "#server/features/terraform/domain/code.js";
import { accessEnvironment } from "#server/features/terraform/domain/compute.js";
import { accessStatements } from "#server/features/terraform/domain/aws/compute.js";
import { attr, block, bool, comment, list, lit, num, obj, raw, str, type Item, type Value } from "#server/features/terraform/domain/hcl.js";
import { managedPolicy, roleResources, statement, statementIdOf } from "#server/features/terraform/domain/aws/iam.js";
import { HTTP_API_INTEGRATION_TIMEOUT_SECONDS } from "../api-gateway/terraform.js";
import { DEFAULT_SUBNET_IDS, reachesPrivateNetwork, securityGroup, securityGroupId } from "#server/features/terraform/domain/aws/network.js";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { incoming, interp, outgoing, ref, settings, title } from "#server/features/terraform/domain/topology.js";
import { AwsBlockTerraform, type AwsAccessGrant, type AwsNeed } from "../contract.js";
import type { Output } from "#server/blocks/contract/terraform.js";

const VPC_ACCESS_POLICY = "arn:aws:iam::aws:policy/service-role/AWSLambdaVPCAccessExecutionRole";

class LambdaTerraform extends AwsBlockTerraform {
  override readonly roleNoun = "Lambda";

  resources(t: Topology, fn: NamedNode): Item[] {
    const env = this.lambdaEnvironment(t, fn);
    const s = settings.lambda(fn);
    const inVpc = reachesPrivateNetwork(t, fn);
    const dependsOn = [raw(`aws_cloudwatch_log_group.${fn.tfName}`), raw(`aws_iam_role_policy.${fn.tfName}`)];
    if (inVpc) dependsOn.push(raw(`aws_iam_role_policy_attachment.${fn.tfName}_vpc`));
    return [
      block("resource", ["aws_cloudwatch_log_group", fn.tfName], [
        attr("name", str(`/aws/lambda/${fn.resourceName}`)),
        attr("retention_in_days", raw("var.log_retention_days")),
      ]),
      ...roleResources(fn, fn.resourceName, "lambda.amazonaws.com", this.lambdaStatements(t, fn)),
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
        attr("function_name", str(fn.resourceName)),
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

  outputs(n: NamedNode): Output[] {
    return [{ suffix: "function_name", value: ref("aws_lambda_function", n, "function_name"), description: `Function name of ${n.label}` }];
  }

  override warnings(t: Topology, fn: NamedNode): string[] {
    const out = this.shadowedEnvKeys(t, fn).map((key) => `${title(fn)}: ${key} is set by a connection, so the manual value is ignored.`);
    const s = settings.lambda(fn);
    const entries = this.lambdaEntryFiles(s);
    if (missingFile(t, fn, entries))
      out.push(`${title(fn)}: ${CODE_DIR}/${codeFolder(t, fn).slug}/ has no ${entries.join(" or ")} for the handler ${s.handler}, so the function fails on its first call.`);
    const timeout = s.timeoutSeconds;
    const behindApi = incoming(t, fn, "apiRoute").length > 0;
    if (behindApi && timeout > HTTP_API_INTEGRATION_TIMEOUT_SECONDS)
      out.push(`${title(fn)}: HTTP API requests time out after ${HTTP_API_INTEGRATION_TIMEOUT_SECONDS} s, so a ${timeout} s timeout only helps other callers.`);
    if (reachesPrivateNetwork(t, fn)) {
      const external = outgoing(t, fn, "access").filter((c) => c.to.kind === "externalService");
      if (external.length)
        out.push(
          `${title(fn)}: runs in the default VPC to reach the database, where it has no internet access, so it can't call ${external.map((c) => c.to.label).join(", ")} or read the key from Secrets Manager. Add a NAT gateway, or move the database calls to another function.`,
        );
      const publicApis = outgoing(t, fn, "access").filter((c) => c.to.kind !== "rds" && c.to.kind !== "redis" && c.to.kind !== "externalService");
      if (publicApis.length)
        out.push(
          `${title(fn)}: runs in the default VPC to reach the database, where it has no internet access, so calls to ${publicApis.map((c) => c.to.label).join(", ")} need a NAT gateway or VPC endpoints.`,
        );
    }
    return out;
  }

  override needs(_n: NamedNode): readonly AwsNeed[] {
    return ["archive", "logRetention", "codeDir"];
  }

  override grant(to: NamedNode): AwsAccessGrant {
    return {
      statements: [statement(`Invoke${statementIdOf(to)}`, ["lambda:InvokeFunction"], [ref("aws_lambda_function", to, "arn")])],
      env: [[`${to.envPrefix}_FUNCTION_NAME`, ref("aws_lambda_function", to, "function_name")]],
      summary: "lambda:InvokeFunction + function name env var",
    };
  }

  override securityGroup(t: Topology, n: NamedNode): boolean {
    return reachesPrivateNetwork(t, n);
  }

  private lambdaEntryFiles(s: LambdaSettings): string[] {
    return lambdaEntryCandidates(handlerParts(s.handler).file, runtimeFamily(s.runtime) === "python");
  }

  private lambdaStatements(t: Topology, fn: NamedNode): Value[] {
    const consumed = incoming(t, fn, "consumeQueue").map((c) =>
      statement(`ConsumeFrom${statementIdOf(c.from)}`, ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"], [ref("aws_sqs_queue", c.from, "arn")]),
    );
    return [
      statement("WriteOwnLogs", ["logs:CreateLogStream", "logs:PutLogEvents"], [str(`${interp("aws_cloudwatch_log_group", fn, "arn")}:*`)]),
      ...accessStatements(t, fn),
      ...consumed,
    ];
  }

  private shadowedEnvKeys(t: Topology, fn: NamedNode): string[] {
    const wired = new Set(accessEnvironment(t, fn).map(([key]) => key));
    return settings.lambda(fn).environment.filter((v) => wired.has(v.key)).map((v) => v.key);
  }

  private lambdaEnvironment(t: Topology, fn: NamedNode): Array<[string, Value]> {
    const wired = accessEnvironment(t, fn);
    const taken = new Set(wired.map(([key]) => key));
    const manual = settings.lambda(fn).environment.filter((v) => !taken.has(v.key)).map((v): [string, Value] => [v.key, lit(v.value)]);
    return [...wired, ...manual];
  }
}

export const lambdaTerraform = new LambdaTerraform();
