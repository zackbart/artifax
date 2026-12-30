import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const BRIDGE = "bridge";

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "dist/web",
    rolldownOptions: {
      input: { app: "index.html", [BRIDGE]: "src/bridge/main.ts" },
      output: {
        entryFileNames: ({ name }) => (name === BRIDGE ? "bridge.js" : "assets/[name]-[hash].js"),
        banner: ({ name }) => (name === BRIDGE ? "(() => {" : ""),
        footer: ({ name }) => (name === BRIDGE ? "})();" : ""),
      },
    },
  },
});
