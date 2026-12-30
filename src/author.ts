const AGENT = "agent:";

export const agentName = (author: string) =>
  author.startsWith(AGENT) ? `${author.slice(AGENT.length)} (agent)` : undefined;

export const writerName = (author: string, throughAgent: boolean, shorten = (name: string) => name) =>
  agentName(author) ?? (throughAgent ? `${shorten(author)}'s agent` : shorten(author));
