# Desktop

Mac app: one `bifrost` binary plus a minimal Tauri shell. `bun run app:build` builds it and needs Rust.

- **Isolated runs:** set `BIFROST_APP_SUPPORT_DIR` and `BIFROST_PORT`, and launch `Bifrost.app/Contents/MacOS/bifrost-app`, never with `open`.
  - Stop it with `bifrost stop` afterwards.
- **`app:install`:** only the user runs it.
- **CSP:** the packaged server never injects inline scripts into `index.html`.
- **Bundle id:** never change `com.bifrost.desktop`, it names the user's data folder.
- **Updates:** a server of another version is drained, never killed.
- **Signing keys:** never in the repo.
