import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { createApiError } from "./client";
import { retryUnavailableQueries } from "./query-client";

const observe = (client: QueryClient, name: string, failure?: "NETWORK" | "UNAUTHENTICATED") => {
  const read = jest.fn(async () => name);
  if (failure) {
    read.mockRejectedValueOnce(
      createApiError(failure, {
        code: failure,
        status: failure === "NETWORK" ? 0 : 401,
        requestId: null,
        details: undefined,
      }),
    );
  }
  const observer = new QueryObserver(client, { queryKey: [name], queryFn: read });
  const unsubscribe = observer.subscribe(() => {});
  const first = observer.refetch({ cancelRefetch: false });
  return { first, read, unsubscribe };
};

it("recovers active network failures without retrying other errors or inactive reads", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  const list = observe(client, "recipes", "NETWORK");
  const facets = observe(client, "facets", "NETWORK");
  const closed = observe(client, "search", "NETWORK");
  const denied = observe(client, "settings", "UNAUTHENTICATED");
  const ready = observe(client, "captures");
  const queries = [list, facets, closed, denied, ready];
  await Promise.all(queries.map((query) => query.first));
  closed.unsubscribe();

  await retryUnavailableQueries(client);

  expect(client.getQueryData(["recipes"])).toBe("recipes");
  expect(client.getQueryData(["facets"])).toBe("facets");
  expect(closed.read).toHaveBeenCalledTimes(1);
  expect(denied.read).toHaveBeenCalledTimes(1);
  expect(ready.read).toHaveBeenCalledTimes(1);
  for (const query of queries) query.unsubscribe();
  client.clear();
});
