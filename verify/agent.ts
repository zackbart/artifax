export interface Saved {
  readonly id: string;
  readonly save: number;
}

type Files = Readonly<Record<string, string>>;

const asList = (files: Files) => Object.entries(files).map(([path, text]) => ({ path, text }));

export const agentFor = (url: string, email = "agent@example.com") => {
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${url}/api${path}`, {
      method,
      headers: { "content-type": "application/json", "x-dev-user": email },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${await response.text()}`);
    return response;
  };

  return {
    create: async (title: string, files: Files): Promise<Saved> =>
      (await call("POST", "/artifacts", { title, files: asList(files) })).json(),
    save: async ({ id, save }: Saved, files: Files): Promise<Saved> =>
      (await call("POST", `/artifacts/${id}/saves`, { basedOn: save, files: asList(files) })).json(),
    remove: async ({ id }: Saved) => {
      await call("DELETE", `/artifacts/${id}`);
    },
  };
};
