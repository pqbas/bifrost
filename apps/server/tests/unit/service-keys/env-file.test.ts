import { describe, expect, test } from "bun:test";
import { formatEnvFile, parseEnvFile, type SavedKey } from "../../../src/features/service-keys/domain/env-file.js";
import { InvalidState } from "../../../src/shared/errors.js";

const openai = (nodeId: string, value: string): SavedKey => ({ nodeId, service: "openai", value });

describe("keys .env file", () => {
  test("has one readable variable per key, numbered when a service repeats", () => {
    const keys: SavedKey[] = [openai("a", "sk-one"), { nodeId: "s", service: "stripe", value: "sk_live_1" }, openai("b", "sk-two")];
    const text = formatEnvFile(keys);
    expect(text.split("\n").filter((l) => l && !l.startsWith("#"))).toEqual(["OPENAI_API_KEY=sk-one", "STRIPE_SECRET_KEY=sk_live_1", "OPENAI_API_KEY_2=sk-two"]);
    expect(parseEnvFile(text)).toEqual(keys);
  });

  test("any allowed value survives the round trip", () => {
    const printable = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join("").trim();
    const values = [printable, 'a "quoted" \\ $HOME `id` #x', "it's", "postgres://u:p@h/db?sslmode=require&x=1", "\\", '"', "a=b", "# block=z service=openai"];
    const keys = values.map((v, i) => openai(`n${i}`, v));
    expect(parseEnvFile(formatEnvFile(keys))).toEqual(keys);
  });

  test("a shell reads special characters literally", () => {
    const value = 'p"a\\s$HOME`id`\'w';
    const line = formatEnvFile([openai("a", value)]).split("\n").find((l) => l.startsWith("OPENAI_API_KEY="));
    const out = Bun.spawnSync(["/bin/sh", "-c", `${line}\nprintf %s "$OPENAI_API_KEY"`], { env: { PATH: "/usr/bin:/bin", HOME: "/nope" } });
    expect(out.stdout.toString()).toBe(value);
  });

  test("a badly quoted value is refused without showing it", () => {
    const parse = () => parseEnvFile('# block=a service=openai\nOPENAI_API_KEY="sk-secret');
    expect(parse).toThrow(InvalidState);
    expect(parse).not.toThrow("sk-secret");
  });
});
