import { getMeta } from "@forkcast/core/contracts";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "./session";

export const useServerInfo = (staleTime = 60_000) => {
  const { state } = useSession();
  const api = state.status === "paired" ? state.api : null;
  return useQuery({
    queryKey: ["server", "meta", api?.baseUrl],
    enabled: api !== null,
    queryFn: () => {
      if (!api) throw new Error("Pair a server first");
      return api.call(getMeta);
    },
    retry: false,
    staleTime,
  });
};
