import { describe, expect, test } from "bun:test";
import { tokenizeLine, type Token } from "../src/terraform/highlight";

const kinds = (tokens: Token[]): string[] => tokens.filter((t) => t.text.trim()).map((t) => `${t.kind}:${t.text.trim()}`);

describe("terraform highlighter", () => {
  test("tokens always rebuild the original line", () => {
    for (const line of ['resource "aws_s3_bucket" "b" {', '  name = "${var.project}-x" # c', "  count = 2", '  path = "a\\"b"'])
      expect(tokenizeLine(line).map((t) => t.text).join("")).toBe(line);
  });

  test("top-level keywords, nested blocks and keys", () => {
    expect(kinds(tokenizeLine('resource "aws_s3_bucket" "b" {'))).toEqual(["keyword:resource", 'string:"aws_s3_bucket"', 'string:"b"', "plain:{"]);
    expect(kinds(tokenizeLine("  lifecycle {"))).toEqual(["block:lifecycle", "plain:{"]);
    expect(kinds(tokenizeLine("  enabled = true"))).toEqual(["key:enabled", "plain:=", "literal:true"]);
  });

  test("interpolations split strings, references and numbers", () => {
    expect(kinds(tokenizeLine('  name = "${var.project}-api"'))).toEqual(["key:name", "plain:=", 'string:"', "interp:${var.project}", 'string:-api"']);
    expect(kinds(tokenizeLine("  arn = aws_iam_role.fn.arn"))).toEqual(["key:arn", "plain:=", "ref:aws_iam_role", "plain:.", "ref:fn", "plain:.", "ref:arn"]);
    expect(kinds(tokenizeLine("  memory_size = 512"))).toEqual(["key:memory_size", "plain:=", "number:512"]);
  });

  test("comments run to the end of the line", () => {
    expect(kinds(tokenizeLine("  # WARNING: x = 1"))).toEqual(["comment:# WARNING: x = 1"]);
    expect(kinds(tokenizeLine("a // b"))).toEqual(["plain:a", "comment:// b"]);
  });
});
