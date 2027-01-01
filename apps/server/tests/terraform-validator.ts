import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const LOCK_FILE = ".terraform.lock.hcl";
const pluginCache = process.env.TF_PLUGIN_CACHE_DIR ?? join(tmpdir(), "bifrost-tf-plugin-cache");

/** Set BIFROST_TF_VALIDATE=1 to run the tests that need Terraform and download providers. */
export const validateEnabled = process.env.BIFROST_TF_VALIDATE === "1";
export const terraformBin = validateEnabled ? (process.env.BIFROST_TERRAFORM_BIN ?? Bun.which("terraform") ?? Bun.which("tofu")) : null;
export const VALIDATE_TIMEOUT_MS = 300_000;

function offlineEnv(dataDir: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(AWS|TF|GOOGLE|GCLOUD|CLOUDSDK)_/.test(k)) env[k] = v;
  return {
    ...env,
    AWS_CONFIG_FILE: "/dev/null",
    AWS_SHARED_CREDENTIALS_FILE: "/dev/null",
    AWS_EC2_METADATA_DISABLED: "true",
    TF_PLUGIN_CACHE_DIR: pluginCache,
    // Without a lock file, init downloads again and overwrites the cached provider that other validations are running.
    TF_PLUGIN_CACHE_MAY_BREAK_DEPENDENCY_LOCK_FILE: "1",
    TF_DATA_DIR: dataDir,
    TF_IN_AUTOMATION: "1",
    TF_INPUT: "0",
    CHECKPOINT_DISABLE: "1",
  };
}

interface Providers {
  dataDir: string;
  /** Null when the configuration has no providers, since init then writes no lock file. */
  lock: string | null;
}

/** Runs `terraform validate` with no credentials, with one init for each set of providers. */
export class TerraformValidator {
  private readonly inits = new Map<string, Promise<Providers>>();
  private initQueue: Promise<unknown> = Promise.resolve();

  constructor(private readonly root: string) {}

  async validate(dir: string): Promise<string> {
    const { dataDir, lock } = await this.providersFor(dir, await Bun.file(join(dir, "versions.tf")).text());
    if (lock !== null && !(await Bun.file(join(dir, LOCK_FILE)).exists())) await Bun.write(join(dir, LOCK_FILE), lock);
    const { code, out } = await this.run(dir, ["validate", "-no-color"], dataDir);
    if (code !== 0) throw new Error(`terraform validate failed in ${dir}:\n${out}`);
    return out;
  }

  private providersFor(dir: string, versions: string): Promise<Providers> {
    const key = new Bun.CryptoHasher("sha256").update(versions).digest("hex").slice(0, 16);
    const known = this.inits.get(key);
    if (known) return known;
    const dataDir = join(this.root, `.terraform-${key}`);
    const next = this.initQueue.then(async () => {
      await mkdir(pluginCache, { recursive: true });
      const { code, out } = await this.run(dir, ["init", "-backend=false", "-no-color"], dataDir);
      if (code !== 0) throw new Error(`terraform init failed in ${dir}:\n${out}`);
      const lock = Bun.file(join(dir, LOCK_FILE));
      return { dataDir, lock: (await lock.exists()) ? await lock.text() : null };
    });
    this.initQueue = next.catch(() => undefined);
    this.inits.set(key, next);
    return next;
  }

  private async run(cwd: string, args: string[], dataDir: string): Promise<{ code: number; out: string }> {
    const proc = Bun.spawn([terraformBin ?? "terraform", ...args], { cwd, env: offlineEnv(dataDir), stdout: "pipe", stderr: "pipe" });
    const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
    return { code, out: `${stdout}${stderr}` };
  }
}
