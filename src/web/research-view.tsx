import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Table } from "../research/model.ts";
import { getResearch, type OpenArtifact } from "./api.ts";
import { CHECK_EVERY_MS, didNotLoad } from "./loading.ts";
import { ResearchFiles } from "./research-files.tsx";
import { ResearchTable } from "./research-table.tsx";
import { Button } from "./ui/button.tsx";

const FILES = Symbol("files");
const count = new Intl.NumberFormat("en");

export function ResearchView({ artifact }: { readonly artifact: OpenArtifact }) {
  const { id } = artifact;
  const contents = useQuery({
    queryKey: ["research", id],
    queryFn: ({ signal }) => getResearch(id, signal),
    refetchInterval: CHECK_EVERY_MS,
  });
  const [chosen, setChosen] = useState<string | typeof FILES>();

  if (contents.data === undefined) {
    return (
      <div className="data">
        {didNotLoad(contents) && <p className="notice">The data didn't load. Trying again.</p>}
      </div>
    );
  }

  const { tables, files } = contents.data;
  if (tables.length === 0 && files === 0) {
    return (
      <div className="data">
        <p className="notice">There's no data here yet. Ask your agent to add some.</p>
      </div>
    );
  }

  const first: Table | undefined = tables[0];
  const table = chosen === FILES ? undefined : (tables.find(({ name }) => name === chosen) ?? first);
  return (
    <div className="data">
      <nav className="shelf" aria-label="Tables and files">
        {tables.map(({ name, rows, problem }) => (
          <Button key={name} look="quiet" pressed={name === table?.name} onClick={() => setChosen(name)}>
            <span>{name}</span> <small>{problem === undefined ? count.format(rows) : "!"}</small>
          </Button>
        ))}
        {files > 0 && (
          <Button look="quiet" pressed={table === undefined} onClick={() => setChosen(FILES)}>
            <span>Files</span> <small>{count.format(files)}</small>
          </Button>
        )}
      </nav>
      {table === undefined ? (
        <ResearchFiles id={id} contentUrl={artifact.contentUrl} />
      ) : table.problem !== undefined ? (
        <div className="sheet">
          <p className="notice">This can't be read. {table.problem}</p>
        </div>
      ) : (
        <ResearchTable key={table.name} id={id} table={table} />
      )}
    </div>
  );
}
