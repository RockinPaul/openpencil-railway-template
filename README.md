# OpenPencil for Railway

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/openpencil?referralCode=YqmMB-&utm_medium=integration&utm_source=template&utm_campaign=generic)

A password-protected, self-hosted OpenPencil design workspace. Edit vector designs in your browser, connect a supported AI provider, and explicitly save the shared document to a Railway volume.

This template packages **OpenPencil v0.8.4 (upstream prerelease)**. It runs the Rust web host, not the retired Electron/TypeScript images or bundled coding-agent CLIs.

## What you get

- A public password-protected gateway and a private OpenPencil service.
- One shared workspace at `/data/workspace.op`, with persistent application settings.
- The native web editor and supported built-in API-key agents.
- Pinned upstream images; no database or GPU requirement.

This is for one person or a mutually trusted group. Everyone with the password accesses the **same document**. It is not a multi-tenant service with separate accounts or private files per user.

## First use

1. Deploy the template and open the **gateway** public domain.
2. Sign in with username **`admin`** and the gateway service's **`ACCESS_PASSWORD`**. Railway generates a fresh password per deployment; find it under the gateway's Variables tab. Do not publish this password.
3. If necessary, use the globe icon in the editor's top bar to select your language.
4. Edit your design. Use **File → Save** to save the bound workspace to the volume.
5. For AI generation, configure a supported built-in provider and your key in the editor. Provider usage is billed separately. Basic editing needs no AI key.

## Save versus export

**File → Save persists the shared workspace. Save As exports a download. Unsaved edits do not survive a restart.**

The template creates an empty document only on the first boot. It never replaces an existing workspace when restarting or redeploying. A save writes atomically through OpenPencil's native file-save endpoint. Export copies of important work and configure Railway volume backups as appropriate; the volume is not an independent backup.

The browser editor is bound to one stable startup file. Opening or importing content changes the shared workspace. Keep multiple independent projects as exported files or deploy separate instances; this template does not add a cloud file manager.

## Credentials and private access

Only the gateway should have a public domain. The backend is private and deliberately relies on that access boundary. Do not add a public backend domain or publish its native MCP/control endpoints separately.

The gateway authenticates editor pages, assets, APIs, and live streams. Its unauthenticated `/healthz` returns only a sanitized upstream-health result.

OpenPencil stores browser-entered AI keys in same-origin browser local storage. Same-origin scripts and anyone using that browser profile can read them. Relevant credentials accompany AI requests to the application. Use your own browser profile and HTTPS, and clear saved keys when sharing a device.

Server-side persistence of browser credential snapshots is disabled in this template. It is a shared deployment-wide setting, not a user-specific vault, so the wrapper refuses to enable it. Keys are never copied into repository files, image layers, or template defaults.

## Configuration

The template wires private networking and the public origin automatically. Required fields with safe defaults do not need manual changes.

Gateway:

- `ACCESS_PASSWORD`: required deployment-specific password, 16–72 bytes with no line breaks. The username is always `admin`.
- `OPENPENCIL_UPSTREAM`: private OpenPencil hostname and port; generated from a Railway service reference.
- `OPENPENCIL_PUBLIC_ORIGIN`: exact public HTTPS origin; the gateway rejects browser requests from other origins. Update this for a custom domain.
- `PORT`: gateway serving and healthcheck port, default `8080`.

OpenPencil:

- `PORT`: private app serving and healthcheck port, default `3100`.
- `OPENPENCIL_WEB_ALLOWED_ORIGINS`: references the gateway's public origin. Keep this in sync with `OPENPENCIL_PUBLIC_ORIGIN`; do not use a wildcard.
- `OPENPENCIL_WEB_AI_ENDPOINT_ALLOWLIST`: optional comma-separated exact origins for an intentionally trusted internal AI endpoint. Leave empty by default. This does not install an inference server.

The wrapper runs only in local/shared-workspace mode. Online hub mode and server-persisted browser credentials are intentionally unsupported.

## Architecture and updates

Browser → password gateway → private Rust web host → `/data` volume.

The gateway uses Caddy's native authentication and reverse proxy; Railway handles public TLS. OpenPencil runs as its unprivileged upstream user after volume initialization. Application code remains upstream; this repository contains deployment wrappers and tests.

Both Railway services are GitHub-backed. A future template update can be reviewed and applied by the deployer; pin changes should be tested before rollout. If you fork the repo, update the explicit GitHub source in `.railway/railway.ts` before applying IaC.

Configuration uses Railway's native Infrastructure as Code, not deprecated `railway.toml` or `railway.json`. Preview any infrastructure update before applying it. Application variables are preserved so applying config does not erase user settings or credentials.

## Local checks

Docker and Node.js are required. From this repository, run:

```sh
node --test tests/*.test.mjs
```

The tests create and remove their own disposable containers/volumes. They exercise authentication and real OpenPencil save/restart behavior. No AI-provider key is required for the wrapper tests.

Release validation on 8 September 2026: 80 tests passed, including independent security review; the editor was exercised in a real browser and explicit saves survived Railway redeployment. Live AI-provider calls were not part of this validation.

## Limitations

- Upstream v0.8.4 is a prerelease. This template does not imply production support from OpenPencil's authors.
- No automatic document save, multi-user isolation, hosted collaboration hub, or cloud project manager is added.
- Native-only CLI/ACP integrations such as bundled Claude Code, Codex CLI, OpenCode, and Copilot CLI are not present in the web image.
- AI costs and provider availability are external. A healthy editor does not prove a provider key is valid.
- Restarting a volume-backed app can briefly interrupt active sessions. Save first.

## Upstream

[OpenPencil source](https://github.com/ZSeven-W/openpencil) · [Pinned release](https://github.com/ZSeven-W/openpencil/releases/tag/v0.8.4)

OpenPencil is MIT-licensed by ZSeven—W. This is an independent Railway deployment template, not an official hosted OpenPencil service. See `UPSTREAM_LICENSE` for attribution.
