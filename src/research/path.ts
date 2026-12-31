import { Effect, Schema } from "effect";
import { FilePath } from "../artifacts/model.ts";
import { ResearchRefused } from "./model.ts";

export const checkPath = (path: string) =>
  Schema.decodeEffect(FilePath)(path).pipe(Effect.mapError(({ message }) => new ResearchRefused({ message })));

export const isNamedBy = (wanted: string, path: string) =>
  path === wanted || (wanted.endsWith("/") && path.startsWith(wanted));
