import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { AppState, Platform } from "react-native";
import { retryUnavailableQueries } from "../../lib/api/query-client";
import { useSession } from "../../lib/api/session";
import { drainOutbox, getNextOutboxAttemptAt, subscribeOutbox } from "./outbox";
import { invalidateCaptureQueries } from "./queries";

export const useOutboxDrain = () => {
  const { state } = useSession();
  const client = useQueryClient();
  useEffect(() => {
    if (state.status !== "paired") return;
    const { api, session } = state;
    let live = true;
    let draining = false;
    let version = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cancel = () => {
      version += 1;
      clearTimeout(timer);
    };
    const schedule = () => {
      cancel();
      if (!live || draining) return;
      const request = version;
      void getNextOutboxAttemptAt(session.instanceId)
        .then((next) => {
          if (next === null || request !== version || !live) return;
          timer = setTimeout(
            () => {
              if (Platform.OS === "web" || AppState.currentState === "active") drain();
            },
            Math.max(250, next - Date.now()),
          );
        })
        .catch(() => undefined);
    };
    const drain = () => {
      if (!live || draining) return;
      cancel();
      draining = true;
      void drainOutbox(api, session.instanceId)
        .then((result) => {
          draining = false;
          if (!live) return;
          if (result.sentIds.length) {
            void invalidateCaptureQueries(client);
            void retryUnavailableQueries(client);
          }
          if (!result.authFailed) schedule();
        })
        .catch(() => {
          draining = false;
        });
    };
    const unsubscribe = subscribeOutbox(schedule);
    const listener = AppState.addEventListener("change", (next) => {
      if (next !== "active") return;
      drain();
      void retryUnavailableQueries(client);
    });
    drain();
    return () => {
      live = false;
      cancel();
      unsubscribe();
      listener.remove();
    };
  }, [state, client]);
};
