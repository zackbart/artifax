import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Table, Value } from "../research/model.ts";
import { getResearchPage, getResearchRow } from "./api.ts";
import { Button } from "./ui/button.tsx";
import { RowButton } from "./ui/row-button.tsx";

const ON_A_PAGE = 50;
const count = new Intl.NumberFormat("en");

interface TableProps {
  readonly id: string;
  readonly table: Table;
}

function Cell({ value }: { readonly value: typeof Value.Type }) {
  return value === null ? <span className="nothing">empty</span> : <>{value}</>;
}

export function ResearchTable({ id, table: { name, rows } }: TableProps) {
  const [from, setFrom] = useState(0);
  const [open, setOpen] = useState<number>();
  const page = useQuery({
    queryKey: ["research", id, "page", name, rows, from],
    queryFn: ({ signal }) => getResearchPage(id, name, from, signal),
    placeholderData: keepPreviousData,
  });
  const go = (to: number) => {
    setOpen(undefined);
    setFrom(to);
  };

  if (page.data === undefined) {
    return <div className="sheet">{page.isError && <p className="notice">This table didn't load.</p>}</div>;
  }
  const { columns, rows: shown, hasMore } = page.data;
  return (
    <section className="sheet" aria-label={name} aria-busy={page.isPlaceholderData}>
      <div className="rows" key={from}>
        <table>
          <thead>
            <tr>
              <th scope="col" aria-label="Row" />
              {columns.map((column) => (
                <th key={column} scope="col">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((values, index) => {
              const at = from + index;
              return (
                <tr key={at} data-open={open === at}>
                  <th scope="row">
                    <RowButton label={`Row ${at + 1}`} isOpen={open === at} onClick={() => setOpen(at)}>
                      {count.format(at + 1)}
                    </RowButton>
                  </th>
                  {columns.map((column, position) => (
                    <td key={column}>
                      <Cell value={values[position] ?? null} />
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
        {shown.length === 0 && <p className="notice">No rows yet.</p>}
      </div>
      {(from > 0 || hasMore) && (
        <footer>
          <span>
            {count.format(from + 1)} to {count.format(from + shown.length)} of {count.format(rows)}
          </span>
          <Button look="quiet" disabled={from === 0} onClick={() => go(Math.max(0, from - ON_A_PAGE))}>
            Previous
          </Button>
          <Button look="quiet" disabled={!hasMore} onClick={() => go(from + ON_A_PAGE)}>
            Next
          </Button>
        </footer>
      )}
      {open !== undefined && (
        <WholeRow id={id} table={name} at={open} columns={columns} onClose={() => setOpen(undefined)} />
      )}
    </section>
  );
}

interface WholeRowProps {
  readonly id: string;
  readonly table: string;
  readonly at: number;
  readonly columns: ReadonlyArray<string>;
  readonly onClose: () => void;
}

function WholeRow({ id, table, at, columns, onClose }: WholeRowProps) {
  const row = useQuery({
    queryKey: ["research", id, "row", table, at],
    queryFn: ({ signal }) => getResearchRow(id, table, at, signal),
  });
  return (
    <aside className="panel whole-row" aria-label={`Row ${at + 1}`}>
      <header>
        <h2>Row {count.format(at + 1)}</h2>
        <Button look="quiet" onClick={onClose}>
          Close
        </Button>
      </header>
      {row.isError && <p role="alert">This row didn't load. It may be gone.</p>}
      <dl>
        {row.data !== undefined &&
          columns.map((column, position) => (
            <div key={column}>
              <dt>{column}</dt>
              <dd>
                <Cell value={row.data[position] ?? null} />
              </dd>
            </div>
          ))}
      </dl>
    </aside>
  );
}
