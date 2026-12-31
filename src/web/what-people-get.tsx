import { useQuery } from "@tanstack/react-query";
import type { Sharing } from "../research/model.ts";
import { getSharing } from "./api.ts";
import { CHECK_EVERY_MS, didNotLoad } from "./loading.ts";
import { SharePanel, type SharePanelProps } from "./share-panel.tsx";

const together = new Intl.ListFormat("en", { type: "conjunction" });

const filesIn = ({ path, files }: Sharing["files"][number]) => {
  if (files === 0) return "nothing there yet";
  const inside = files === 1 ? "1 file" : `${files} files`;
  return path.endsWith("/") ? `${inside}, and any added later` : inside;
};

interface ShareResearchProps extends Omit<SharePanelProps, "gets"> {
  readonly id: string;
}

export function ShareResearch({ id, ...panel }: ShareResearchProps) {
  const sharing = useQuery({
    queryKey: ["research", id, "sharing"],
    queryFn: ({ signal }) => getSharing(id, signal),
    refetchInterval: CHECK_EVERY_MS,
    enabled: !panel.needsAPage,
  });
  const isShown = sharing.data !== undefined;
  const list = isShown ? (
    <WhatPeopleGet sharing={sharing.data} />
  ) : didNotLoad(sharing) ? (
    <p role="alert">What people get didn't load. Trying again.</p>
  ) : (
    <p className="note">Checking what people get…</p>
  );
  return <SharePanel {...panel} gets={{ list, isShown }} />;
}

function WhatPeopleGet({ sharing: { queries, files, problems } }: { readonly sharing: Sharing }) {
  return (
    <div className="gets">
      {queries.length + files.length === 0 ? (
        <p>People outside get the page, but none of the data. Ask your agent if they should see some.</p>
      ) : (
        <>
          <p>People outside get the page, and can read:</p>
          <ul>
            {queries.map(({ name, columns }) => (
              <li key={name}>
                <strong>{name}</strong>: {together.format(columns)}
              </li>
            ))}
            {files.map((shared) => (
              <li key={shared.path}>
                <strong>{shared.path}</strong>: {filesIn(shared)}
              </li>
            ))}
          </ul>
          <p className="note">No other rows or stored files. If an agent changes this list, it counts right away.</p>
        </>
      )}
      {problems.length > 0 && <p className="note">Part of public.json doesn't work. Ask your agent to fix it.</p>}
    </div>
  );
}
