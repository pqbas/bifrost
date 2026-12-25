# Bifrost

Local web app to draw, deploy and watch cloud architecture on one diagram. The vision is in `README.md`.

## Tooling

- **Bun for everything:** package manager, workspaces, scripts and runtime.
  - Never use pnpm or npm here. This overrides the global pnpm-only rule for this repo.
  - Install with `bun install`. The lockfile is `bun.lock`.
  - Run one-off tools with `bunx`, never `npx` or `pnpm dlx`.
- **TypeScript only:** strict mode, shared settings in `tsconfig.base.json`.

## Run

1. `bun install` at the root.
2. `bun run dev` starts the backend and the frontend together.
   - Web: http://127.0.0.1:5173 (Vite proxies `/api` to the backend).
   - API: http://127.0.0.1:4000.
3. `bun run typecheck` and `bun test` must pass before handing off a change.
   - Web tests live in `apps/web/tests/`, pure logic only, typechecked by `apps/web/tests/tsconfig.json`.
   - `bun run test:terraform` generates every `examples/architectures/*.json` through the API and runs `terraform init -backend=false` plus `validate` with no AWS credentials.
     - It is off in `bun test` (about 30 s with cached providers) and skips when no terraform or tofu is found.
     - Providers are cached in `TF_PLUGIN_CACHE_DIR`, else `<tmpdir>/bifrost-tf-plugin-cache`. Run it after changing the generator.
