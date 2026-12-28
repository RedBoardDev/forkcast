import { useEffect, useState } from "react";
import type { ApiClient } from "../../lib/api/client";
import { prepareImageForUpload } from "./image-transcode";
import {
  createMemoryOutboxBackend,
  createOutboxEngine,
  createPassthroughFileStager,
  type DrainResult,
  type EnqueueCaptureInput,
  type OutboxEntry,
} from "./outbox-logic";

/**
 * Web outbox is kept in browser memory for the current tab session only (not persisted across refresh).
 * UI must not promise durable offline survival when `isDurableOffline` is false.
 */
export const isDurableOffline = false;

const passthrough = createPassthroughFileStager();
const engine = createOutboxEngine(createMemoryOutboxBackend(), {
  ...passthrough,
  stageFiles: async (id, files, onStageFile) => {
    const prepared = [];
    for (const [ordinal, file] of files.entries()) {
      onStageFile?.(ordinal);
      prepared.push(
        file.role === "image" ? { ...file, ...(await prepareImageForUpload(file)) } : file,
      );
    }
    return passthrough.stageFiles(id, prepared);
  },
});

export const enqueueCapture = (input: EnqueueCaptureInput): Promise<OutboxEntry> =>
  engine.enqueue(input);

export const drainOutbox = (api: ApiClient, instanceId: string): Promise<DrainResult> =>
  engine.drain(api, instanceId);

const listPendingOutbox = (instanceId?: string | null): Promise<readonly OutboxEntry[]> =>
  engine.listPending(instanceId);

export const getNextOutboxAttemptAt = (instanceId?: string | null): Promise<number | null> =>
  engine.getNextAttemptAt(instanceId);

export const retryOutboxEntry = (id: string): Promise<OutboxEntry | null> => engine.retry(id);

export const getOutboxEntryById = (id: string): Promise<OutboxEntry | null> => engine.getById(id);

export const deleteOutboxEntry = (id: string): Promise<void> => engine.remove(id);

export const subscribeOutbox = (listener: () => void): (() => void) => engine.subscribe(listener);

export const useOutboxEntries = (instanceId: string | null): readonly OutboxEntry[] => {
  const [entries, setEntries] = useState<readonly OutboxEntry[]>([]);

  useEffect(() => {
    let active = true;
    let revision = 0;
    const refresh = () => {
      const request = ++revision;
      void listPendingOutbox(instanceId)
        .then((next) => {
          if (active && request === revision) setEntries(next);
        })
        .catch(() => undefined);
    };
    refresh();
    const unsubscribe = engine.subscribe(refresh);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [instanceId]);

  return entries.filter((entry) => entry.instanceId === null || entry.instanceId === instanceId);
};

export type { DrainResult, EnqueueCaptureInput, OutboxEntry } from "./outbox-logic";
