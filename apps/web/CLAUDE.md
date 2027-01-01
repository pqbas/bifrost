# Web

React + Vite + React Flow.

- **Style:** follow `DESIGN.md`, with colors, sizes and shadows only from `src/design/tokens.css`.
- **Icons:** official icons, unmodified, from AWS in `src/canvas/icons/aws/` and from Google Cloud in `src/canvas/icons/google/`.
- **API calls:** always through `src/http.ts`, which adds the token and SSE tickets.
- **Keys:** a `key` built from an id carries a prefix for what it names, like `tools:<id>`, so siblings never share one.
  - With two equal keys React leaves the old DOM on screen in production, without any error. See `docs/incidents/2026-12-stale-project-screen.md`.
