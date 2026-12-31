import "./styles.css";
import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ArtifactList } from "./list.tsx";
import { createClient } from "./loading.ts";
import { Viewer } from "./viewer.tsx";

const [, id] = /^\/a\/([^/]+)\/?$/.exec(window.location.pathname) ?? [];

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={createClient()}>
      {id === undefined ? <ArtifactList /> : <Viewer id={id} />}
    </QueryClientProvider>
  </StrictMode>,
);
