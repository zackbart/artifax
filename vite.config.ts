import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const IN_PAGES = {
  "bridge": "src/bridge/main.ts",
  "slides": "src/kinds/slides/in-page/main.ts",
  "board": "src/kinds/board/in-page/main.ts",
  "design": "src/kinds/board/in-page/design.ts",
  "brand-page": "src/kinds/brand/in-page/main.ts",
};

const isInPages = (name: string) => name in IN_PAGES;

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "dist/web",
    rolldownOptions: {
      input: { app: "index.html", ...IN_PAGES },
      output: {
        entryFileNames: ({ name }) => (isInPages(name) ? "[name].js" : "assets/[name]-[hash].js"),
        assetFileNames: ({ names: [name = ""] }) =>
          isInPages(name.replace(/\.css$/, "")) ? "[name][extname]" : "assets/[name]-[hash][extname]",
        banner: ({ name }) => (isInPages(name) ? "(() => {" : ""),
        footer: ({ name }) => (isInPages(name) ? "})();" : ""),
      },
    },
  },
});
