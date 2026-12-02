# OpenPencil v0.8.6, pinned to the upstream linux/amd64 release.
# The digest is the tag's image index (linux/amd64 + attestation only), as
# published in the release notes; the weekly assessment resolves it to the tag.
FROM ghcr.io/zseven-w/openpencil-web@sha256:5659b16ff25b12f9080171379251f40f3889318b91e527183c0cbd2741fc8dbe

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
