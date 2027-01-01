import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import type { DocInput } from "#server/features/handoff/domain/doc-kit.js";
import { AwsBlockHandoff } from "../contract.js";
import type { SdkHints } from "#server/blocks/contract/handoff.js";

class TextractHandoff extends AwsBlockHandoff {
  doc(_input: DocInput): null {
    return null;
  }

  summary(_t: Topology, _n: NamedNode): null {
    return null;
  }

  override sdk(): SdkHints {
    return {
      node: () => [
        'import { TextractClient, DetectDocumentTextCommand } from "@aws-sdk/client-textract";',
        'await new TextractClient({}).send(new DetectDocumentTextCommand({ Document: { S3Object: { Bucket: "...", Name: "doc.pdf" } } }));',
      ],
      python: () => ["import boto3", 'boto3.client("textract").detect_document_text(Document={"S3Object": {"Bucket": "...", "Name": "doc.pdf"}})'],
    };
  }
}

export const textractHandoff = new TextractHandoff();
