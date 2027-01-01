# Server

Bun + Hono API, one folder per feature under `src/features/`, built with the `backend-layers` skill.

- **Composition root:** `src/main.ts` is the only place that picks adapters.
- **Cloud on confirmation:** a deploy starts only from the UI dialog and carries the confirmed account id.
  - A destroy start also carries `confirm: "destruir"`.
- **Local API guard:** every `/api` request needs the per-start token, see `src/features/access/`.
- **Names are text:** user strings never become code in generated files.
  - Templates escape every `{{var}}`, and `tests/unit/handoff/hostile-names.test.ts` must stay green.
- **Pulled files are untrusted:** nothing read from `code/` is executed, and symlinks are refused.
- **Data format:** bump `DATA_FORMAT` in `src/storage/format.ts` only with a migration.
- **Spawning tools:** look tools up with `whichTool` and pass `env` to every `Bun.spawn`, since Bun ignores a changed `process.env.PATH`.
