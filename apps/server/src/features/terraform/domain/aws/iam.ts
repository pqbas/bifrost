import { pascal } from "@bifrost/shared";
import { attr, call, list, obj, raw, str, strList, type Item, type Value } from "../hcl.js";
import type { Connection, NamedNode } from "../model.js";
import { named, ref, resource, type Addressable } from "../topology.js";

export const IAM_ROLE_NAME_MAX = 64;

export const statementIdOf = (n: NamedNode): string => pascal(n.tfName);

export function statement(sid: string, actions: string[], resources: Value[], condition?: Value): Value {
  const entries: Array<[string, Value]> = [
    ["Sid", str(sid)],
    ["Effect", str("Allow")],
    ["Action", strList(actions)],
    ["Resource", resources.length === 1 && resources[0] ? resources[0] : list(resources)],
  ];
  if (condition) entries.push(["Condition", condition]);
  return obj(entries);
}

export const policyDocument = (statements: Value[]): Value =>
  call("jsonencode", obj([["Version", str("2012-10-17")], ["Statement", list(statements)]]));

export const servicePrincipalPolicy = (service: string, sid: string, action: string, resource: Value, sourceArn: Value): Value =>
  obj([
    ["Sid", str(sid)],
    ["Effect", str("Allow")],
    ["Principal", obj([["Service", str(service)]])],
    ["Action", str(action)],
    ["Resource", resource],
    ["Condition", obj([["ArnEquals", obj([["aws:SourceArn", sourceArn]])]])],
  ]);

export const assumeRolePolicy = (service: string): Value =>
  call(
    "jsonencode",
    obj([
      ["Version", str("2012-10-17")],
      [
        "Statement",
        list([
          obj([
            ["Effect", str("Allow")],
            ["Principal", obj([["Service", str(service)]])],
            ["Action", str("sts:AssumeRole")],
          ]),
        ]),
      ],
    ]),
  );

export function roleResources(owner: Addressable, name: string, service: string, statements: Value[], suffix = ""): Item[] {
  const roleName = name.includes("${") ? raw(`substr("${name}", 0, ${IAM_ROLE_NAME_MAX})`) : str(name.slice(0, IAM_ROLE_NAME_MAX));
  const items: Item[] = [resource("aws_iam_role", owner, [attr("name", roleName), attr("assume_role_policy", assumeRolePolicy(service))], suffix)];
  if (statements.length)
    items.push(
      resource(
        "aws_iam_role_policy",
        owner,
        [attr("name", roleName), attr("role", ref("aws_iam_role", named(owner, suffix), "id")), attr("policy", policyDocument(statements))],
        suffix,
      ),
    );
  return items;
}

export const managedPolicy = (owner: Addressable, suffix: string, roleSuffix: string, arn: string): Item =>
  resource(
    "aws_iam_role_policy_attachment",
    owner,
    [attr("role", ref("aws_iam_role", named(owner, roleSuffix), "name")), attr("policy_arn", str(arn))],
    suffix,
  );

export function lambdaPermission(c: Connection, principal: string, sourceArn: Value): Item {
  return resource("aws_lambda_permission", c, [
    attr("statement_id", str(`AllowInvokeFrom${statementIdOf(c.from)}`)),
    attr("action", str("lambda:InvokeFunction")),
    attr("function_name", ref("aws_lambda_function", c.to, "function_name")),
    attr("principal", str(principal)),
    attr("source_arn", sourceArn),
  ]);
}
