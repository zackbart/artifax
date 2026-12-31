import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { getResearchFiles } from "./api.ts";
import { CHECK_EVERY_MS, didNotLoad } from "./loading.ts";
import { Button } from "./ui/button.tsx";
import { SearchField } from "./ui/search-field.tsx";

const STEP = 1024;
const UNITS = ["bytes", "KB", "MB"];
const short = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });

const sizeOf = (bytes: number) => {
  const power = bytes < STEP ? 0 : bytes < STEP * STEP ? 1 : 2;
  return `${short.format(bytes / STEP ** power)} ${UNITS[power]}`;
};

const nameOf = (path: string) => path.replace(/\/$/, "").split("/").at(-1);

const foldersIn = (folder: string) => {
  const parts = folder.split("/").filter((part) => part !== "");
  return parts.map((name, index) => ({ name, path: `${parts.slice(0, index + 1).join("/")}/` }));
};

interface FilesProps {
  readonly id: string;
  readonly contentUrl: string;
}

export function ResearchFiles({ id, contentUrl }: FilesProps) {
  const [folder, setFolder] = useState("");
  const [search, setSearch] = useState("");
  const words = search.trim();
  const found = useInfiniteQuery({
    queryKey: ["research", id, "files", folder, words],
    queryFn: ({ pageParam, signal }) => getResearchFiles(id, { folder, search: words, after: pageParam }, signal),
    initialPageParam: "",
    getNextPageParam: ({ next }) => next,
    placeholderData: keepPreviousData,
    refetchInterval: CHECK_EVERY_MS,
  });
  const go = (to: string) => {
    setSearch("");
    setFolder(to);
  };
  const addressOf = (path: string) =>
    `${contentUrl}_research/files/${path.split("/").map(encodeURIComponent).join("/")}`;
  const hasFailed = didNotLoad(found);
  const isOld = hasFailed && found.data !== undefined && !found.isPlaceholderData;
  const pages = hasFailed && !isOld ? [] : (found.data?.pages ?? []);
  const folders = pages.flatMap((page) => page.folders);
  const files = pages.flatMap((page) => page.files);

  return (
    <section className="sheet stored" aria-label="Files">
      <SearchField label={folder === "" ? "Search files" : `Search in ${folder}`} value={search} onChange={setSearch} />
      {folder !== "" && (
        <nav className="trail" aria-label="Folder">
          <Button look="quiet" onClick={() => go("")}>
            Files
          </Button>
          {foldersIn(folder).map(({ name, path }) => (
            <Button key={path} look="quiet" onClick={() => go(path)}>
              {name}
            </Button>
          ))}
        </nav>
      )}
      <ul>
        {folders.map(({ path, files: inside }) => (
          <li key={path}>
            <Button look="quiet" onClick={() => go(path)}>
              {nameOf(path)}/
            </Button>
            <small>
              {inside} {inside === 1 ? "file" : "files"}
            </small>
          </li>
        ))}
        {files.map(({ path, size }) => (
          <li key={path}>
            <a href={`${addressOf(path)}?text`} target="_blank" rel="noreferrer">
              {words === "" ? nameOf(path) : path}
            </a>
            <small>{sizeOf(size)}</small>
            <a href={`${addressOf(path)}?download`} aria-label={`Download ${nameOf(path)}`}>
              Download
            </a>
          </li>
        ))}
      </ul>
      {hasFailed && (
        <p className="notice" role="alert">
          {isOld ? "These files may be out of date. Trying again." : "The files didn't load. Trying again."}
        </p>
      )}
      {!hasFailed && found.isSuccess && folders.length + files.length === 0 && (
        <p className="notice">{words === "" ? "Nothing here." : `No file has "${words}" in its name.`}</p>
      )}
      {found.hasNextPage && (
        <Button look="quiet" onClick={() => void found.fetchNextPage()}>
          Show more
        </Button>
      )}
    </section>
  );
}
