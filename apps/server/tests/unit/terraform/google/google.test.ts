import { describe, expect, test } from "bun:test";
import { allowedTargets, kindsOfProvider, type Diagram, type DiagramNode } from "@bifrost/shared";
import { generateTerraform } from "../../../../src/features/terraform/domain/generate.js";
import type { GenerateOptions } from "../../../../src/features/terraform/domain/model.js";
import { edge, emptyWorkspace, node } from "../../../fixtures.js";

const GOOGLE = kindsOfProvider("gcp");

const diagram = (nodes: DiagramNode[], wires: Array<[string, string]> = [], extra: Partial<Diagram> = {}): Diagram => ({
  ...emptyWorkspace(),
  name: "Shop",
  nodes,
  edges: wires.map(([a, b]) => edge(a, b)),
  ...extra,
});

const everything = (): Diagram =>
  diagram(
    GOOGLE.map((k) => node(k, k)),
    GOOGLE.flatMap((from) => allowedTargets(from).filter((to) => to !== "externalService").map((to): [string, string] => [from, to])),
  );

const textOf = (d: Diagram, options?: GenerateOptions): string => generateTerraform(d, options).files.map((f) => f.content).join("\n");
const all = (text: string, pattern: RegExp): string[] => [...text.matchAll(pattern)].map((m) => m[1] ?? "");
const messages = (d: Diagram): string[] => generateTerraform(d).warnings.map((w) => w.message);
const apisOf = (text: string): string[] => all(text, /service\s+= "([a-z]+)\.googleapis\.com"/g).sort();

