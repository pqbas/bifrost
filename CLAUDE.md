# Bifrost

Local app to draw, deploy and watch AWS architecture on one diagram. See `README.md`.

## Run

1. `bun install` at the root.
2. `bun run dev` starts the API (http://127.0.0.1:4000) and the web (http://127.0.0.1:5173).
3. `bun run typecheck` and `bun test` must pass before handing off.

## Rules

- **Bun only:** never npm, pnpm, npx or `pnpm dlx`; use `bunx`.
  - This overrides the global pnpm-only rule.
- **No real cloud:** never run `terraform apply` or `destroy` against AWS.
  - Use the fakes in `apps/server/tests/` or `BIFROST_SIMULATED_CLOUD=1`.
- **No real GitHub from the app:** no real repos, invites or pushes in development.
  - Use `BIFROST_SIMULATED_GITHUB=1` or `SimulatedGitHub` in tests.
- **No real MCP setup:** never run `claude mcp add` or edit Claude configs.
  - `CLAUDE_CONFIG_DIR` does not isolate it.
- **No real install or data:** never touch `/Applications`, the installed app or `~/bifrost`.
  - Point `BIFROST_PROJECTS_DIR`, `BIFROST_DATA_DIR` and the other `BIFROST_*` dirs at a scratch folder.
- **Secrets:** never log, store or return AWS credentials or the API token.
- **Engineer code:** a file under `code/` changes only while its hash equals the starter Bifrost wrote.
- **Wires:** every wire passes `checkConnection` in `packages/shared/src/connections.ts`, in canvas, server and MCP.
- **MCP designs, people deploy:** the MCP never deploys, destroys or publishes to GitHub.
- **Terraform is BUSL:** never bundle or redistribute its binary.
- **Untouchable:** don't edit `art/`, `logo.gif` or `README.md` unless asked.
- **No side-stripe callouts:** never style a notice with a colored `border-left` or `border-right` accent.
- **Server imports:** import server modules with `#server/…`, never with `../../` or deeper.

## Shipping

- **Changes:** ship every change with the `subir-cambios` skill.
- **Releases:** bump `version` in the root and `apps/desktop` `package.json`, then push a matching `vX.Y.Z` tag.
- **One agent per task:** each new task gets a new subagent, and tasks on the same files run one after another.
