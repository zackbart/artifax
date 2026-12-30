import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import type { Anchor, Thread } from "../comments/model.ts";
import { listThreads, type OpenArtifact, reply, setResolved, startThread } from "./api.ts";
import { usePage } from "./use-page.ts";

const CHECK_EVERY_MS = 4_000;
const DRAFT = "draft";
const WHOLE_PAGE: Anchor = { page: "index.html", selector: "body", tag: "body", text: "" };
const NONE: ReadonlyArray<Thread> = [];

const addressOf = (artifact: OpenArtifact, page: string) =>
  artifact.contentUrl + page.split("/").map(encodeURIComponent).join("/");

export const useComments = (
  id: string,
  shown: OpenArtifact | undefined,
  frame: RefObject<HTMLIFrameElement | null>,
  goTo: (address: string) => void,
) => {
  const client = useQueryClient();
  const queryKey = ["threads", id];
  const threads = useQuery({
    queryKey,
    queryFn: ({ signal }) => listThreads(id, signal),
    enabled: shown !== undefined,
    refetchInterval: CHECK_EVERY_MS,
  });
  const [isOpen, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [draft, setDraft] = useState<Anchor>();
  const [selected, setSelected] = useState<string>();
  const toReveal = useRef<string>(undefined);

  const all = threads.data ?? NONE;
  const unresolved = useMemo(() => all.filter((thread) => thread.resolvedAt === null), [all]);
  const watched = useMemo(() => {
    if (!isOpen) return [];
    const drafted = draft === undefined ? [] : [{ id: DRAFT, anchor: draft }];
    return [...unresolved.map(({ id: thread, anchor }) => ({ id: thread, anchor })), ...drafted];
  }, [isOpen, unresolved, draft]);

  const write = (anchor: Anchor) => {
    setPicking(false);
    setSelected(undefined);
    setDraft(anchor);
  };

  const page = usePage(frame, { watched, picking, onPicked: write, onCancelled: () => setPicking(false) });
  const { places, reveal } = page;

  useEffect(() => {
    const wanted = toReveal.current;
    if (wanted === undefined || places?.get(wanted) === undefined) return;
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

  const isSaved = (path: string) => shown?.files.some((file) => file.path === path) ?? false;

  const select = (thread: Thread) => {
    setDraft(undefined);
    setSelected(thread.id);
    const { page: path } = thread.anchor;
    if (path === page.path) return reveal(thread.id);
    if (shown === undefined || !isSaved(path)) return;
    toReveal.current = thread.id;
    goTo(addressOf(shown, path));
  };

  const noteFor = ({ id: thread, anchor, resolvedAt }: Thread) => {
    if (resolvedAt !== null) return undefined;
    if (!isSaved(anchor.page)) return `On ${anchor.page}, which was removed`;
    if (page.path !== anchor.page) return page.path === undefined ? undefined : `On ${anchor.page}`;
    if (places === undefined) return undefined;
    const place = places.get(thread);
    if (place === undefined) return "This part is gone from the page";
    if (place.changed) return "This part has changed since";
    return place.rect === null ? "Hidden right now" : undefined;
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
    resolved: useMemo(() => all.filter((thread) => thread.resolvedAt !== null), [all]),
    failed: threads.isError,
    outlined: draft === undefined ? selected : DRAFT,
    noteFor,
    select,
    toggle: () => {
      setOpen(!isOpen);
      setPicking(false);
      setSelected(undefined);
    },
    startPicking: () => {
      if (page.path === undefined) return write(WHOLE_PAGE);
      setDraft(undefined);
      setPicking(true);
    },
    cancel: () => {
      setPicking(false);
      setDraft(undefined);
    },
    start: async (anchor: Anchor, text: string) => {
      const thread = await startThread(id, { anchor, text });
      setDraft(undefined);
      setSelected(thread.id);
      void refresh(thread);
    },
    reply: async (thread: string, text: string) => {
      void refresh(await reply(thread, text));
    },
    resolve: async (thread: string, isResolved: boolean) => {
      const changed = await setResolved(thread, isResolved);
      if (isResolved) setSelected(undefined);
      void refresh(changed);
    },
  };
};

export type Comments = ReturnType<typeof useComments>;
