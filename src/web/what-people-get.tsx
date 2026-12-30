import { useQuery } from "@tanstack/react-query";
import { getSharing } from "./api.ts";

const CHECK_EVERY_MS = 4_000;
const together = new Intl.ListFormat("en", { type: "conjunction" });

const filesIn = (files: number) =>
  files === 0 ? "nothing there yet" : files === 1 ? "1 file" : `${files} files, and any added later`;

export function WhatPeopleGet({ id }: { readonly id: string }) {
  const sharing = useQuery({
    queryKey: ["research", id, "sharing"],
    queryFn: ({ signal }) => getSharing(id, signal),
    refetchInterval: CHECK_EVERY_MS,
  });
  if (sharing.data === undefined) return sharing.isError && <p role="alert">What people get didn't load.</p>;
  const { queries, files, problems } = sharing.data;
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
            {files.map(({ path, files: inside }) => (
              <li key={path}>
                <strong>{path}</strong>: {filesIn(inside)}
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
