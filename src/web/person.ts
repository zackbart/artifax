import { agentName } from "../author.ts";

export const personName = (author: string) => agentName(author) ?? author.split("@", 1)[0] ?? author;
