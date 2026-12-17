import { bindings, defineConfig, exports } from "cf/config";

export default defineConfig({
  worker: {
    name: "alphabet-packing",
    entrypoint: "worker/index.js",
    compatibilityDate: "2026-12-01",
    assets: { runWorkerFirst: ["/", "/api/*", "/AP1*"] },
    env: {
      ASSETS: bindings.assets(),
      LIMIT: bindings.rateLimit({ namespace: "8701", simple: { limit: 10, period: 60 } }),
    },
    exports: {
      Card: exports.durableObject({ storage: "sqlite" }),
      Ranking: exports.durableObject({ storage: "sqlite" }),
    },
    observability: { enabled: true },
    domains: ["alphabet-packing.ponyo877.com"],
    workersDev: true,
    previewUrls: false,
  },
});
