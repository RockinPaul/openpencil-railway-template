# OpenPencil v0.8.4, pinned to the upstream linux/amd64 release.
FROM ghcr.io/zseven-w/openpencil-web@sha256:4203069ff571d5e98dad628748ef155f7c197c04f751aa42fc4cbc4fa2a2dc63

USER root
RUN ln -s /data/.openpencil /app/.openpencil
COPY --chmod=755 openpencil-entrypoint.sh /usr/local/bin/openpencil-entrypoint

ENV PORT=3100 \
    XDG_CONFIG_HOME=/data/config \
    OPENPENCIL_SERVE_MODE=local

HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=6 \
    CMD wget --quiet --output-document=/dev/null "http://127.0.0.1:${PORT}/" || exit 1

ENTRYPOINT ["/usr/local/bin/openpencil-entrypoint"]
CMD []
