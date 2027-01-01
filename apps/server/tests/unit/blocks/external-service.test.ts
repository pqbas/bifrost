import { describe, expect, test } from "bun:test";
import { blockLabel, checkConnection, parseBlockProperties, type Diagram, type DiagramNode } from "@bifrost/shared";
import { generateTerraform } from "../../../src/features/terraform/domain/generate.js";
import { emptyManifest } from "../../../src/features/handoff/domain/model.js";
import { planHandoff } from "../../../src/features/handoff/domain/sync.js";
import { edge, emptyWorkspace, node } from "../../fixtures.js";

const withNodes = (nodes: Diagram["nodes"], edges: Diagram["edges"] = []): Diagram => ({ ...emptyWorkspace(), nodes, edges });
const service = (id: string, properties?: Record<string, unknown>, name?: string): DiagramNode =>
  ({ ...node(id, "externalService", name), ...(properties ? { properties: { kind: "externalService", ...properties } } : {}) }) as DiagramNode;
const file = (d: Diagram, name: string): string => generateTerraform(d, { projectName: "Shop" }).files.find((f) => f.name === name)?.content ?? "";

describe("external service block", () => {
  test("only compute can point at it, and it calls nothing", () => {
    const lambda = { id: "f", kind: "lambda" as const };
    const ext = { id: "x", kind: "externalService" as const };
    expect(checkConnection(lambda, ext)).toEqual({ ok: true, kind: "access" });
    expect(checkConnection({ id: "v", kind: "ec2" }, ext)).toEqual({ ok: true, kind: "access" });
    expect(checkConnection(ext, lambda).ok).toBe(false);
    expect(checkConnection({ id: "b", kind: "s3" }, ext).ok).toBe(false);
  });

  test("validates the service, the https base URL and the secret name", () => {
    const parse = (p: Record<string, unknown>) => parseBlockProperties("externalService", { kind: "externalService", ...p });
    expect(parse({}).ok).toBe(true);
    expect(parse({ service: "stripe" }).ok).toBe(true);
    expect(parse({ service: "custom" }).ok).toBe(false);
    expect(parse({ service: "supabase" }).ok).toBe(false);
    expect(parse({ service: "custom", serviceName: "Resend", baseUrl: "https://api.resend.com" }).ok).toBe(true);
    expect(parse({ baseUrl: "http://api.example.com" }).ok).toBe(false);
    expect(parse({ baseUrl: "https://user:pass@api.example.com" }).ok).toBe(false);
    expect(parse({ baseUrl: "https://api.example.com/v1?key=1" }).ok).toBe(false);
    expect(parse({ service: "gemini" }).ok).toBe(false);
    expect(parse({ secretName: "shop/openai key" }).ok).toBe(false);
  });

  test("an unnamed block takes the name of its service", () => {
    expect(blockLabel(service("x"))).toBe("OpenAI");
    expect(blockLabel(service("x", { service: "anthropic" }))).toBe("Anthropic");
    expect(blockLabel(service("x", { service: "custom", serviceName: "Resend", baseUrl: "https://api.resend.com" }))).toBe("Resend");
    expect(blockLabel(service("x", { service: "stripe" }, "Payments"))).toBe("Payments");
  });

  test("Terraform creates an empty secret and grants the Lambda read access to it alone", () => {
    const d = withNodes([node("f", "lambda", "Chat"), service("x")], [edge("f", "x")]);
    const tf = generateTerraform(d, { projectName: "Shop" });
    const all = tf.files.map((f) => f.content).join("\n");
    expect(all).toContain('resource "aws_secretsmanager_secret" "openai"');
    expect(all).toContain("recovery_window_in_days = 0");
    expect(all).not.toContain("aws_secretsmanager_secret_version");
    expect(all).not.toContain("secret_string");
    expect(all).toContain('"secretsmanager:GetSecretValue"');
    expect(all).toContain("Resource = aws_secretsmanager_secret.openai.arn");
    expect(all).toContain("OPENAI_SECRET_ARN = aws_secretsmanager_secret.openai.arn");
    expect(all).toContain('OPENAI_BASE_URL   = "https://api.openai.com/v1"');
    expect(file(d, "outputs.tf")).toContain('output "openai_secret_arn"');
    expect(tf.warnings).toEqual([]);
  });

  test("warns when the Lambda sits in the VPC for a database and has no way out", () => {
    const d = withNodes([node("f", "lambda", "Chat"), service("x"), node("db", "rds", "Main")], [edge("f", "x"), edge("f", "db")]);
    const messages = generateTerraform(d).warnings.map((w) => w.message);
    expect(messages.some((m) => m.includes("can't call OpenAI or read the key from Secrets Manager") && m.includes("NAT gateway"))).toBe(true);
  });

  test("an unconnected service is flagged as unused", () => {
    expect(generateTerraform(withNodes([service("x")])).warnings.map((w) => w.message)).toEqual([
      'External service "OpenAI": no Lambda, EC2 or Fargate points at it, so nothing is granted.',
    ]);
  });

  test("the Lambda starter reads the key from Secrets Manager at runtime", () => {
    const plan = (runtime?: string) =>
      planHandoff({
        diagram: withNodes(
          [{ ...node("f", "lambda", "Chat"), ...(runtime ? { properties: { kind: "lambda", runtime } } : {}) } as DiagramNode, service("x", { service: "anthropic" })],
          [edge("f", "x")],
        ),
        projectName: "Shop",
        snapshot: { projectFolder: "/p", codeFolder: "/p/code", manifest: emptyManifest(), folders: {}, target: { region: null, account: null } },
      });
    const content = (p: ReturnType<typeof plan>, path: string) => p.write.writes.find((w) => w.path === path)?.content ?? "";
    const js = content(plan(), "code/chat/index.mjs");
    expect(js).toContain('import { SecretsManagerClient, GetSecretValueCommand } from "@aws-sdk/client-secrets-manager";');
    expect(js).toContain("function readSecret(secretArn)");
    expect(js).toContain("const ANTHROPIC_SECRET_ARN = process.env.ANTHROPIC_SECRET_ARN;");
    expect(js).toContain("const anthropicApiKey = await readSecret(ANTHROPIC_SECRET_ARN);");
    const py = content(plan("python3.13"), "code/chat/index.py");
    expect(py).toContain("def read_secret(secret_arn: str) -> str:");
    expect(py).toContain('_secrets_manager.get_secret_value(SecretId=secret_arn)["SecretString"]');
    expect(content(plan(), "code/anthropic/HANDOFF.md")).toContain("never in the Terraform code or state");
  });
});
