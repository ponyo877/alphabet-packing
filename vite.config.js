import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

// The page in site/ is served as it is. Only the Worker is bundled.
export default defineConfig({
  publicDir: "site",
  plugins: [cloudflare({ persistState: process.env.STATE ? { path: process.env.STATE } : true })],
});
