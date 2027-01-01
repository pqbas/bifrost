import { cloudOfResourceType, type CloudProvider, type TerraformFile } from "@bifrost/shared";
import type { ExpectedResource } from "./model.js";
import { scanResources } from "./scan.js";

export type NameVariables = Readonly<Record<string, string>>;

const NAME_ATTRIBUTE: Readonly<Record<string, string>> = {
  aws_lambda_function: "function_name",
  aws_s3_bucket: "bucket",
  aws_ecs_task_definition: "family",
  aws_elasticache_cluster: "cluster_id",
  aws_db_instance: "identifier",
  google_artifact_registry_repository: "repository_id",
  google_secret_manager_secret: "secret_id",
  google_api_gateway_api: "api_id",
  google_api_gateway_api_config: "api_config_id",
  google_api_gateway_gateway: "gateway_id",
};
const PREFIX_ATTRIBUTE = "bucket_prefix";
const PROJECT_DEFAULT = /^variable "project" \{[^}]*?^ *default *= "([^"]*)"/m;
const ESCAPED: Readonly<Record<string, string>> = { n: "\n", t: "\t", r: "\r" };

type Argument = string | number;

class Unresolvable extends Error {}

const FUNCTIONS: Readonly<Record<string, (args: readonly Argument[]) => string>> = {
  substr: ([value, offset, length]) => {
    if (typeof value !== "string" || typeof offset !== "number" || typeof length !== "number") throw new Unresolvable();
    return value.slice(offset, length < 0 ? undefined : offset + length);
  },
  trimsuffix: ([value, suffix]) => {
    if (typeof value !== "string" || typeof suffix !== "string") throw new Unresolvable();
    return suffix && value.endsWith(suffix) ? value.slice(0, -suffix.length) : value;
  },
  format: ([template, ...values]) => {
    if (typeof template !== "string") throw new Unresolvable();
    const text = template.replace(/%s/g, () => {
      const value = values.shift();
      if (value === undefined) throw new Unresolvable();
      return String(value);
    });
    if (values.length) throw new Unresolvable();
    return text;
  },
};

class NameExpression {
  private at = 0;

  constructor(
    private readonly source: string,
    private readonly variables: NameVariables,
  ) {}

  resolve(): string {
    const value = this.value();
    this.spaces();
    if (typeof value !== "string" || this.at !== this.source.length) throw new Unresolvable();
    return value;
  }

  private value(): Argument {
    this.spaces();
    if (this.source.charAt(this.at) === '"') return this.quoted();
    const number = this.take(/-?\d+/y);
    if (number) return Number(number);
    const name = this.take(/[a-z_][\w.]*/y);
    if (this.source.charAt(this.at) === "(") return this.call(name);
    const variable = name.startsWith("var.") ? this.variables[name.slice("var.".length)] : undefined;
    if (variable === undefined) throw new Unresolvable();
    return variable;
  }

  private call(name: string): string {
    const run = FUNCTIONS[name];
    if (!run) throw new Unresolvable();
    this.expect("(");
    const args = [this.value()];
    this.spaces();
    while (this.source.charAt(this.at) === ",") {
      this.at++;
      args.push(this.value());
      this.spaces();
    }
    this.expect(")");
    return run(args);
  }

  private quoted(): string {
    this.expect('"');
    let text = "";
    while (this.at < this.source.length) {
      const rest = this.source.slice(this.at, this.at + 3);
      if (rest === "$${" || rest === "%%{") {
        text += rest.slice(1);
        this.at += rest.length;
      } else if (rest.startsWith("${")) {
        this.at += 2;
        text += String(this.value());
        this.spaces();
        this.expect("}");
      } else if (rest.startsWith("%{")) throw new Unresolvable();
      else if (rest.startsWith("\\")) {
        const escaped = rest.charAt(1);
        text += ESCAPED[escaped] ?? escaped;
        this.at += 2;
      } else if (rest.startsWith('"')) {
        this.at++;
        return text;
      } else {
        text += rest.charAt(0);
        this.at++;
      }
    }
    throw new Unresolvable();
  }

  private take(pattern: RegExp): string {
    pattern.lastIndex = this.at;
    const found = pattern.exec(this.source)?.[0] ?? "";
    this.at += found.length;
    return found;
  }

  private spaces(): void {
    this.take(/\s*/y);
  }

  private expect(character: string): void {
    if (this.source.charAt(this.at) !== character) throw new Unresolvable();
    this.at++;
  }
}

export function resolveName(expression: string, variables: NameVariables): string | null {
  try {
    return new NameExpression(expression, variables).resolve();
  } catch (err) {
    if (err instanceof Unresolvable) return null;
    throw err;
  }
}

export const projectSlugIn = (files: readonly TerraformFile[]): string | null =>
  files.map((f) => PROJECT_DEFAULT.exec(f.content)?.[1]).find((name) => name !== undefined) ?? null;

function projectOf(files: readonly TerraformFile[]): NameVariables {
  const project = projectSlugIn(files);
  return project === null ? {} : { project };
}

export function expectedNames(cloud: CloudProvider, files: readonly TerraformFile[], placeVariables: NameVariables): ExpectedResource[] {
  const variables = { ...placeVariables, ...projectOf(files) };
  return scanResources(files).flatMap(({ address, type, expressions }) => {
    if (cloudOfResourceType(type) !== cloud) return [];
    const generatedEnd = type === "aws_s3_bucket" ? expressions.get(PREFIX_ATTRIBUTE) : undefined;
    const expression = generatedEnd ?? expressions.get(NAME_ATTRIBUTE[type] ?? "name");
    const name = expression === undefined ? null : resolveName(expression, variables);
    return name ? [{ address, type, name, prefix: generatedEnd !== undefined }] : [];
  });
}
