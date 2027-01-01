import { existsSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";

type Env = Record<string, string | undefined>;

const SHELL_TIMEOUT_MS = 4000;
const OPEN_MARK = "__BIFROST_PATH_BEGIN__";
const CLOSE_MARK = "__BIFROST_PATH_END__";
const PRINT_PATH_WITH_BRACED_VARIABLE = `printf '%s' "${OPEN_MARK}\${PATH}${CLOSE_MARK}"`;
const FALLBACK_SHELLS = ["/bin/zsh", "/bin/bash", "/bin/sh"];

export function knownToolDirs(home: string = homedir()): string[] {
  return [
    "/opt/homebrew/bin",
    "/opt/homebrew/sbin",
    "/usr/local/bin",
    "/usr/local/sbin",
    join(home, ".local/bin"),
    join(home, "bin"),
    join(home, ".bun/bin"),
    join(home, ".local/share/mise/shims"),
    join(home, ".asdf/shims"),
    join(home, ".tfenv/bin"),
    join(home, ".tenv/bin"),
    join(home, ".nix-profile/bin"),
    "/nix/var/nix/profiles/default/bin",
    "/run/current-system/sw/bin",
    "/opt/local/bin",
    "/usr/bin",
    "/bin",
    "/usr/sbin",
    "/sbin",
  ];
}

function accountShell(): string | undefined {
  try {
    return userInfo().shell ?? undefined;
  } catch {
    return undefined;
  }
}

function accountName(env: Env): string | undefined {
  if (env.USER) return env.USER;
  try {
    return userInfo().username;
  } catch {
    return undefined;
  }
}

function directoryServiceShell(user: string | undefined): string | undefined {
  if (!user || process.platform !== "darwin") return undefined;
  try {
    const out = Bun.spawnSync(["/usr/bin/dscl", ".", "-read", `/Users/${user}`, "UserShell"], { stdin: "ignore", stdout: "pipe", stderr: "ignore", timeout: 2000 });
    return out.stdout.toString().match(/UserShell:\s*(\S+)/)?.[1];
  } catch {
    return undefined;
  }
}

const isUsableShell = (shell: string | undefined): shell is string => !!shell && shell.startsWith("/") && existsSync(shell);

export function loginShell(env: Env = process.env): string {
  if (isUsableShell(env.SHELL)) return env.SHELL;
  const account = accountShell();
  if (isUsableShell(account)) return account;
  const directory = directoryServiceShell(accountName(env));
  if (isUsableShell(directory)) return directory;
  return FALLBACK_SHELLS.find(isUsableShell) ?? "/bin/sh";
}

export function parsePathProbe(out: string): string[] {
  const start = out.lastIndexOf(OPEN_MARK);
  const end = out.lastIndexOf(CLOSE_MARK);
  return start >= 0 && end > start ? out.slice(start + OPEN_MARK.length, end).split(":").filter(Boolean) : [];
}

async function pathPrintedByShell(shell: string, flags: string, env: Env): Promise<string[]> {
  try {
    const proc = Bun.spawn([shell, flags, PRINT_PATH_WITH_BRACED_VARIABLE], {
      stdin: "ignore",
      stdout: "pipe",
      stderr: "ignore",
      env: { ...env, SHELL: shell, BIFROST_PATH_PROBE: "1" } as Record<string, string>,
      timeout: SHELL_TIMEOUT_MS,
      killSignal: "SIGKILL",
    });
    const [out] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
    return parsePathProbe(out);
  } catch {
    return [];
  }
}

export async function loginShellPath(env: Env = process.env): Promise<string[]> {
  const shell = loginShell(env);
  const asInteractiveLogin = await pathPrintedByShell(shell, "-ilc", env);
  return asInteractiveLogin.length > 0 ? asInteractiveLogin : pathPrintedByShell(shell, "-lc", env);
}

export async function widenPath(env: Env = process.env, options: { force?: boolean; home?: string } = {}): Promise<string> {
  if (env.BIFROST_PATH_RESOLVED === "1" && !options.force) return env.PATH ?? "";
  const home = options.home ?? env.HOME ?? homedir();
  const dirs = [...(await loginShellPath(env)), ...(env.PATH ?? "").split(":"), ...knownToolDirs(home).filter((d) => existsSync(d))];
  env.PATH = [...new Set(dirs.filter((d) => d.startsWith("/")))].join(":");
  env.BIFROST_PATH_RESOLVED = "1";
  return env.PATH;
}

export function whichTool(command: string, env: Env = process.env): string | null {
  return Bun.which(command, { PATH: env.PATH ?? "" });
}
