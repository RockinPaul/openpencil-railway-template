# OpenPencil Railway Template Implementation Plan

> **For Hermes:** Use subagent-driven-development skill to implement this plan task-by-task.

**Goal:** Publish a tested, private OpenPencil workspace template with durable explicit saves and safe credentials.

**Architecture:** User-approved scope is the private-workspace design in the feasibility report. Use two thin services: a public Caddy password gateway and a private, pinned OpenPencil Rust web host. A single `/data` volume stores the bound shared document and application settings. Local mode has one shared document; no separate users, online hub, or bundled coding CLIs.

**Tech Stack:** Upstream OpenPencil v0.8.4 Linux/amd64 image (digest `sha256:4203069ff571d5e98dad628748ef155f7c197c04f751aa42fc4cbc4fa2a2dc63`), Caddy image (digest `sha256:5f5c8640aae01df9654968d946d8f1a56c497f1dd5c5cda4cf95ab7c14d58648`), POSIX shell, Node built-in tests, Railway native IaC/CLI.

## Decisions and acceptance criteria

- Generated deployment password; all editor/assets/API/streaming routes require authentication. No provider key is baked into images or template defaults.
- `OPENPENCIL_PERSIST_WEB_CREDENTIALS_SERVER` remains false; keys entered in the browser follow upstream per-browser storage behavior.
- Preserve native Origin checks and enforce exact `OPENPENCIL_PUBLIC_ORIGIN` at the gateway for every authenticated request carrying Origin. Native local-mode checks do not cover all document routes. Private AI targets stay unapproved by default.
- Upstream binds to `/data/workspace.op`; create a valid empty file only if absent: `{"version":"1.0.0","children":[]}`. Native File → Save must persist it; Save As remains an export/download. Do not advertise unsaved edits as durable.
- Use runtime user 10001 for OpenPencil. Initialize volume directories with appropriate ownership, and never recursively change unrelated paths or mask `/app` with the volume.
- Keep both config roots inside `/data`: XDG configuration root plus a build-time `/app/.openpencil` symlink into the volume. Use native user-switching rather than repurposing the operator's HOME.
- Public gateway health probes upstream but returns only sanitized health text. Backend has no public domain.
- Test editing, native save, container restart, Railway redeploy, incorrect credentials, Origin rejection, and client streaming. AI live verification requires an authorized provider key; do not claim it without evidence.

## Task 1: Protected gateway (independent unit)

Files: `Dockerfile.gateway`, `Caddyfile`, `gateway-entrypoint.sh`, `tests/gateway.test.mjs`.

1. Write failing real-container checks for missing/weak password, unauthenticated 401, bad credentials, authorized proxy access, protected alternate paths, and sanitized health.
2. Run `rtk proxy node --test tests/gateway.test.mjs`; verify expected failures before implementation.
3. Implement Caddy-native Basic authentication with fixed username `admin`, runtime bcrypt hash, exact upstream target, disabled admin API, no credential logging, and immediate streaming flush. Drop the plaintext password from Caddy's environment after hashing. Validate port and upstream configuration. Preserve the incoming Host and Origin needed by the app while stripping gateway Authorization upstream.
4. Re-run tests and validate that no password appears in response bodies, built config, or logs. Containers created by tests must be individually cleaned up.
5. Independent spec review, then code/security review before commit.

## Task 2: Durable upstream wrapper (independent unit)

Files: `Dockerfile`, `openpencil-entrypoint.sh`, `tests/openpencil.test.mjs`.

1. Write failing tests for first-start initialization, non-overwrite of existing document, non-root child, invalid configuration, and native Save/restart recovery.
2. Run `rtk proxy node --test tests/openpencil.test.mjs`; confirm failures before implementation.
3. Extend the pinned upstream image. At first boot create only required `/data` directories and initial document, preserving existing content. Start native `op-host-web-server --serve-web "$PORT" /data/workspace.op --host 0.0.0.0` with runtime user 10001. Keep credential persistence disabled and local mode only. Surface permission/startup failures, never silently reset state.
4. Exercise the real pinned image: native `/api/file/save` writes the bound document atomically. Restart and verify exact saved content. Test process exit behavior.
5. Independent spec review, then code/security review before commit.

## Task 3: Integrated verification

Files: `compose.yaml`, `tests/` integration additions and ignored `artifacts/` evidence.

1. Run the wrappers together over a dedicated Docker network, with only the gateway bound to localhost.
2. Verify anonymous denial, authenticated root/assets, denied off-origin operations, document edit/save/restart, and streaming/reconnect.
3. Open the real browser editor; verify load, one edit, native Save, export, and reload. Capture concise screenshots/evidence without credentials.
4. Review the combined diff using the requesting-code-review skill, fix findings, and rerun tests.

## Task 4: Repository and Railway reference deployment

Files: `.railway/railway.ts`, `.railway/template-variables.json`, `package.json`/lockfile only if required by native IaC, README, license/attribution.

1. Create public `RockinPaul/openpencil-railway-template` only after checking name availability; push reviewed code.
2. Create a reference Railway project in the user's workspace. Add private OpenPencil service + volume, public gateway, generated password, private cross-service references, exact origin and health/port settings.
3. Use native IaC with explicit GitHub source and preserved application variables; never use deprecated `railway.toml`/`railway.json`.
4. Deploy and repeat authentication, save, and redeploy persistence checks. Record project/service IDs only in ignored operational notes.

## Task 5: Marketplace and fresh-template verification

Files: `TEMPLATE_OVERVIEW.md`, `TEMPLATE_DESCRIPTION.txt`, README deploy badge.

1. Match the user's established overview sections and keep the short description within 75 characters. State prerelease version, one shared workspace, Save/export semantics, authentication, browser-local credentials, and native-only feature exclusions.
2. Generate the Railway template from the tested reference project, verify generated secrets/references, and publish after required application checks pass.
3. Deploy the actual template into a temporary project; repeat core checks. Remove only the task-owned temporary project after verification, retaining the reference project.
4. Add the actual deploy URL and user's existing referral parameters to the README badge. Verify the public listing and GitHub README.

## Progress

- [x] Approved private-workspace scope and environment access checked.
- [x] Pinned upstream image pulled and root page returns HTTP 200 locally.
- [x] Native bound-file Save path identified; no source fork required for explicit saves.
- [x] Gateway TDD and independent spec/security review; informational-header and UTF-8 boundary regressions covered.
- [x] Durable wrapper TDD and independent review.
- [x] Combined browser and container verification; 80 tests, explicit UI Save, and restart recovery passed.
- [x] GitHub and Railway reference deployment; cloud save/redeploy recovery passed.
- [x] Marketplace publication and fresh-template verification: unique 32-character password, private backend, 1024 MB volume, sanitized health, origin rejection, and save/redeploy recovery passed.

The template was configured without a browser using Railway's authenticated internal change-set API, then published as `openpencil`. Variable metadata, generated secrets, and cross-service references were read back and verified. A first isolated draft deployment passed fresh-password, empty-volume, access/origin, and save/redeploy checks. A final published-template deployment passed the same core checks and verified the explicit 1024 MB volume default. Live provider testing remains unverified because no key reuse was authorized.
