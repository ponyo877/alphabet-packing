import { bindings, defineConfig } from "cf/config";
import project from "./package.json" with { type: "json" };

export default defineConfig({
  worker: {
    name: "alphabet-packing",
    entrypoint: "worker/index.js",
    compatibilityDate: "2026-12-01",
    assets: { runWorkerFirst: ["/", "/api/*", "/AP1*"] },
    env: {
      ASSETS: bindings.assets(),
      DB: bindings.d1({ name: "alphabet-packing", id: project.config.database }),
      LIMIT: bindings.rateLimit({ namespace: "8701", simple: { limit: 10, period: 60 } }),
    },
    observability: { enabled: true },
  },
});