describe("Google Cloud Terraform", () => {
  test("a Google diagram has nothing of AWS, and the other way around", () => {
    const google = textOf(everything());
    expect(google).toContain('source  = "hashicorp/google"');
    expect(google).not.toMatch(/hashicorp\/aws|"aws_|aws_region/);
    const aws = textOf(diagram([node("f", "lambda")]));
    expect(aws).not.toMatch(/google|gcp_/);
  });

  test("google-beta is declared only for the API Gateway, drawn or still deployed", () => {
    const gateway = textOf(diagram([node("g", "gcpApiGateway"), node("r", "cloudRun")], [["g", "r"]]));
    expect(gateway).toMatch(/source\s+= "hashicorp\/google"/);
    expect(gateway).toMatch(/source\s+= "hashicorp\/google-beta"/);
    expect(gateway).toContain('provider "google-beta" {');
    expect(all(gateway, /resource "(\w+)" "\w+" \{\n\s+provider\s+= google-beta\n/g).sort()).toEqual(["google_api_gateway_api", "google_api_gateway_api_config", "google_api_gateway_gateway"]);

    const rest = diagram(everything().nodes.filter((n) => n.kind !== "gcpApiGateway"));
    expect(textOf(rest)).not.toContain("google-beta");
    expect(textOf(emptyWorkspace(), { clouds: ["gcp"], trackedTypes: ["google_pubsub_topic"] })).not.toContain("google-beta");
    expect(textOf(emptyWorkspace(), { clouds: ["gcp"], trackedTypes: ["google_api_gateway_gateway"] })).toContain('provider "google-beta" {');
    expect(textOf(emptyWorkspace(), { clouds: ["aws"], trackedTypes: ["google_api_gateway_gateway"] })).not.toContain("google");
  });

  test("the clouds asked for win over the diagram, so leftovers can be destroyed", () => {
    const only = textOf(diagram([node("f", "lambda"), node("r", "cloudRun")]), { clouds: ["gcp"] });
    expect(only).not.toMatch(/hashicorp\/aws|"aws_/);
    expect(textOf(emptyWorkspace(), { clouds: ["aws", "gcp"] })).toMatch(/hashicorp\/aws[\s\S]*hashicorp\/google/);
  });

  test("each block that calls others runs as its own account, with a valid unique id", () => {
    const long = "a very long name that does not fit anywhere at all";
    const text = textOf(diagram([node("a", "cloudRun", `${long} one`), node("b", "cloudRun", `${long} two`), node("c", "cloudFunctions", "x")]));
    const ids = all(text, /account_id\s+= "([^"]+)"/g);
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
    for (const id of ids) expect(id).toMatch(/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/);
  });

  test("no binding is wide or replaces the ones of others", () => {
    const text = textOf(everything());
    expect(text).not.toMatch(/roles\/(owner|editor)"|_iam_(policy|binding)"|compute@developer|google_service_account_key/);
  });

  test("a wire adds only its permission and removing it takes only that one", () => {
    const nodes = [node("r", "cloudRun", "Api"), node("q", "pubsub", "Jobs"), node("s", "cloudStorage", "Files")];
    const roles = (wires: Array<[string, string]>): string[] => all(textOf(diagram(nodes, wires)), /role\s+= "([^"]+)"/g).filter((r) => !/logWriter|artifactregistry|objectViewer/.test(r)).sort();
    expect(roles([])).toEqual([]);
    expect(roles([["r", "q"]])).toEqual(["roles/pubsub.publisher"]);
    expect(roles([["r", "q"], ["r", "s"]])).toEqual(["roles/pubsub.publisher", "roles/storage.objectUser"]);
  });

  test("two wires that need the same project role share one binding", () => {
    const text = textOf(diagram([node("r", "cloudRun", "Api"), node("a", "vertexAi", "One"), node("b", "vertexAi", "Two")], [["r", "a"], ["r", "b"]]));
    expect(all(text, /role\s+= "(roles\/aiplatform\.user)"/g)).toHaveLength(1);
  });

  test("only the balancer and public access open a service to everyone", () => {
    const service = (publicAccess: boolean): DiagramNode => ({ ...node("r", "cloudRun", "Api"), properties: { kind: "cloudRun", publicAccess } });
    const balancer: DiagramNode = { ...node("lb", "cloudLoadBalancing"), properties: { kind: "cloudLoadBalancing", domain: "api.example.com" } };
    expect(textOf(diagram([service(false), node("g", "gcpApiGateway")], [["g", "r"]]))).not.toContain("allUsers");
    expect(textOf(diagram([service(true)]))).toContain("allUsers");
    expect(textOf(diagram([service(false), balancer], [["lb", "r"]]))).toContain("allUsers");
  });

  test("only the APIs that the blocks need are enabled, and never disabled", () => {
    const text = textOf(diagram([node("q", "pubsub", "Jobs")]));
    expect(apisOf(text)).toEqual(["pubsub"]);
    expect(text).toMatch(/disable_on_destroy\s+= false/);
    expect(apisOf(textOf(diagram([node("r", "cloudRun")])))).toEqual(["artifactregistry", "cloudbuild", "cloudresourcemanager", "iam", "run", "storage"]);
  });

  test("one external service keeps its key in each cloud that calls it", () => {
    const text = textOf(diagram([node("f", "lambda", "Fn"), node("r", "cloudRun", "Api"), node("x", "externalService")], [["f", "x"], ["r", "x"]]));
    expect(text).toContain('output "openai_secret_arn"');
    expect(text).toContain('output "openai_secret_name"');
  });

  test("Cloud SQL gets a secret with no version, so Terraform never knows its password", () => {
    const text = textOf(diagram([node("r", "cloudRun", "Api"), node("d", "cloudSql", "Orders")], [["r", "d"]]));
    expect(all(text, /resource "(\w+)" "orders(?:__password)?"/g)).toEqual(["google_sql_database_instance", "google_sql_database", "google_secret_manager_secret"]);
    expect(text).not.toMatch(/hashicorp\/random|"random_password"|"google_sql_user"|"google_secret_manager_secret_version"|^\s*(password|password_wo|secret_data)\s*=/m);
    expect(text).toMatch(/"ORDERS_USER"[\s\S]{0,40}"app_user"/);
    for (const suffix of ["CONNECTION_NAME", "DATABASE", "PASSWORD_SECRET_NAME"]) expect(text).toContain(`"ORDERS_${suffix}"`);
    expect(all(text, /output "(orders_\w+)"/g)).toEqual(["orders_connection_name", "orders_password_secret_name"]);
    expect(text).toMatch(/output "orders_password_secret_name" \{[^}]*google_secret_manager_secret\.orders__password\.id/);
  });

  test("Memorystore keeps its secret version", () => {
    expect(textOf(diagram([node("c", "memorystore", "Cache")]))).toContain('resource "google_secret_manager_secret_version" "cache__auth"');
  });

  test("blocking warnings come first, refused wires before balancers with no domain", () => {
    const d = diagram([node("lb", "cloudLoadBalancing", "Front"), node("q", "pubsub", "Jobs"), node("s", "cloudStorage", "Files")], [["q", "s"]]);
    const warnings = generateTerraform(d).warnings;
    expect(warnings.map((w) => w.blocksDeploy)).toEqual([true, true, false, false, false]);
    expect(warnings[0]?.message).toStartWith('Pub/Sub "Jobs" -> Cloud Storage "Files": ');
    expect(warnings[1]?.message).toBe('Cloud Load Balancing "Front": add a domain. Google needs it to issue the HTTPS certificate.');
  });

  test("a block that nobody uses gets a warning that goes away with any wire", () => {
    const nodes = [node("q", "pubsub", "Jobs"), node("r", "cloudRun", "Api")];
    const unused = 'Pub/Sub "Jobs": no block uses it yet, so nothing is granted.';
    expect(messages(diagram(nodes))).toEqual([unused]);
    expect(messages(diagram(nodes, [["q", "r"]]))).toEqual([]);
  });

  test("a block in the zone of the other cloud gets one warning, unless a zone of its own cloud also holds it", () => {
    const zone = { position: { x: -10, y: -10 }, width: 100, height: 100 };
    const aws = { ...zone, id: "a", title: "Prod", provider: "aws" as const };
    const own = { ...zone, id: "g", title: "Google", provider: "gcp" as const };
    const nodes = [node("r", "cloudRun", "Api")];
    expect(messages(diagram(nodes, [], { zones: [{ ...zone, id: "n", title: "Generic" }, aws, { ...aws, id: "b", title: "Other" }] }))).toEqual([
      'Cloud Run "Api" is a Google Cloud block inside the AWS zone "Prod".',
    ]);
    expect(messages(diagram(nodes, [], { zones: [aws, own] }))).toEqual([]);
  });
});
