import { defineRailway, github, preserve, project, service, volume } from "railway/iac";

export default defineRailway(() => {
  const data = volume("openpencil-data", { sizeMB: 1024 });
  const openpencil = service("openpencil", {
    source: github("RockinPaul/openpencil-railway-template", { branch: "main" }),
    build: {
      dockerfilePath: "Dockerfile",
      watchPatterns: ["/Dockerfile", "/openpencil-entrypoint.sh"],
    },
    healthcheck: "/",
    healthcheckTimeout: 120,
    replicas: 1,
    volumeMounts: { "/data": data },
    deploy: {
      restartPolicyType: "ON_FAILURE",
      restartPolicyMaxRetries: 5,
      drainingSeconds: 15,
      sleepApplication: false,
    },
    env: {
      PORT: preserve(),
      RAILWAY_DOCKERFILE_PATH: preserve(),
      OPENPENCIL_WEB_ALLOWED_ORIGINS: preserve(),
      OPENPENCIL_WEB_AI_ENDPOINT_ALLOWLIST: preserve(),
    },
  });
  const gateway = service("gateway", {
    source: github("RockinPaul/openpencil-railway-template", { branch: "main" }),
    build: {
      dockerfilePath: "Dockerfile.gateway",
      watchPatterns: ["/Dockerfile.gateway", "/Caddyfile", "/gateway-entrypoint.sh"],
    },
    healthcheck: "/healthz",
    healthcheckTimeout: 120,
    replicas: 1,
    deploy: {
      restartPolicyType: "ON_FAILURE",
      restartPolicyMaxRetries: 5,
      drainingSeconds: 15,
      sleepApplication: false,
    },
    env: {
      ACCESS_PASSWORD: preserve(),
      OPENPENCIL_UPSTREAM: preserve(),
      OPENPENCIL_PUBLIC_ORIGIN: preserve(),
      PORT: preserve(),
      RAILWAY_DOCKERFILE_PATH: preserve(),
    },
  });
  return project("openpencil-railway-template", { resources: [openpencil, gateway, data] });
});
