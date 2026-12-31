import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import type { Anchor, Thread } from "../comments/model.ts";
import { isGone, listThreads, type OpenArtifact, reply, setResolved, startThread } from "./api.ts";
import { CHECK_EVERY_MS } from "./loading.ts";
import { usePage } from "./use-page.ts";

const ENTRY_PATH = "index.html";
const DRAFT = "draft";
const WHOLE_PAGE: Anchor = {
  kind: "part",
  page: ENTRY_PATH,
  selector: "body",
  tag: "body",
  text: "",
  around: { before: "", after: "" },
};
const NONE: ReadonlyArray<Thread> = [];

const HAS_VIEWS: ReadonlyArray<OpenArtifact["main"] | undefined> = ["index.html", "research.json"];

export const addressOf = (artifact: OpenArtifact, page: string, view = "") =>
  artifact.contentUrl + page.split("/").map(encodeURIComponent).join("/") + view;

export const useComments = (
  id: string,
  shown: OpenArtifact | undefined,
  frame: RefObject<HTMLIFrameElement | null>,
  goTo: (address: string) => void,
  onLeave: () => void,
) => {
  const client = useQueryClient();
  const queryKey = ["threads", id];
  const threads = useQuery({
    queryKey,
    queryFn: ({ signal }) => listThreads(id, signal),
    enabled: shown !== undefined,
    refetchInterval: (query) => (isGone(query.state.error) ? false : CHECK_EVERY_MS),
    retry: (failures, error) => !isGone(error) && failures < 2,
  });
  const [isOpen, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [draft, setDraft] = useState<Anchor>();
  const [selected, setSelected] = useState<string>();
  const [unsent, setUnsent] = useState<Readonly<Record<string, string>>>({});
  const toReveal = useRef<string>(undefined);

  const all = threads.data ?? NONE;
  const hasUnsent = (key: string) => (unsent[key] ?? "").trim() !== "";
  const unresolved = useMemo(
    () => all.filter(({ id: thread, resolvedAt }) => resolvedAt === null || (unsent[thread] ?? "").trim() !== ""),
    [all, unsent],
  );
  const watched = useMemo(() => {
    if (!isOpen) return [];
    const drafted = draft === undefined ? [] : [{ id: DRAFT, anchor: draft }];
    return [...unresolved.map(({ id: thread, anchor }) => ({ id: thread, anchor })), ...drafted];
  }, [isOpen, unresolved, draft]);

  const keep = (key: string, text: string) => setUnsent((current) => ({ ...current, [key]: text }));
  const unsentIn = (key: string) => ({ text: unsent[key] ?? "", keep: (text: string) => keep(key, text) });

  const write = (anchor: Anchor, view?: string) => {
    setPicking(false);
    setSelected(undefined);
    setDraft(view !== undefined && HAS_VIEWS.includes(shown?.main) ? { ...anchor, view } : anchor);
  };

  const page = usePage(frame, { watched, picking, onPicked: write, onCancelled: () => setPicking(false), onLeave });
  const { places, reveal } = page;
  if (picking && page.silent) write(WHOLE_PAGE);

  useEffect(() => {
    const wanted = toReveal.current;
    const place = wanted === undefined ? undefined : places?.get(wanted);
    if (wanted === undefined || place === undefined || place.elsewhere === true || place.hidden) return;
    toReveal.current = undefined;
    reveal(wanted);
  }, [places, reveal]);

  useEffect(() => {
    if (!picking) return undefined;
    const cancel = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPicking(false);
    };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [picking]);

  const isSaved = (path: string) => path === ENTRY_PATH || (shown?.files.some((file) => file.path === path) ?? false);

  const select = (thread: Thread) => {
    setPicking(false);
    setDraft(undefined);
    setSelected(thread.id);
    toReveal.current = undefined;
    const { page: path, view } = thread.anchor;
    const place = places?.get(thread.id);
    const isShown = place !== undefined && place.elsewhere !== true && !place.hidden;
    const isAsItWas = view === undefined || view === page.view.current;
    if (page.holds(path) && (isShown || isAsItWas)) return reveal(thread.id);
    if (shown === undefined || !isSaved(path)) return;
    toReveal.current = thread.id;
    goTo(addressOf(shown, path, view));
  };

  const noteFor = ({ id: thread, anchor, resolvedAt }: Thread) => {
    if (resolvedAt !== null) return hasUnsent(thread) ? "Resolved. Replying opens it again." : undefined;
    if (!isSaved(anchor.page)) return `On ${anchor.page}, which was removed`;
    const whereItIs = `On ${anchor.page}${anchor.view ?? ""}`;
    if (!page.holds(anchor.page)) return page.path === undefined ? undefined : whereItIs;
    if (places === undefined) return undefined;
    const place = places.get(thread);
    if (place?.elsewhere === true) return whereItIs;
    if (place === undefined) return "This part is gone from the page";
    if (place.changed) return "This part has changed since";
    return place.hidden ? "Hidden right now" : undefined;
  };

  const refresh = (thread: Thread) => {
    client.setQueryData<ReadonlyArray<Thread>>(queryKey, (current = NONE) =>
      current.some((other) => other.id === thread.id)
        ? current.map((other) => (other.id === thread.id ? thread : other))
        : [...current, thread],
    );
    return client.invalidateQueries({ queryKey });
  };

  return {
    page,
    isOpen,
    picking,
    draft,
    selected,
    unresolved,
    resolved: useMemo(() => all.filter((thread) => !unresolved.includes(thread)), [all, unresolved]),
    failed: threads.isError,
    outlined: draft === undefined ? selected : DRAFT,
    noteFor,
    unsentIn,
    draftWords: unsentIn(DRAFT),
    select,
    open: () => setOpen(true),
    close: () => {
      setOpen(false);
      setPicking(false);
      setSelected(undefined);
    },
    startPicking: () => {
      setDraft(undefined);
      setPicking(true);
    },
    cancel: () => {
      setPicking(false);
      setDraft(undefined);
      keep(DRAFT, "");
    },
    start: async (anchor: Anchor, text: string) => {
      const thread = await startThread(id, { anchor, text });
      setDraft(undefined);
      keep(DRAFT, "");
      setSelected(thread.id);
      void refresh(thread);
    },
    reply: async (thread: string, text: string) => {
      const answered = await reply(thread, text);
      keep(thread, "");
      void refresh(answered);
    },
    resolve: async (thread: string, isResolved: boolean) => {
      const changed = await setResolved(thread, isResolved);
      if (isResolved) setSelected(undefined);
      void refresh(changed);
    },
  };
};

export type Comments = ReturnType<typeof useComments>;