4. The MCP server for AI agents is registered in `.mcp.json`, so Claude Code opened at the root offers it.
   - The MCP button in the top bar gives the user-scope `claude mcp add` command and the Claude Desktop JSON, so it works from any folder.
   - It needs `bun run dev` running and talks to `BIFROST_URL` (default http://127.0.0.1:4000).
   - `BIFROST_WEB_URL` (default http://127.0.0.1:5173) only builds the canvas links it returns.
5. `bun run app:build` builds the Mac app: `apps/desktop/dist/Bifrost_<version>-<build>_<arch>.dmg` and `dist/app.noindex/Bifrost.app`.
   - The built app lives in a `.noindex` folder and is moved out of the Tauri bundle folder, so Spotlight only lists the installed copy.
   - It needs Rust (`/opt/homebrew/opt/rustup/bin` or `~/.cargo/bin`) and takes a few minutes the first time.
   - `bun run --cwd apps/desktop binary` builds only the `bifrost` binary in `apps/desktop/.build/`.
   - `bun run app:install` builds, then quits Bifrost, replaces `/Applications/Bifrost.app`, clears quarantine and opens it.
     - Only the user runs it. Agents never touch `/Applications` or the real install.
   - The app is ad-hoc signed, not notarized: the first open needs System Settings → Privacy & Security → "Abrir de todos modos".
6. **Releases:** `.github/workflows/release.yml` builds the `.dmg` on a macOS runner and attaches it to a GitHub Release.
   - *Bump* `version` in the root and `apps/desktop` `package.json`, then push a tag `vX.Y.Z` that matches it.
   - The workflow fails if the tag and the versions differ, and it never signs or notarizes with Apple.
7. To check the packaged binary or app, isolate it so the real install stays untouched.
   - `BIFROST_APP_SUPPORT_DIR` replaces `~/Library/Application Support/com.bifrost.desktop`, `BIFROST_PORT` the app port 47210.
   - Launch the app as `Bifrost.app/Contents/MacOS/bifrost-app` with those env vars, never with `open`.
   - Stop what you started with `bifrost stop` and delete `~/Library/{WebKit,Caches}/com.bifrost.desktop` if a test run created them.

## Layout

- **`packages/shared`:** diagram model, block catalog and API contract, used by web and server.
  - **One module per block kind:** `src/blocks/aws/<kind>.ts` holds its spec, palette category, properties schema, defaults, validation and wiring with `defineBlock`.
    - `src/blocks/aws/index.ts` registers it, and `src/blocks/registry.ts` derives `BlockKind`, `BLOCK_KINDS` and the per-kind types from that record.
    - `blocks.ts`, `properties.ts`, `property-catalog.ts` and `connections.ts` are built from the definitions, so they need no edit for a new kind.
  - **Cloud provider seam:** `src/providers.ts` lists the providers (only `aws`) and every block definition names its `provider`.
    - A diagram may carry `provider`, and `providerOf` treats a missing one as `aws`, so old diagrams load unchanged.
    - `parseDiagram` refuses an unknown provider and nodes of another provider's kinds.
  - Block properties are sparse overrides stored per node, so a missing field means the default.
  - `src/naming.ts` derives Terraform identifiers and physical AWS names, shared by the generator and the editor.
  - `src/property-catalog.ts` describes every block property (type, values, range, default) for agents, with a test that keeps it in step with `properties.ts`.
  - `src/diagram-changes.ts` is the contract of diagram edit operations and live events, and `src/diagram-merge.ts` the three-way merge the canvas uses.
  - `src/connections.ts` holds the wiring rules: which kind connects to which, the connection kind and the Spanish reason when not.
    - `checkConnection` is the only source, used by the canvas on drop and by the generator's `wiring.ts`, so they never drift.
    - Property-dependent rules (SNS → FIFO SQS) live there too, and `invalidConnections` lists the saved wires it rejects.
  - Every route is scoped to a project: `/api/projects/:id`, `/api/projects/:id/diagram` and `/api/projects/:id/terraform`.
- **`apps/server`:** Bun.serve + Hono API, organized by feature with the `backend-layers` skill.
  - `src/main.ts` is the composition root and the only place that picks adapters.
  - `src/index.ts` is the package's public entry (`exports` in `package.json`), and other packages import only `@bifrost/server`.
  - `src/config.ts` is the only reader of environment variables.
  - Features never import each other in a cycle, and one feature reaches another only through its `domain/` or the regeneration module below.
  - `src/features/projects/`: create (empty or from a template), list, rename and delete projects, plus the legacy diagram import in `storage.ts`.
    - It learns each project's deployed resources and running operation through the `ProjectDeployments` port, implemented by `deploy/adapters/project-deployments.ts` from the deploy folder, never from AWS.
    - Delete answers 409 while a deploy operation runs, and for a project with deployed resources unless `?confirm=` carries its exact name.
  - `src/features/templates/`: serves `examples/architectures/*.json` as project templates at `/api/templates`, read by `TemplateFolder`.
    - The file name is the template id, the diagram `name` its title and a top-level `description` its one-line summary.
    - Adding a valid JSON file there adds a template, and `BIFROST_TEMPLATES_DIR` points elsewhere.
  - `src/features/diagram/`: `api/`, `services/`, `domain/` and `adapters/` folders.
    - `domain/changes.ts` applies edit operations (add, update, remove, connect, disconnect, layout) with the canvas rules, all or nothing, at `POST .../diagram/changes`.
    - `domain/layout.ts` places new blocks beside the blocks they connect to and lays a diagram out in layers.
    - Every save bumps `updatedAt`, which is the revision, and a PUT carrying `x-bifrost-base-revision` that is not the current one answers 409.
    - `adapters/memory-feed.ts` announces each save with its writer (`x-bifrost-writer`) over SSE at `.../diagram/events`.
  - `src/blocks/`: the server half of each block kind, in `aws/<kind>/terraform.ts`, `handoff.ts` and `index.ts`, registered in `aws/index.ts`.
    - `terraform.ts` holds its resources, outputs, warnings, access grant, network flags and the connection kinds it owns (SNS subscription, SQS consumer, API route).
    - `handoff.ts` holds its doc, summary, starter, sample event, SDK hints, ARN and env var meanings, with its `.tmpl` starter bodies next to it.
    - `registry.ts` looks kinds up for the generator and the handoff, and `providers.ts` gives each cloud its Terraform provider block.
    - Only `aws/index.ts` imports kind modules, and the feature code reads the registry inside functions, so imports never cycle.
  - `src/features/terraform/`: the pure generator in `domain/` and the file writer in `adapters/`, with no routes or services.
    - `domain/wiring.ts` classifies edges with the shared `checkConnection`, and `connections.ts`, `access.ts` and `network.ts` dispatch to each kind's `terraform` behavior.
    - Networked blocks use the account's default VPC through `network.tf` data sources, and edges open security group ports.
  - `src/features/artifacts/`: regenerates the Terraform and the handoff together, so neither feature depends on the other.
    - `services/regenerate.ts` runs on every save, rename, template import, GitHub sync and before every deploy run.
    - It also serves `/api/projects/:id/terraform`, a preview that writes nothing.
  - `src/features/deploy/`: plan, apply and destroy through the `TerraformRunner` and `AwsAccounts` ports in `domain/ports.ts`.
    - `adapters/terraform-cli.ts` and `aws-cli.ts` are the real ones, `simulated-cloud.ts` fakes AWS with `BIFROST_SIMULATED_CLOUD=1`.
    - Plan changes map back to blocks through the generator's line ranges in `domain/addresses.ts`, never through resource types.
    - A deploy (not destroy) answers 400 while the saved diagram has wires the rules reject, checked by `ensureDeployable` in `domain/rules.ts`.
    - `DeployService` takes the shared project lock and streams status and per-step log lines over SSE at `/api/projects/:id/deploy/events`.
    - `services/run-pipeline.ts` runs the steps in order, and `domain/pipeline.ts` builds and closes the step list of each run.
    - A failed or cancelled step halts the run and marks the rest skipped, and a failed apply still records the partial state.
  - `src/features/handoff/`: the engineer handoff, written by the artifacts module.
    - It learns the deployed region and account through the `DeployTargets` port, implemented by `deploy/adapters/deploy-targets.ts`.
    - `domain/sync.ts` plans the writes from the diagram and the files on disk, and `project-doc.ts` writes the project `HANDOFF.md`.
    - `domain/docs.ts`, `starters.ts`, `events.ts` and `hints.ts` dispatch to each kind's `handoff` behavior, with shared Markdown pieces in `doc-kit.ts`.
    - Starter bodies are `.tmpl` text assets in each kind's folder under `src/blocks/aws/`, rendered by the mini mustache in `domain/template.ts`.
    - Routes serve `/api/projects/:id/handoff`, `/handoff.zip` and `POST /handoff/:nodeId/open`, which opens the block folder through the `FolderOpener` port.
  - `src/features/github/`: publish a project to GitHub, invite collaborators, and pull or push through the `GitRepo` and `GitHubHost` ports in `domain/ports.ts`.
    - `adapters/git-cli.ts` runs git, `gh-cli.ts` uses the user's `gh` session, and `simulated-github.ts` fakes GitHub with local bare repos when `BIFROST_SIMULATED_GITHUB=1` (or `missing`, `logged-out`).
    - `domain/paths.ts` decides what is published and which changes are Bifrost's (docs, Terraform, manifest, pristine starters) versus engineer code.
    - Routes live under `/api/projects/:id/github`.
  - `src/features/agent/`: the MCP connection, at `/api/agent/*`.
    - `setup` builds the copy-ready Claude Code command and Claude Desktop config from the real Bun path (`BIFROST_BUN_BIN`), the MCP entry (`BIFROST_MCP_ENTRY`), the API port and the web URL (`BIFROST_WEB_URL`, else the host Vite forwards).
    - `agentObserver` watches requests carrying `x-bifrost-agent-session` and keeps sessions and the last action in `AgentPresence`, in memory, streamed over SSE at `/api/agent/events`.
    - A session counts as connected while its last request or heartbeat is under 45 s old, and a read never hides a write from the last 30 s.
  - `src/features/system/`: version info, the tools check (terraform or tofu, aws, gh) and drain at `/api/system`.
    - `ServerLifecycle` stops a drained server only once no project lock is held, so no deploy or GitHub operation runs.
    - `adapters/tool-path.ts` widens PATH and looks tools up.
    - Drain needs the `x-bifrost-control: 1` header and exists only in the packaged server.
  - `src/features/web/` serves the built frontend in the packaged server, with `index.html` for client routes.
  - `startServer` in `main.ts` is shared by `bun run dev` and `bifrost serve`, and `src/version.ts` reads the root `package.json` version plus the build stamp.
  - `src/storage/`: the project folder layout and `FileUnitOfWork`, which serializes use cases and writes on commit.
    - It holds no business logic and receives its adapters, such as `DeployTargets`, from `main.ts`.
  - `src/shared/project-locks.ts`: one lock per project shared by deploy and GitHub.
    - A deploy, destroy, approve, publish, pull or push on a busy project answers 409 with a Spanish message naming the running operation.
    - Other projects are never blocked.
  - `src/shared/diagram.ts` parses diagrams and turns a missing one into an empty diagram, for every feature.
    - `format.ts` checks `<projects>/.bifrost-format.json` on start, refuses a newer format and backs up then migrates an older one.
  - `src/features/access/`: the local API guard on every request, see the "Local API guard" rule.
    - `ApiAccess` in `domain.ts` holds the per-start token and the one-shot tickets, and `token-file.ts` writes the token to `<support>/tokens/api-<port>.token` (0600).
  - Domain errors map to HTTP only in `src/http-errors.ts`.
  - Tests live in `apps/server/tests/`, with in-memory fakes in `tests/fakes.ts`.
- **Projects on disk:** one folder per project under `~/bifrost`, or `BIFROST_PROJECTS_DIR` when set.
  - Each folder holds `project.json` (id, name, dates), `diagram.json`, the generated `terraform/` and `HANDOFF.md`, rewritten on every save.
  - `code/<block-slug>/` holds the engineer's code and a `HANDOFF.md` per block, and `code/.bifrost-code.json` records the hash of every starter file Bifrost wrote.
  - Lambda, Step Functions, EC2 and Fargate blocks get a working starter, and config blocks (SNS, SQS, EventBridge, DynamoDB, S3, RDS) only the doc.
  - Terraform reads the code through the `code_dir` variable, so the Lambda zip, the state machine definition and the EC2 user data come from that folder.
  - Renaming keeps the folder. Deleting moves it to `<root>/.trash/`, never erases it.
  - After "Publicar en GitHub" the folder is also a git working copy on `main`, with a `.gitignore`, a `README.md` and the repo link in `.git/bifrost-github.json`.
    - The repo holds `code/`, the `HANDOFF.md` files, `terraform/`, the README and `.gitignore`. `deploy/`, `project.json` and `diagram.json` stay out.
  - In development, point `BIFROST_PROJECTS_DIR` and `BIFROST_DATA_DIR` at a scratch folder so `~/bifrost` stays clean.
- **Deploy folder:** `<project>/deploy/` holds `settings.json` (profile, region, reviewPlan), `terraform.tfstate`, `.terraform.lock.hcl` and `deployment.json`.
  - Each run gets its own `deploy/runs/<id>/`, a snapshot generated from the saved diagram, so saves never touch a running deploy.
  - The run folder keeps the `.tf` files, its own copy of `code/` with a `code_dir` tfvars file, a local backend pointing at `../../terraform.tfstate`, `plan.tfplan`, `run.json` with its steps, and `log.ndjson` with one line per log entry tagged by step.
  - Only the last 8 runs are kept.
- **Legacy import:** on start, the server copies `apps/server/data/diagram.json` into a `Demo` project.
  - It renames the source to `diagram.json.migrated` only after verifying the copy, and a rerun is a no-op.
- **`apps/web`:** React + Vite + React Flow, dark-first with a light theme.
  - Design tokens and shared primitives live in `src/design/` (`tokens.css`, `base.css`), documented in `apps/web/DESIGN.md`.
  - `src/shell/` is the app shell: top bar, activity bar, status bar, resizable dock, command palette (`cmdk`) and hotkeys.
  - `/` is the projects home (`src/projects/`), a stacks table with status, resources, region, last run and repo, and `/projects/:id` opens the project view (`src/ProjectView.tsx`).
  - The project list carries each project's `lastRun` (from `ProjectDeployments`) and `repo` (from the `ProjectRepos` port, `github/adapters/linked-repos.ts`).
  - Routing is the History API in `src/router.ts`, with no router library.
  - Every API call goes through `src/http.ts`: `apiFetch` adds the token, `openEventStream` opens SSE with a fresh ticket per connection, and `downloadApiFile` downloads with a ticket.
  - `src/diagram/sync.ts` autosaves against the last revision and merges remote saves (SSE) and 409s with pending canvas edits, so changes from the MCP appear live and are never overwritten.
  - `src/canvas/connection-rules.ts` rejects invalid drops, and `ConnectionHint.tsx` shows the reason next to the pointer while dragging.
  - `src/inspector/` is the block properties side panel, opened by double-clicking a block or its toolbar button.
    - Each kind's form lives in `kinds/<kind>`, registered by kind in `kinds/index.tsx` (`BLOCK_FORMS`).
    - Lambda, SQS, DynamoDB and API Gateway have hand-written forms, and the rest declare field specs rendered by `kinds/spec-form.tsx`.
  - `src/deploy/` is the one-click Deploy flow: the top bar button, the confirm dialog, the Ejecuciones panel with the step pipeline, the SSE store and the marks painted on blocks and wires.
    - Each step expands to its own live log, and past runs open from the history with their logs.
    - While a generator warning has `blocksDeploy`, the Deploy button looks disabled, says why, and a click selects and frames the invalid wires.
  - `src/handoff/` is the Código or Entrega section of the inspector, the `</>` mark on blocks that still run starter code and the "Entrega .zip" top bar link.
  - `src/agent/` is the MCP button in the shared top bar (also "Conectar una IA por MCP" in ⌘K), its dialog with the snippets, the live status and the last action.
  - `src/system/ToolsCheck.tsx` lists missing required tools with how to install them, until dismissed for that set.
  - `src/github/` is the GitHub dock panel: the publish dialog, sync status with "Traer cambios" and "Subir cambios", and the team list with invites.
- **`apps/desktop`:** the Mac app, one `bifrost` binary (`bun build --compile`) plus a minimal Tauri v2 shell.
  - `cli/main.ts` holds the subcommands: `serve`, `mcp`, `app-start`, `status`, `stop`, `doctor`, `version`.
  - `cli/install.ts` copies the binary to `server/Versions/<version>-<build>/` and swaps the `Current` symlink in one rename, keeping 3 versions plus current, previous and running.
    - A version counts as installed only when its binary has the same SHA-256, so a corrupt or different copy is replaced.
  - `cli/control.ts` finds or starts the background server through `server/server.json` and `server.lock`, and asks a server of another version to drain.
  - It imports only the public entries `@bifrost/server` and `@bifrost/mcp`, never their internal files.
  - `serve` and `doctor` widen PATH with `widenPath` from `@bifrost/server`, since Finder launches get only `/usr/bin:/bin:/usr/sbin:/sbin` and often no `SHELL`.
    - It asks the login shell (`SHELL`, else the account's shell, else zsh) for its PATH with a timeout, then adds Homebrew, `~/.local/bin`, `~/.bun/bin`, mise, asdf and similar folders.
    - Bun's `Bun.which(cmd)` and `Bun.spawn` without `env` ignore a changed `process.env.PATH`, so look tools up with `whichTool` and pass `env` built from `process.env` to every spawn.
    - In the packaged server each tools check ("Revisar de nuevo") rescans the PATH, so a tool installed after launch is found without restarting.
  - `scripts/build-app.ts` builds the web, embeds it and the templates in the binary, renders the icon from `LogoMark` and runs `tauri build`.
    - It writes the UI's Content-Security-Policy (`scripts/csp.ts`) as a `<meta>` into the embedded `index.html`, all same-origin, with inline scripts allowed only by hash.
    - So the packaged server must never inject inline scripts into `index.html`, and Tauri's own `csp` in `tauri.conf.json` covers only the splash.
  - `src-tauri/src/main.rs` only runs `bifrost app-start`, navigates to the URL it prints, opens outside links in the browser and saves downloads to `~/Downloads`.
    - `src-tauri/src/links.rs` keeps in the window only the splash and the exact origin `app-start` returned, and hands the browser only http(s) links, never `file:`, `smb:` or other schemes.
    - Its tests run with `bun run --cwd apps/desktop test:shell` and before every `app:build`. The shell has no IPC capabilities.
  - The bundle id `com.bifrost.desktop` names the Application Support folder, so changing it orphans installs.
- **`apps/mcp`:** stdio MCP server (`@modelcontextprotocol/server` v2) so an AI agent designs diagrams in a running Bifrost.
  - `src/index.ts` is the public entry (`loadConfig`, `runMcp`) used by the desktop CLI.
  - `src/tools.ts` holds the tools, `src/bifrost-client.ts` the HTTP client and `src/catalog.ts` the block, connection and property catalog.
  - It goes only through the HTTP API, never project files, and tests run it against `createApp` with in-memory fakes.
  - It reads the API token on every call from `BIFROST_TOKEN_FILE`, else the token file of the port in `BIFROST_URL`, so a restarted server keeps working.
  - Each process sends a random session id and the AI client's name on every request, a heartbeat every 15 s (`src/presence.ts`) and a goodbye when stdin closes.
- **`examples/architectures/`:** test diagrams in the `diagram.json` format, checked by the generator tests to produce no warnings.
  - They double as project templates, and a new project gets its own copy, so editing it never changes the example.

## Rules

- **Visual style:** every screen, the canvas included, follows `apps/web/DESIGN.md`.
  - Colors, sizes and shadows come only from the tokens in `apps/web/src/design/tokens.css`.
  - A block's box, selection and handles hug its AWS icon, with the name and type below it.
  - Block icons are the official AWS Architecture Icons, unmodified, in `apps/web/src/canvas/aws-icons/`.
  - A new block kind adds its 64px service SVG there and maps it in `apps/web/src/canvas/icons.tsx`.
- **Untouchable:** don't edit `art/` or `README.md` unless asked.
- **Shipping:** the repo is public on GitHub, and every change ships with the `subir-cambios` skill.
  - Branch from `main`, open a PR and merge it once checks pass.
  - Never commit secrets, real AWS account ids, profile names or personal paths.
- **License:** Apache 2.0 in `LICENSE`, with third-party notes in `NOTICE`.
- **Cloud only on confirmation:** Bifrost touches AWS only after the user confirms one dialog at click time.
  - The dialog shows the masked account, profile and region, and `POST .../deploy/start` must carry the confirmed account id.
  - The prepare step fails if the profile now points to another account.
  - One click then runs prepare → init → validate → plan → apply (on the saved plan file) → outputs, with no plan review.
  - The opt-in setting `reviewPlan` pauses after plan until the user approves or discards.
  - Destroy runs prepare → init → plan -destroy → destroy → read state, and its dialog also requires typing "destruir".
- **No real apply in development:** agents never run `terraform apply` or `destroy` against AWS.
  - Test apply and destroy with the fake runner in `apps/server/tests/deploy-fakes.ts` or with `BIFROST_SIMULATED_CLOUD=1`.
  - To check real init, validate and plan, turn `reviewPlan` on so the run stops before apply, then discard it.
- **Engineer code is never overwritten:** a file under `code/` is updated or deleted only while its hash still equals the starter Bifrost wrote.
  - A starter file the engineer deletes is not recreated, and a folder keeps its slug when the block is renamed.
  - Docs (`HANDOFF.md`) are always regenerated, so engineers write in the code files, never in the docs.
- **GitHub only through `gh`:** Bifrost uses the user's `gh` session and never reads, stores or returns tokens.
  - Agents never create real repos, invite real people or push anywhere real in development.
  - Use `BIFROST_SIMULATED_GITHUB=1` for the running app and `SimulatedGitHub` with local bare repos in tests.
- **Pull never loses engineer code:** local changes are committed before merging, and a conflict on code aborts the merge with a clear message.
  - Conflicts only on regenerated files (docs, Terraform, manifest) resolve with Bifrost's version.
  - "Subir cambios" commits only Bifrost's files and refuses while the team has unpulled commits.
- **Pulled files are untrusted:** a teammate controls `code/` and its manifest, so nothing read from them is executed or followed.
  - Slugs must match `isCodeSlug` (`handoff/domain/model.ts`), and "Abrir carpeta" opens only a real, non-symlink folder directly inside `code/`.
  - A pull with a symlink or submodule anywhere is refused, and handoff writes, the handoff zip and the run snapshot (`storage/code-files.ts`) refuse symlinks.
  - The run snapshot skips `IGNORED_CODE_DIRS` (node_modules, .venv, .git and the like).
- **Wires must exist in AWS:** the canvas never accepts a wire the shared rules reject.
  - A wire made invalid later, by a property edit or an old diagram, shows the red badge and blocks deploy in UI and server.
  - Destroy always works, even with invalid wires.
  - Only wiring warnings carry `blocksDeploy`, and settings warnings stay advisory.
- **Robust queues by default:** every SQS queue gets a dead-letter queue, and its Lambda consumer reports partial batch failures with the queue's batch size.
- **MCP designs, people deploy:** the MCP never exposes tools that start, approve, cancel or destroy a run, nor GitHub publish, push or invite.
  - `request_deploy` only checks blockers and tells the user to press Deploy.
  - Its edits go through `checkConnection` and the property validation, so it can't save what the canvas refuses.
- **Never register the MCP for real in development:** agents don't run `claude mcp add` or edit the Claude Desktop config.
  - `CLAUDE_CONFIG_DIR` does not isolate `claude mcp add --scope user`, it still writes `~/.claude.json`.
  - Check the setup by starting the MCP with the returned command, args and env and doing an MCP handshake.
- **Names are text, never code:** user strings (block, project, zone, wire names) never become code in a generated file.
  - `blockNameError` and `hasForbiddenNameChars` in `naming.ts` refuse control characters, newlines and bidi overrides, plus names over `BLOCK_NAME_MAX`.
  - `parseDiagram` sanitizes on load so old diagrams still open, and `toDiagram` passes `rejectOnSave` for saves.
  - Templates escape every `{{var}}` with the file's escaper from `apps/server/src/shared/escape.ts`; `{{&var}}` is only for Bifrost's own text.
  - `tests/unit/handoff/hostile-names.test.ts` must keep every starter, doc and Terraform file inert.
- **Local API guard:** every request needs a loopback Host on the server's own port, and every /api request also needs the per-start token.
  - Writes also need `Content-Type: application/json` and a same-origin Origin, and any `Sec-Fetch-Site` other than `same-origin` or `none` is rejected.
  - The packaged page gets the token in a meta tag of index.html, Vite's proxy adds it in development, and the MCP and desktop CLI read the 0600 token file.
  - SSE and downloads use a one-shot ticket from `POST /api/access/ticket`, because EventSource can't send headers.
  - Never log the token, and a destroy start must carry `confirm: "destruir"`.
- **Credentials stay out:** never log, store or return AWS credentials, only the profile name and the account id.
- **Local only with Terraform:** Bifrost is a local open source app that runs the user's own Terraform binary.
  - Terraform is under the BUSL, which forbids offering a hosted service that competes with HashiCorp.
  - A hosted or multi-tenant Bifrost must switch the engine to OpenTofu (MPL 2.0) first, through `BIFROST_TERRAFORM_BIN`.
  - Never bundle or redistribute the Terraform binary.

- **Updates never cut a deploy:** a server of another version is drained, never killed.
  - It keeps serving while busy, then stops and starts `Current/bifrost serve` itself.
  - Swapping `Current` is always safe, because a running server keeps its own file.
- **Data format:** bump `DATA_FORMAT` in `storage/format.ts` only together with a migration from the previous format.
  - Migrations only touch the files `format.ts` backs up, never `code/` or Terraform runs.
  - Old versions must keep ignoring unknown JSON fields, so additive changes need no bump.
- **Stable MCP command:** the packaged MCP button points at `server/Current/bifrost mcp`, never at a version folder.
- **No signing keys in the repo:** the Tauri updater key and Apple credentials live outside the repo.

## Orchestration

- **One agent per task:** every new task goes to a new, independent subagent.
  - Never queue a task onto an agent that's already running or finished.
  - If two tasks touch the same files, launch the second agent only after the first one finishes.
