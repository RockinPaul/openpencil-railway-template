# Changelog

## 2026-12-02 — OpenPencil v0.8.6

- Upstream web host bumped from v0.8.4 to
  [v0.8.6](https://github.com/ZSeven-W/openpencil/releases/tag/v0.8.6) (both upstream
  prereleases), pinned to the image digest
  `sha256:5659b16ff25b12f9080171379251f40f3889318b91e527183c0cbd2741fc8dbe` given in the release
  notes. This includes v0.8.5 (Studio Home, website import, code export for agents) and v0.8.6
  (motion authoring, GIF/APNG/MP4 clip export in the browser).
- No change to the wrapper: the image's runtime (`/app/op-host-web-server`, the `openpencil`
  user, the `--serve-web` arguments) is the same, so variables, the volume and the gateway are
  unchanged.

### Upgrading an existing deployment

Nothing to change. Save your document (File → Save) before applying the template update: the
`openpencil` service restarts, and unsaved edits do not survive a restart. The saved
`/data/workspace.op` and the settings on the volume are kept, and the gateway service does not
change.
