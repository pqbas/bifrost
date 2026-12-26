import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseDiagram, type Diagram, type DiagramNode, type TerraformFile } from "@bifrost/shared";
import { generateTerraform } from "../../../src/features/terraform/domain/generate.js";
import { edge, emptyWorkspace, node } from "../../fixtures.js";

const EXAMPLES = join(import.meta.dir, "../../../../../examples/architectures");

const file = (files: TerraformFile[], name: string): string => files.find((x) => x.name === name)?.content ?? "";
const flat = (s: string): string => s.replace(/ {2,}/g, " ");
const withNodes = (nodes: Diagram["nodes"], edges: Diagram["edges"] = []): Diagram => ({ ...emptyWorkspace(), nodes, edges });
const withProps = (n: DiagramNode, properties: DiagramNode["properties"]): DiagramNode => ({ ...n, properties } as DiagramNode);

function generate(nodes: Diagram["nodes"], edges: Diagram["edges"] = []) {
  const tf = generateTerraform(withNodes(nodes, edges));
  return { ...tf, main: flat(file(tf.files, "main.tf")), wiring: flat(file(tf.files, "wiring.tf")), names: tf.files.map((f) => f.name) };
}

describe("example architectures", () => {
  const examples = readdirSync(EXAMPLES).filter((f) => f.endsWith(".json"));

  test("there are at least four examples", () => {
    expect(examples.length).toBeGreaterThanOrEqual(4);
  });

  for (const name of examples)
    test(`${name} parses and generates without warnings`, () => {
      const parsed = parseDiagram(JSON.parse(readFileSync(join(EXAMPLES, name), "utf8")));
      if (!parsed.ok) throw new Error(parsed.error);
      const tf = generateTerraform(parsed.diagram);
      expect(tf.warnings).toEqual([]);
      expect(file(tf.files, "wiring.tf")).not.toContain("WARNING");
    });

  for (const name of examples)
    test(`${name} never declares a backend, since the deploy workspace adds its own`, () => {
      const parsed = parseDiagram(JSON.parse(readFileSync(join(EXAMPLES, name), "utf8")));
      if (!parsed.ok) throw new Error(parsed.error);
      for (const f of generateTerraform(parsed.diagram).files) expect(f.content).not.toMatch(/^\s*backend\s+"/m);
    });
});

describe("networking", () => {
  test("serverless-only diagrams need no network file", () => {
    expect(generate([node("f", "lambda"), node("t", "dynamodb")], [edge("f", "t")]).names).not.toContain("network.tf");
  });

  test("networked blocks use the default VPC and subnets in zones with current instance types", () => {
    const { names, files } = generate([node("d", "rds", "Db")]);
    expect(names).toContain("network.tf");
    const network = flat(file(files, "network.tf"));
    expect(network).toContain('data "aws_vpc" "default"');
    expect(network).toContain("values = data.aws_ec2_instance_type_offerings.default.locations");
  });

  test("a Lambda that reaches RDS joins the VPC with its own security group", () => {
    const { main, wiring, warnings } = generate([node("f", "lambda", "Api"), node("d", "rds", "Db")], [edge("f", "d")]);
    expect(main).toContain("vpc_config {");
    expect(main).toContain("security_group_ids = [aws_security_group.api.id]");
    expect(main).toContain("AWSLambdaVPCAccessExecutionRole");
    expect(wiring).toContain("security_group_id = aws_security_group.db.id");
    expect(wiring).toContain("referenced_security_group_id = aws_security_group.api.id");
    expect(wiring).toContain("from_port = 5432");
    expect(warnings).toEqual([]);
  });

  test("a VPC Lambda that also calls public APIs gets a NAT warning", () => {
    const { warnings } = generate([node("f", "lambda", "Api"), node("d", "rds", "Db"), node("q", "sqs", "Jobs")], [edge("f", "d"), edge("f", "q")]);
    expect(warnings[0]?.message).toContain("NAT gateway");
  });

  test("a Lambda without network targets stays out of the VPC", () => {
    expect(generate([node("f", "lambda"), node("b", "s3")], [edge("f", "b")]).main).not.toContain("vpc_config");
  });
});

describe("compute", () => {
  test("EC2 gets an AMI from SSM, an instance profile, user data with env vars and SSM access", () => {
    const { main, wiring } = generate([withProps(node("v", "ec2", "Web"), { kind: "ec2", openToInternet: true }), node("c", "redis", "Cache")], [edge("v", "c")]);
    expect(main).toContain("al2023-ami-kernel-default-x86_64");
    expect(main).toContain('instance_type = "t3.micro"');
    expect(main).toContain('resource "aws_iam_instance_profile" "web"');
    expect(main).toContain("AmazonSSMManagedInstanceCore");
    expect(main).toContain("CACHE_REDIS_HOST=${aws_elasticache_cluster.cache.cache_nodes[0].address}");
    expect(main).toContain('resource "aws_vpc_security_group_ingress_rule" "web_public"');
    expect(wiring).toContain("from_port = 6379");
  });

  test("Graviton instance types use the arm64 AMI and their own subnet filter", () => {
    const { main } = generate([withProps(node("v", "ec2", "Web"), { kind: "ec2", instanceType: "t4g.small" })]);
    expect(main).toContain("al2023-ami-kernel-default-arm64");
    expect(main).toContain('values = ["t4g.small"]');
    expect(main).not.toContain("web_public");
  });

  test("Fargate gets cluster, task definition with a public image, task and execution roles and a service", () => {
    const { main } = generate([withProps(node("s", "fargate", "Web"), { kind: "fargate", size: "512/1024", desiredCount: 2 }), node("t", "sns", "Events")], [edge("s", "t")]);
    for (const r of ['resource "aws_ecs_cluster" "web"', 'resource "aws_ecs_task_definition" "web"', 'resource "aws_ecs_service" "web"', 'resource "aws_iam_role" "web_execution"'])
      expect(main).toContain(r);
    expect(main).toContain('image = "public.ecr.aws/nginx/nginx:stable"');
    expect(main).toContain('cpu = "512"');
    expect(main).toContain('memory = "1024"');
    expect(main).toContain("desired_count = 2");
    expect(main).toContain('name = "EVENTS_TOPIC_ARN"');
    expect(main).toContain('["sns:Publish"]');
  });

  test("Fargate on another port with the placeholder image warns", () => {
    expect(generate([withProps(node("s", "fargate"), { kind: "fargate", containerPort: 8080 })]).warnings[0]?.message).toContain("port 80");
  });
});

describe("load balancer", () => {
  const { main, wiring } = generate(
    [node("lb", "alb", "Front"), node("v", "ec2", "Vm"), node("s", "fargate", "Svc"), node("f", "lambda", "Fn")],
    [edge("lb", "v"), edge("lb", "s"), edge("lb", "f")],
  );

  test("the first target is the listener default, the rest get path rules", () => {
    expect(main).toContain("target_group_arn = aws_lb_target_group.front_to_vm.arn");
    expect(wiring).toContain('resource "aws_lb_listener_rule" "front_to_svc"');
    expect(wiring).toContain('values = ["/svc", "/svc/*"]');
    expect(wiring).toContain('resource "aws_lb_listener_rule" "front_to_fn"');
  });

  test("targets get the right target type and wiring", () => {
    expect(wiring).toContain('target_type = "instance"');
    expect(wiring).toContain('target_type = "ip"');
    expect(wiring).toContain('target_type = "lambda"');
    expect(wiring).toContain('resource "aws_lb_target_group_attachment" "front_to_vm"');
    expect(wiring).toContain('principal = "elasticloadbalancing.amazonaws.com"');
    expect(wiring).toContain("referenced_security_group_id = aws_security_group.front.id");
    expect(main).toContain("target_group_arn = aws_lb_target_group.front_to_svc.arn");
    expect(main).toContain("depends_on = [aws_lb_listener_rule.front_to_svc]");
  });

  test("a load balancer without targets answers with a fixed response", () => {
    expect(generate([node("lb", "alb")]).main).toContain('type = "fixed-response"');
  });

  test("API Gateway proxies to the load balancer over HTTP", () => {
    const { wiring: w } = generate([node("api", "apiGateway"), node("lb", "alb", "Front")], [edge("api", "lb")]);
    expect(w).toContain('integration_type = "HTTP_PROXY"');
    expect(w).toContain('integration_uri = "http://${aws_lb.front.dns_name}"');
  });
});

describe("data", () => {
  test("RDS keeps its password in Secrets Manager and destroys cleanly", () => {
    const { main } = generate([node("d", "rds", "Db")]);
    expect(main).toContain("manage_master_user_password = true");
    expect(main).not.toMatch(/^ password =/m);
    expect(main).toContain('instance_class = "db.t4g.micro"');
    expect(main).toContain("skip_final_snapshot = true");
    expect(main).toContain("deletion_protection = false");
    expect(main).toContain("publicly_accessible = false");
  });

  test("compute gets the RDS connection env vars and secret read access", () => {
    const { main } = generate([node("f", "lambda"), node("d", "rds", "Db")], [edge("f", "d")]);
    expect(main).toContain("DB_DB_SECRET_ARN = aws_db_instance.db.master_user_secret[0].secret_arn");
    expect(main).toContain('["secretsmanager:GetSecretValue"]');
  });

  test("Redis is a single small node", () => {
    const { main } = generate([node("c", "redis", "Cache")]);
    expect(main).toContain('node_type = "cache.t4g.micro"');
    expect(main).toContain("num_cache_nodes = 1");
  });

  test("S3 uses a unique prefix, force_destroy and optional versioning", () => {
    const { main } = generate([withProps(node("b", "s3", "Files"), { kind: "s3", versioning: true })]);
    expect(main).toContain("bucket_prefix");
    expect(main).toContain("force_destroy = true");
    expect(main).toContain('resource "aws_s3_bucket_versioning" "files"');
    expect(generate([withProps(node("b", "s3"), { kind: "s3", bucketName: "my-bucket" })]).main).toContain('bucket = "my-bucket"');
  });

  test("S3 -> Lambda: one bucket notification plus an invoke permission", () => {
    const { main, wiring } = generate([node("b", "s3", "Files"), node("f", "lambda", "Fn")], [edge("b", "f")]);
    expect(main).toContain('resource "aws_s3_bucket_notification" "files"');
    expect(main).toContain('events = ["s3:ObjectCreated:*"]');
    expect(wiring).toContain('principal = "s3.amazonaws.com"');
  });
});

describe("messaging and orchestration", () => {
  test("SNS fans out to SQS with raw delivery and a queue policy, and to Lambda with a permission", () => {
    const { main, wiring } = generate([node("t", "sns", "Topic"), node("q", "sqs", "Jobs"), node("f", "lambda", "Fn")], [edge("t", "q"), edge("t", "f")]);
    expect(wiring).toContain('protocol = "sqs"');
    expect(wiring).toContain("raw_message_delivery = true");
    expect(wiring).toContain('protocol = "lambda"');
    expect(main).toContain('resource "aws_sqs_queue_policy" "jobs"');
    expect(main).toContain('"aws:SourceArn" = aws_sns_topic.topic.arn');
  });

  test("SNS to a FIFO queue is rejected", () => {
    const { warnings, wiring } = generate([node("t", "sns"), withProps(node("q", "sqs"), { kind: "sqs", fifo: true })], [edge("t", "q")]);
    expect(warnings[0]?.edgeIds).toEqual(["t-q"]);
    expect(wiring).not.toContain("resource ");
  });

  test("EventBridge creates a bus and a rule, and routes to Lambda, SQS and Step Functions", () => {
    const { main, wiring } = generate(
      [node("b", "eventbridge", "Bus"), node("f", "lambda", "Fn"), node("q", "sqs", "Jobs"), node("s", "stepFunctions", "Flow")],
      [edge("b", "f"), edge("b", "q"), edge("b", "s")],
    );
    expect(main).toContain('resource "aws_cloudwatch_event_bus" "bus"');
    expect(main).toContain('source = ["bifrost.app"]');
    expect(wiring).toContain('principal = "events.amazonaws.com"');
    expect(wiring.match(/resource "aws_cloudwatch_event_target"/g)).toHaveLength(3);
    expect(wiring).toContain('resource "aws_iam_role" "bus_to_flow"');
    expect(main).toContain('"aws:SourceArn" = aws_cloudwatch_event_rule.bus.arn');
  });

  test("an EventBridge bus without targets warns", () => {
    expect(generate([node("b", "eventbridge")]).warnings[0]?.message).toContain("no targets");
  });

  test("Step Functions reads its definition from the code folder with each Lambda ARN as a template variable", () => {
    const { main } = generate([node("s", "stepFunctions", "Flow"), node("a", "lambda", "First"), node("b", "lambda", "Second")], [edge("s", "a"), edge("s", "b")]);
    expect(main).toContain('definition = templatefile("${path.module}/${var.code_dir}/flow/definition.asl.json", {');
    expect(main).toContain("first_arn = aws_lambda_function.first.arn");
    expect(main).toContain("second_arn = aws_lambda_function.second.arn");
    expect(main).toContain('["lambda:InvokeFunction"]');
    expect(generate([node("s", "stepFunctions")]).main).toContain('templatefile("${path.module}/${var.code_dir}/step-functions/definition.asl.json", {})');
  });

  test("compute can publish, put events and start executions", () => {
    const { main } = generate(
      [node("f", "lambda", "Fn"), node("t", "sns", "Topic"), node("b", "eventbridge", "Bus"), node("s", "stepFunctions", "Flow")],
      [edge("f", "t"), edge("f", "b"), edge("f", "s")],
    );
    expect(main).toContain("TOPIC_TOPIC_ARN = aws_sns_topic.topic.arn");
    expect(main).toContain("BUS_EVENT_BUS_NAME = aws_cloudwatch_event_bus.bus.name");
    expect(main).toContain("FLOW_STATE_MACHINE_ARN = aws_sfn_state_machine.flow.arn");
  });
});

describe("AI", () => {
  test("Textract and Bedrock only add permissions to the caller", () => {
    const { main, names } = generate([node("f", "lambda", "Fn"), node("x", "textract"), node("m", "bedrock")], [edge("f", "x"), edge("f", "m")]);
    expect(main).toContain('"textract:DetectDocumentText"');
    expect(main).toContain("arn:aws:bedrock:${var.aws_region}::foundation-model/amazon.nova-micro-v1:0");
    expect(main).toContain('BEDROCK_MODEL_ID = "amazon.nova-micro-v1:0"');
    expect(main).not.toContain('resource "aws_textract');
    expect(names).not.toContain("network.tf");
  });

  test("a cross-region inference profile grants the profile and the model in any region", () => {
    const { main } = generate(
      [node("f", "ec2", "Vm"), withProps(node("m", "bedrock"), { kind: "bedrock", modelId: "us.anthropic.claude-haiku-4-5-20251001-v1:0" })],
      [edge("f", "m")],
    );
    expect(main).toContain("inference-profile/us.anthropic.claude-haiku-4-5-20251001-v1:0");
    expect(main).toContain("arn:aws:bedrock:*::foundation-model/anthropic.claude-haiku-4-5-20251001-v1:0");
  });

  test("an AI block without callers warns", () => {
    expect(generate([node("x", "textract")]).warnings[0]?.message).toContain("nothing is granted");
  });
});

describe("invalid edges", () => {
  test("receivers never call out, and compute needs a load balancer to reach compute", () => {
    const { warnings } = generate(
      [node("d", "rds", "Db"), node("f", "lambda", "Fn"), node("v", "ec2", "Vm"), node("s", "s3", "Files"), node("q", "sqs", "Q")],
      [edge("d", "f"), edge("f", "v"), edge("s", "q")],
    );
    expect(warnings.map((w) => w.edgeIds[0])).toEqual(["d-f", "f-v", "s-q"]);
    expect(warnings[0]?.message).toContain("doesn't call other services");
    expect(warnings[1]?.message).toContain("Load Balancer");
    expect(warnings[2]?.message).toContain("S3 only notifies");
  });
});
