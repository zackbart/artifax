import { QueryClient, type UseQueryResult } from "@tanstack/react-query";

export const CHECK_EVERY_MS = 4_000;
const RETRY_AFTER_MS = 500;

export const createClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        networkMode: "always",
        refetchOnReconnect: true,
        retry: 1,
        retryDelay: RETRY_AFTER_MS,
        refetchInterval: ({ state }) => (state.status === "error" ? CHECK_EVERY_MS : false),
      },
      mutations: { networkMode: "always" },
    },
  });

type Loading = Pick<UseQueryResult, "data" | "isError" | "isPlaceholderData" | "errorUpdateCount">;

export const didNotLoad = ({ data, isError, isPlaceholderData, errorUpdateCount }: Loading) =>
  isError || (errorUpdateCount > 0 && (data === undefined || isPlaceholderData));
