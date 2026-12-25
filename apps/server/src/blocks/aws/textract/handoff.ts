import type { HandoffBehavior } from "../../model.js";

export const textractHandoff: HandoffBehavior = {
  sdk: {
    node: () => [
      'import { TextractClient, DetectDocumentTextCommand } from "@aws-sdk/client-textract";',
      'await new TextractClient({}).send(new DetectDocumentTextCommand({ Document: { S3Object: { Bucket: "...", Name: "doc.pdf" } } }));',
    ],
    python: () => ["import boto3", 'boto3.client("textract").detect_document_text(Document={"S3Object": {"Bucket": "...", "Name": "doc.pdf"}})'],
  },
};
