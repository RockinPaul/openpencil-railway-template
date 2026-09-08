# OpenPencil Railway template

Keep this a thin deployment wrapper over pinned upstream OpenPencil. Do not fork or redesign the editor. One private shared workspace, not a multi-tenant SaaS.

Run shell commands through `rtk`; process large output through context-mode. Use `apply_patch` for edits. Never commit real credentials or test artifacts.

Use Node's built-in test runner for wrapper tests and Docker for real integration checks. Public traffic must pass through the password-protected gateway; only its sanitized health response may be unauthenticated. Preserve upstream Origin checks. Changes need independent spec and security review before commit/push.

