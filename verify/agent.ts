import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

export interface Saved {
  readonly id: string;
  readonly save: number;
  readonly link: string;
  readonly createdBy: string;
  readonly updatedBy: string;
  readonly problems: ReadonlyArray<string>;
}

interface AgentOptions {
  readonly url: string;
  readonly headers?: Record<string, string>;
  readonly fetch?: (url: string | URL, init?: RequestInit) => Promise<Response>;
}

type Files = Readonly<Record<string, string>>;

const asList = (files: Files) => Object.entries(files).map(([path, text]) => ({ path, text }));

export const agentFor = ({ url, headers = {}, fetch }: AgentOptions) => {
  const connect = async () => {
    const client = new Client({ name: "verify", version: "1" }, { versionNegotiation: { mode: "auto" } });
    await client.connect(
      new StreamableHTTPClientTransport(new URL("/agent/mcp", url), {
        requestInit: { headers },
        ...(fetch === undefined ? {} : { fetch }),
      }),
    );
    return client;
  };
  let connection: ReturnType<typeof connect> | undefined;
  const connected = () => (connection ??= connect());

  const attempt = async (name: string, args: Record<string, unknown> = {}) =>
    (await connected()).callTool({ name, arguments: args });

  const call = async <A>(name: string, args?: Record<string, unknown>): Promise<A> => {
    const result = await attempt(name, args);
    if (result.isError === true) throw new Error(`${name} refused: ${JSON.stringify(result.content)}`);
    return result.structuredContent as A;
  };

  return {
    connected,
    call,
    look: async (args: Record<string, unknown>) => {
      const { content, isError } = await attempt("look_at_artifact", args);
      if (isError === true) throw new Error(`look_at_artifact refused: ${JSON.stringify(content)}`);
      const [first, ...rest] = content;
      if (first?.type !== "text") throw new Error("look_at_artifact answered without words");
      const pictures = rest.flatMap((part) => (part.type === "image" ? [part.data] : []));
      return { ...(JSON.parse(first.text) as { shown: string; problems: ReadonlyArray<string> }), pictures };
    },
    refusal: async (name: string, args?: Record<string, unknown>) => {
      const result = await attempt(name, args);
      if (result.isError !== true) throw new Error(`${name} was allowed`);
      return result.content.map((part) => (part.type === "text" ? part.text : "")).join("");
    },
    create: (title: string, files: Files) => call<Saved>("create_artifact", { title, files: asList(files) }),
    save: ({ id, save }: Saved, files: Files) =>
      call<Saved>("update_artifact", { id, basedOn: save, files: asList(files) }),
    remove: ({ id }: Saved) => call("delete_artifact", { id }),
  };
};
