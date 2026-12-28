import { QueryClient } from "@tanstack/react-query";
import { isApiError } from "./client";

const NO_RETRY_STATUSES = new Set([400, 401, 403, 404, 409, 422, 426]);

export const retryUnavailableQueries = (client: QueryClient) =>
  client.refetchQueries(
    {
      type: "active",
      fetchStatus: "idle",
      predicate: ({ state }) => isApiError(state.error) && state.error.code === "NETWORK",
    },
    { cancelRefetch: false },
  );

export const createQueryClient = (): QueryClient =>
  new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: (failureCount, error) =>
          failureCount < 2 && !(isApiError(error) && NO_RETRY_STATUSES.has(error.status)),
      },
    },
  });
