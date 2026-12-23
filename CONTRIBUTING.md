# Contributing

Before you open a pull request, run:

```bash
pnpm test && pnpm check && (cd src-tauri && cargo test)
```

Code comments are in Turkish. Comments in English are fine too.

## Where things are

| Place | What it holds |
| --- | --- |
| `src-tauri/shell/` | Shell integration for zsh, bash, fish and sh. Reports the folder, the command and its exit code |
| `src-tauri/src/pty.rs` | Shells, SSH connections, file transfer |
| `src-tauri/src/browser.rs`, `web_mac.rs` | The built-in browser |
| `src-tauri/src/drag_mac.rs`, `drag_linux.rs` | Dragging files out of the window |
| `src-tauri/src/mcp.rs`, `src/lib/mcp*.ts` | MCP server and the approval queue |
| `src/lib/session.svelte.ts` | One tab: keeps the terminal and the desktop in sync |
| `src/lib/probe.ts` | Scripts that read system state; the same ones run locally and over SSH |
| `src/ui/` | Screens |
| `site/` | The website. `node site/build.mjs` writes the pages into `docs/`; do not edit those by hand |

[README.tr.md](README.tr.md#yapı) has the complete table in Turkish.

## Small additions

- **A program in Apps:** one line in `src/lib/catalog.ts`.
- **A command form:** one entry in `src/lib/recipes.ts`.
- **A hint for a failed command:** `src/lib/diagnose.ts`.
- **Text:** the Turkish string is the key. Add its row to `src/lib/messages.ts` as `[tr, en, zh, es, de]`; the tests fail if one is missing.

## Two rules

- What the interface does should be a command the user can see in the terminal.
- Your computer and the machine a tab is connected to can run different systems. Use `mac` from `term.ts` for the first and `session.mac` for the second.

## Releasing

Update the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`, then push a tag such as `v0.2.0`. GitHub Actions builds the packages and publishes the release.

### Signing the Mac app

Without these repository secrets (Settings → Secrets and variables → Actions) the Mac package is built but not notarized. With all five, the workflow signs it, has Apple notarize it and checks the result.

| Secret | Value |
| --- | --- |
| `APPLE_CERTIFICATE` | The *Developer ID Application* certificate with its private key, exported as `.p12` and converted with `openssl base64 -A -in cert.p12` |
| `APPLE_CERTIFICATE_PASSWORD` | The password chosen when exporting the `.p12` |
| `APPLE_API_ISSUER` | Issuer ID from App Store Connect → Users and Access → Integrations |
| `APPLE_API_KEY` | Key ID of an API key with Developer access |
| `APPLE_API_KEY_P8` | The full text of that key's `.p8` file |
