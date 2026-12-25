import { describe, expect, test } from "bun:test";
import { validateProperties, type Diagram, type DiagramNode, type TerraformFile } from "@bifrost/shared";
import { generateTerraform } from "../../../src/features/terraform/domain/generate.js";
import { edge, emptyWorkspace, node } from "../../fixtures.js";

const withNodes = (nodes: Diagram["nodes"], edges: Diagram["edges"] = []): Diagram => ({ ...emptyWorkspace(), nodes, edges });
const withProps = (n: DiagramNode, properties: DiagramNode["properties"]): DiagramNode => ({ ...n, properties } as DiagramNode);
const flat = (files: TerraformFile[], name: string): string => (files.find((f) => f.name === name)?.content ?? "").replace(/ {2,}/g, " ");

describe("SQS robustness defaults", () => {
  test("every queue gets a dead-letter queue with a redrive policy", () => {
    const tf = generateTerraform(withNodes([node("q", "sqs", "Jobs")]));
    const main = flat(tf.files, "main.tf");
    expect(main).toContain('resource "aws_sqs_queue" "jobs_dlq"');
    expect(main).toContain('name = "${var.project}-jobs-dlq"');
    expect(main).toContain("message_retention_seconds = 1209600");
    expect(main).toContain("deadLetterTargetArn = aws_sqs_queue.jobs_dlq.arn");
    expect(main).toContain("maxReceiveCount = 5");
    expect(flat(tf.files, "outputs.tf")).toContain("aws_sqs_queue.jobs_dlq.url");
  });

  test("the dead-letter queue can be turned off and the receive count changed", () => {
    expect(flat(generateTerraform(withNodes([withProps(node("q", "sqs", "Jobs"), { kind: "sqs", deadLetterQueue: false })])).files, "main.tf")).not.toContain("jobs_dlq");
    expect(flat(generateTerraform(withNodes([withProps(node("q", "sqs", "Jobs"), { kind: "sqs", maxReceiveCount: 3 })])).files, "main.tf")).toContain("maxReceiveCount = 3");
  });

  test("a FIFO queue gets a FIFO dead-letter queue", () => {
    const main = flat(generateTerraform(withNodes([withProps(node("q", "sqs", "Jobs"), { kind: "sqs", fifo: true, queueName: "jobs.fifo" })])).files, "main.tf");
    expect(main).toContain('name = "jobs-dlq.fifo"');
  });

  test("the event source mapping reports partial batch failures with the queue batch settings", () => {
    const wiring = flat(
      generateTerraform(withNodes([withProps(node("q", "sqs", "Jobs"), { kind: "sqs", batchSize: 50, batchWindowSeconds: 5 }), node("w", "lambda", "Worker")], [edge("q", "w")])).files,
      "wiring.tf",
    );
    expect(wiring).toContain("batch_size = 50");
    expect(wiring).toContain("maximum_batching_window_in_seconds = 5");
    expect(wiring).toContain('function_response_types = ["ReportBatchItemFailures"]');
  });

  test("batch settings follow the AWS limits", () => {
    expect(validateProperties({ kind: "sqs", batchSize: 50 }).batchWindowSeconds).toContain("al menos 1 s");
    expect(validateProperties({ kind: "sqs", fifo: true, batchSize: 20 }).batchSize).toContain("hasta 10");
    expect(validateProperties({ kind: "sqs", fifo: true, batchWindowSeconds: 2 }).batchWindowSeconds).toContain("FIFO");
    expect(validateProperties({ kind: "sqs", maxReceiveCount: 0 }).maxReceiveCount).toBeDefined();
    expect(validateProperties({ kind: "sqs", batchSize: 50, batchWindowSeconds: 1 })).toEqual({});
  });
});
