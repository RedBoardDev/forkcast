import { useInfiniteQuery } from "@tanstack/react-query";
import { useApi, useSession } from "../../lib/api/session";
import { useOutboxEntries } from "./outbox";
import { captureListOptions, countDrafts } from "./queries";

export function useDraftCount() {
  const { state } = useSession();
  const api = useApi();
  const { data } = useInfiniteQuery(captureListOptions(api));
  const pending = useOutboxEntries(state.status === "paired" ? state.session.instanceId : null);
  return countDrafts(pending, data);
}
