import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import { FilePasswordCopies, removeCopyExcept, simulatedCopies, terraformCopies } from "../../../../src/features/deploy/google/adapters/password-copies.js";

let folder = "";
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "bifrost-copies-"));
});
afterEach(() => rm(folder, { recursive: true, force: true }));

function zip(entries: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const data = deflateRawSync(Buffer.from(text));
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, Buffer.from(name), data);
    centrals.push(central, Buffer.from(name));
    offset += 30 + name.length + data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

const state = (...resources: Array<[type: string, name: string, attributes?: Record<string, unknown>]>): string =>
  JSON.stringify({ version: 4, resources: resources.map(([type, name, attributes = {}]) => ({ mode: "managed", type, name, instances: [{ attributes }] })) });
const CLEAN = state(["google_secret_manager_secret", "db__password"], ["google_secret_manager_secret_version", "cache__auth"]);
const OLD = state(["google_sql_user", "db", { password: "old" }]);
const simulated = (...addresses: string[]) => ({ resources: addresses.map((address) => ({ address, type: address.split(".")[0] })), outputs: [] });

const write = (path: string, content: string | Buffer): Promise<number> => Bun.write(join(folder, "deploy", path), content);
const left = async (): Promise<string[]> => (await readdir(join(folder, "deploy"), { recursive: true, withFileTypes: true })).filter((d) => d.isFile()).map((d) => d.name).sort();

describe("old copies of the Cloud SQL password", () => {
  test("Terraform: deletes the backup and only the plans that hold one", async () => {
    await write("terraform.tfstate", CLEAN);
    await write("terraform.tfstate.backup", OLD);
    await write("runs/1/plan.tfplan", zip({ tfplan: "x", tfstate: CLEAN, "tfstate-prev": OLD }));
    await write("runs/1/main.tf", "");
    await write("runs/2/plan.tfplan", zip({ tfplan: "x", tfstate: CLEAN }));
    expect(await new FilePasswordCopies(terraformCopies).clean(folder)).toEqual([]);
    expect(await left()).toEqual(["main.tf", "plan.tfplan", "terraform.tfstate"]);
    expect(await Bun.file(join(folder, "deploy/runs/2/plan.tfplan")).exists()).toBe(true);
  });

  test("deletes nothing while the current state holds a password or can't be read", async () => {
    await write("terraform.tfstate.backup", OLD);
    for (const current of [OLD, "{", "{}"]) {
      await write("terraform.tfstate", current);
      expect(await new FilePasswordCopies(terraformCopies).clean(folder)).toEqual([]);
      expect(await left()).toHaveLength(2);
    }
  });

  test("a copy that can't be read is deleted, and a project without a deploy folder is fine", async () => {
    expect(await new FilePasswordCopies(terraformCopies).clean(folder)).toEqual([]);
    await write("terraform.tfstate.backup", "{");
    await write("runs/1/plan.tfplan", "not a zip");
    expect(await new FilePasswordCopies(terraformCopies).clean(folder)).toEqual([]);
    expect(await left()).toEqual([]);
  });

  test("simulated: every copy is attempted and the failures go from the backup to the newest plan", async () => {
    const old = simulated("random_password.db__password");
    await write("simulated-state.json", JSON.stringify(simulated("google_sql_database.db")));
    await write("simulated-state.json.backup", JSON.stringify(simulated("google_sql_user.db")));
    await write("runs/2/plan.tfplan", JSON.stringify({ changes: [], prior_state: old }));
    await write("runs/1/plan.tfplan", JSON.stringify({ changes: [], prior_state: old }));
    await write("runs/3/plan.tfplan", JSON.stringify({ changes: [] }));
    const plans = ["deploy/runs/1/plan.tfplan", "deploy/runs/2/plan.tfplan"];
    expect(await new FilePasswordCopies(simulatedCopies, removeCopyExcept(["backup", "plans"])).clean(folder)).toEqual(["deploy/simulated-state.json.backup", ...plans]);
    expect(await new FilePasswordCopies(simulatedCopies, removeCopyExcept(["plans"])).clean(folder)).toEqual(plans);
    expect(await left()).not.toContain("simulated-state.json.backup");
    expect(await new FilePasswordCopies(simulatedCopies).clean(folder)).toEqual([]);
    expect(await left()).toEqual(["plan.tfplan", "simulated-state.json"]);
  });
});
