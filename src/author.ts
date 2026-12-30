const AGENT = "agent:";

export const agentName = (author: string) =>
  author.startsWith(AGENT) ? `${author.slice(AGENT.length)} (agent)` : undefined;
