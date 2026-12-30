import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const IN_PAGES: Record<string, string> = { bridge: "bridge.js", stage: "slides.js" };

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "dist/web",
    rolldownOptions: {
      input: { app: "index.html", bridge: "src/bridge/main.ts", stage: "src/stage/main.ts" },
      output: {
        entryFileNames: ({ name }) => IN_PAGES[name] ?? "assets/[name]-[hash].js",
        banner: ({ name }) => (name in IN_PAGES ? "(() => {" : ""),
        footer: ({ name }) => (name in IN_PAGES ? "})();" : ""),
      },
    },
  },
});
