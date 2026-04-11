import { resolve } from "node:path";

import { crx } from "@crxjs/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

import manifest from "./src/manifest";

export default defineConfig({
  envDir: "..",
  plugins: [react(), crx({ manifest })],
  build: {
    rollupOptions: {
      input: {
        recorder: resolve(__dirname, "src/recorder/index.html"),
      },
    },
  },
  server: {
    port: 5173,
  },
});
