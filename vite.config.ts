import react from "@vitejs/plugin-react";
import { type BuildEnvironmentOptions, defineConfig } from "vite";

const IN_PAGES = {
  "bridge": "src/bridge/main.ts",
  "slides": "src/kinds/slides/in-page/main.ts",
  "board": "src/kinds/board/in-page/main.ts",
  "design": "src/kinds/board/in-page/design.ts",
  "brand-page": "src/kinds/brand/in-page/main.ts",
  "doc": "src/kinds/doc/in-page/main.ts",
  "research": "src/kinds/research/in-page/main.ts",
};

const environmentFor = (name: string) => name.replaceAll("-", "_");

const wholeFile = (name: string, path: string): { readonly build: BuildEnvironmentOptions } => ({
  build: {
    emptyOutDir: false,
    copyPublicDir: false,
    chunkSizeWarningLimit: 700,
    rolldownOptions: {
      input: { [name]: path },
      output: {
        entryFileNames: "[name].js",
        assetFileNames: `${name}[extname]`,
        banner: "(() => {",
        footer: "})();",
      },
    },
  },
});

export default defineConfig({
  plugins: [react()],
  build: { outDir: "dist/web" },
  environments: {
    client: { build: { rolldownOptions: { input: { app: "index.html" } } } },
    ...Object.fromEntries(
      Object.entries(IN_PAGES).map(([name, path]) => [
        environmentFor(name),
        { consumer: "client", ...wholeFile(name, path) },
      ]),
    ),
  },
  builder: {
    buildApp: async (builder) => {
      const { client, ...inPages } = builder.environments;
      if (client !== undefined) await builder.build(client);
      await Promise.all(
        Object.keys(IN_PAGES).map(async (name) => {
          const environment = inPages[environmentFor(name)];
          if (environment !== undefined) await builder.build(environment);
        }),
      );
    },
  },
});
