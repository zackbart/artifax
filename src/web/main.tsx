import "@fontsource-variable/familjen-grotesk/wght.css";
import "./styles.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ArtifactList } from "./list.tsx";
import { Viewer } from "./viewer.tsx";

const [, id] = /^\/a\/([^/]+)\/?$/.exec(window.location.pathname) ?? [];

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={new QueryClient()}>
      {id === undefined ? <ArtifactList /> : <Viewer id={id} />}
    </QueryClientProvider>
  </StrictMode>,
);
