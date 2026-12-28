import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useIsFocused, usePreventRemove, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Alert, Platform } from "react-native";
import { useApi } from "../../lib/api/session";
import { strings } from "../../lib/strings";
import { feedback } from "../../ui/feedback";
import {
  deleteOutboxEntry,
  drainOutbox,
  getOutboxEntryById,
  isDurableOffline,
  type OutboxEntry,
  subscribeOutbox,
} from "./outbox";
import { CaptureProgressCard, OfflineQueuedCard } from "./progress-card";
import { captureDetailOptions, invalidateCaptureQueries, isCaptureProcessing } from "./queries";
import { classifyCaptureSubmitOutcome } from "./submit-outcome";

interface Submission {
  readonly id: string;
  readonly queued: boolean;
  readonly uploading?: boolean;
  readonly error?: string;
}

export const useCaptureSubmission = (dirty: boolean, busy: boolean, preview: string | null) => {
  const api = useApi();
  const client = useQueryClient();
  const router = useRouter();
  const focused = useIsFocused();
  const [submission, setSubmission] = useState<Submission | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const id = submission?.id;
  const queued = submission?.queued;
  const poll = useQuery(
    captureDetailOptions(
      api,
      id ?? "",
      focused && Boolean(id) && !queued && !submission?.uploading,
    ),
  );
  usePreventRemove(!submission && (dirty || busy), ({ repeat }) => {
    if (busy) return;
    const { discardTitle, discardBody, discardLeave, discardKeep } = strings.editor;
    if (Platform.OS === "web") {
      if (globalThis.confirm?.([discardTitle, discardBody].join("\n"))) repeat();
    } else {
      Alert.alert(discardTitle, discardBody, [
        { text: discardKeep, style: "cancel" },
        { text: discardLeave, style: "destructive", onPress: repeat },
      ]);
    }
  });
  useEffect(() => {
    if (!id || !queued) return;
    let live = true;
    const refresh = () => {
      void getOutboxEntryById(id)
        .then((entry) => {
          if (!live) return;
          if (entry?.status === "sent") setSubmission({ id, queued: false });
          else if (entry?.status === "dead")
            setSubmission({ id, queued: true, error: strings.errors.UNPROCESSABLE });
        })
        .catch(() => undefined);
    };
    const unsubscribe = subscribeOutbox(refresh);
    refresh();
    return () => {
      live = false;
      unsubscribe();
    };
  }, [id, queued]);
  useEffect(() => {
    const data = poll.data;
    if (!focused || !data || data.id !== id || queued || isCaptureProcessing(data.status)) return;
    void client.invalidateQueries({ queryKey: ["captures", "list"] });
    router.replace({ pathname: "/capture/[id]", params: { id: data.id } });
  }, [focused, poll.data, id, queued, client, router]);

  const publish = async (entry: OutboxEntry) => {
    const { instanceId } = entry;
    if (isDurableOffline) setSubmission({ id: entry.id, queued: false, uploading: true });
    const result =
      instanceId === null ? null : await drainOutbox(api, instanceId).catch(() => null);
    void invalidateCaptureQueries(client);
    if (!mounted.current) return null;
    const receipt = result?.sentIds.includes(entry.id)
      ? null
      : await getOutboxEntryById(entry.id).catch(() => null);
    const outcome = classifyCaptureSubmitOutcome({
      entryId: entry.id,
      instanceId,
      isDurableOffline,
      drainResult: result,
      receipt,
    });
    if (outcome.kind === "sent" || outcome.kind === "offline_queued") {
      feedback("success");
      setSubmission({ id: entry.id, queued: outcome.kind === "offline_queued" });
      return null;
    }
    if (outcome.kind === "auth_required" && isDurableOffline) {
      setSubmission({ id: entry.id, queued: true, error: outcome.message });
      return null;
    }
    setSubmission(null);
    await deleteOutboxEntry(entry.id);
    return outcome.message;
  };

  const drafts = () => router.dismissTo("/captures");
  const progress =
    submission === null ? null : queued ? (
      <OfflineQueuedCard
        error={submission.error}
        onClose={() => (router.canGoBack() ? router.back() : drafts())}
        onViewDrafts={drafts}
      />
    ) : (
      <CaptureProgressCard
        status={poll.data?.status ?? "uploading"}
        sourcePreview={preview}
        pollError={poll.isPaused || poll.isError}
        onRetryPoll={() => void poll.refetch()}
        onContinueInBackground={drafts}
      />
    );
  return { publish, progress };
};
