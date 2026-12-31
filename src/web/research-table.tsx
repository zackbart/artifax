import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { Page, Table, Value } from "../research/model.ts";
import { getResearchPage, getResearchRow } from "./api.ts";
import { CHECK_EVERY_MS, didNotLoad } from "./loading.ts";
import { Button } from "./ui/button.tsx";
import { takeFocus } from "./ui/focus.ts";
import { RowButton } from "./ui/row-button.tsx";

const ON_A_PAGE = 50;
const count = new Intl.NumberFormat("en");
const startOfLastPage = (rows: number) => Math.max(0, Math.ceil(rows / ON_A_PAGE) - 1) * ON_A_PAGE;

interface OpenRow {
  readonly at: number;
  readonly print: string;
  readonly columns: ReadonlyArray<string>;
  readonly button: HTMLElement;
}

interface TableProps {
  readonly id: string;
  readonly table: Table;
}

function Cell({ value }: { readonly value: typeof Value.Type }) {
  return value === null ? <span className="nothing">empty</span> : <>{value}</>;
}

export function ResearchTable({ id, table: { name, rows } }: TableProps) {
  const [from, setFrom] = useState(0);
  const [open, setOpen] = useState<OpenRow>();
  const [shown, setShown] = useState<Page & { readonly first: number }>();
  const sheet = useRef<HTMLElement>(null);
  const page = useQuery({
    queryKey: ["research", id, "page", name, rows, from],
    queryFn: async ({ signal }) => ({ ...(await getResearchPage(id, name, from, signal)), first: from }),
    refetchInterval: CHECK_EVERY_MS,
  });
  const isPastTheEnd = page.data?.rows.length === 0 && from > 0;
  if (isPastTheEnd) setFrom(Math.min(from - ON_A_PAGE, startOfLastPage(rows)));
  else if (page.data !== undefined && page.data !== shown) setShown(page.data);
  const go = (to: number) => {
    setOpen(undefined);
    setFrom(to);
  };
  const close = () => {
    setOpen(undefined);
    open?.button.focus();
  };
  const closeWithEscape = useEffectEvent(({ key }: KeyboardEvent) => {
    const { activeElement, body } = document;
    if (key === "Escape" && (activeElement === body || sheet.current?.contains(activeElement) === true)) close();
  });
  const isOpenAtAll = open !== undefined;
  useEffect(() => {
    if (!isOpenAtAll) return undefined;
    const listener = (event: KeyboardEvent) => closeWithEscape(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [isOpenAtAll]);

  const hasFailed = didNotLoad(page);
  if (shown === undefined) {
    return <div className="sheet">{hasFailed && <p className="notice">This table didn't load. Trying again.</p>}</div>;
  }
  const { columns, rows: values, prints, hasMore, first } = shown;
  const isLoading = first !== from;
  const place = open === undefined ? -1 : open.at - first;
  const isOnThisPage = place >= 0 && place < ON_A_PAGE;
  return (
    <section ref={sheet} className="sheet" aria-label={name} aria-busy={isLoading}>
      <div className="rows" key={first}>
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
            {values.map((row, index) => {
              const at = first + index;
              const print = prints[index] ?? "";
              const isOpen = open?.at === at && open.print === print;
              return (
                <tr key={at} data-open={isOpen}>
                  <th scope="row">
                    <RowButton
                      label={`Row ${at + 1}`}
                      isOpen={isOpen}
                      onClick={(button) => setOpen({ at, print, columns, button })}
                    >
                      {count.format(at + 1)}
                    </RowButton>
                  </th>
                  {columns.map((column, position) => (
                    <td key={column}>
                      <Cell value={row[position] ?? null} />
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
        {values.length === 0 && <p className="notice">No rows yet.</p>}
      </div>
      {(first > 0 || hasMore || hasFailed) && (
        <footer>
          {hasFailed && (
            <p role="alert">
              {isLoading ? "Those rows didn't load. Trying again." : "These rows may be out of date. Trying again."}
            </p>
          )}
          <span>
            {count.format(first + 1)} to {count.format(first + values.length)} of {count.format(rows)}
          </span>
          <Button look="quiet" disabled={isLoading || first === 0} onClick={() => go(Math.max(0, first - ON_A_PAGE))}>
            Previous
          </Button>
          <Button look="quiet" disabled={isLoading || !hasMore} onClick={() => go(first + ON_A_PAGE)}>
            Next
          </Button>
        </footer>
      )}
      {open !== undefined && isOnThisPage && (
        <WholeRow
          key={`${open.at} ${open.print}`}
          id={id}
          table={name}
          {...open}
          hasMoved={prints[place] !== open.print}
          onClose={close}
        />
      )}
    </section>
  );
}

interface WholeRowProps extends Omit<OpenRow, "button"> {
  readonly id: string;
  readonly table: string;
  readonly hasMoved: boolean;
  readonly onClose: () => void;
}

function WholeRow({ id, table, at, print, columns, hasMoved, onClose }: WholeRowProps) {
  const client = useQueryClient();
  const row = useQuery({
    queryKey: ["research", id, "row", table, at, print],
    queryFn: async ({ signal }) => {
      const values = await getResearchRow(id, { table, at, print }, signal);
      if (values === null) void client.invalidateQueries({ queryKey: ["research", id, "page"] });
      return values;
    },
  });
  const isChanged = hasMoved || row.data === null;
  return (
    <aside ref={takeFocus} tabIndex={-1} className="panel whole-row" aria-label={`Row ${at + 1}`}>
      <header>
        <h2>Row {count.format(at + 1)}</h2>
        <Button look="quiet" onClick={onClose}>
          Close
        </Button>
      </header>
      {!isChanged && didNotLoad(row) && <p role="alert">This row didn't load. Trying again.</p>}
      {isChanged && <p role="alert">This table changed. The rows are up to date now, so choose one again.</p>}
      <dl>
        {!isChanged &&
          row.data !== undefined &&
          columns.map((column, position) => (
            <div key={column}>
              <dt>{column}</dt>
              <dd>
                <Cell value={row.data?.[position] ?? null} />
              </dd>
            </div>
          ))}
      </dl>
    </aside>
  );
}
