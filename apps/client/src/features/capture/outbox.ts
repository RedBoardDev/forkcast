import type { CaptureMetaInput } from "@forkcast/core/contracts";
import { Directory, File, Paths } from "expo-file-system";
import * as SQLite from "expo-sqlite";
import { useEffect, useState } from "react";
import type { ApiClient } from "../../lib/api/client";
import { prepareImageForUpload } from "./image-transcode";
import {
  createOutboxEngine,
  type DrainResult,
  type EnqueueCaptureInput,
  type EnqueueFileInput,
  type OutboxEntry,
  type OutboxFileItem,
  type OutboxFileStager,
  type OutboxStatus,
  type OutboxStorageBackend,
} from "./outbox-logic";

const OUTBOX_DB_NAME = "forkcast-outbox.db";
const OUTBOX_SCHEMA_VERSION = 2;
const OUTBOX_DIR_NAME = "forkcast-outbox";
const OUTBOX_REL_PREFIX = `${OUTBOX_DIR_NAME}/`;

export const isDurableOffline = true;

interface OutboxRow {
  readonly id: string;
  readonly handoff_id: string | null;
  readonly instance_id: string | null;
  readonly status: string;
  readonly meta_json: string;
  readonly files_json: string;
  readonly attempts: number;
  readonly next_attempt_at: number;
  readonly last_error_code: string | null;
  readonly last_error_message: string | null;
  readonly created_at: number;
}

const VALID_STATUSES: ReadonlySet<string> = new Set<OutboxStatus>([
  "staged",
  "uploading",
  "retrying",
  "sent",
  "dead",
]);

const toStatus = (value: string): OutboxStatus =>
  VALID_STATUSES.has(value) ? (value as OutboxStatus) : "staged";

const rowToEntry = (row: OutboxRow): OutboxEntry => {
  const meta = JSON.parse(row.meta_json) as CaptureMetaInput;
  const files = JSON.parse(row.files_json) as OutboxFileItem[];
  return {
    id: row.id,
    handoffId: row.handoff_id,
    instanceId: row.instance_id,
    status: toStatus(row.status),
    meta,
    files,
    attempts: row.attempts,
    nextAttemptAt: row.next_attempt_at,
    lastErrorCode: row.last_error_code,
    lastErrorMessage: row.last_error_message,
    createdAt: row.created_at,
  };
};

const normalizeFileUri = (uri: string): string => {
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(uri)) return uri;
  return `file://${uri.startsWith("/") ? "" : "/"}${uri}`;
};

const sanitizeFilename = (filename: string, ordinal: number): string => {
  const base = filename.split(/[\\/]/).pop() ?? `file-${ordinal}`;
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
  return `${ordinal}-${cleaned === "" ? "media" : cleaned}`;
};

/**
 * Resolves relative paths stored under `forkcast-outbox/...` (or legacy sandbox-relocated URIs)
 * against the current `Paths.document` so iOS container relocation never breaks queued uploads.
 */
const resolveOutboxFileUri = (storedPath: string): string => {
  if (storedPath.startsWith(OUTBOX_REL_PREFIX)) {
    return new File(Paths.document, storedPath).uri;
  }
  const relMarkerIdx = storedPath.indexOf(`/${OUTBOX_REL_PREFIX}`);
  if (relMarkerIdx !== -1) {
    const relative = storedPath.slice(relMarkerIdx + 1);
    return new File(Paths.document, relative).uri;
  }
  return normalizeFileUri(storedPath);
};

const shouldTranscodeImage = (file: EnqueueFileInput): boolean =>
  file.role === "image" || file.mimeType.toLowerCase().startsWith("image/");

const createNativeFileStager = (): OutboxFileStager => {
  const rootDir = () => new Directory(Paths.document, OUTBOX_DIR_NAME);
  const captureDir = (captureId: string) => new Directory(rootDir(), captureId);

  const cleanupCaptureFiles = async (captureId: string): Promise<void> => {
    try {
      const dir = captureDir(captureId);
      if (dir.exists) dir.delete();
    } catch {
      // Best-effort local cleanup after receipt or deletion.
    }
  };

  return {
    stageFiles: async (
      captureId: string,
      files: readonly EnqueueFileInput[],
      onStageFile?: (ordinal: number) => void,
    ): Promise<readonly OutboxFileItem[]> => {
      if (files.length === 0) return [];
      const dir = captureDir(captureId);
      if (!dir.exists) {
        dir.create({ intermediates: true, idempotent: true });
      }

      const staged: OutboxFileItem[] = [];
      try {
        for (let ordinal = 0; ordinal < files.length; ordinal += 1) {
          const file = files[ordinal];
          if (file === undefined) continue;

          onStageFile?.(ordinal);
          const prepared = shouldTranscodeImage(file) ? await prepareImageForUpload(file) : null;
          const sourceUri = prepared !== null ? prepared.uri : file.uri;
          const mimeType = prepared !== null ? prepared.mimeType : file.mimeType;
          const filename = prepared !== null ? prepared.filename : file.filename;

          const source = new File(normalizeFileUri(sourceUri));
          const destName = sanitizeFilename(filename, ordinal);
          const dest = new File(dir, destName);
          if (dest.exists) dest.delete();
          await source.copy(dest);

          // Remove temporary cache output produced by ImageManipulator once copied to durable storage.
          if (prepared?.transcoded && prepared.uri !== file.uri) {
            try {
              if (source.exists) source.delete();
            } catch {
              // Ignore temporary cache deletion errors.
            }
          }

          staged.push({
            ordinal,
            role: file.role ?? "file",
            localUri: `${OUTBOX_REL_PREFIX}${captureId}/${destName}`,
            mimeType,
            filename,
          });
        }
        return staged;
      } catch (error) {
        await cleanupCaptureFiles(captureId);
        throw error;
      }
    },
    cleanupCaptureFiles,
    resolveFileUri: resolveOutboxFileUri,
  };
};

const createSqliteOutboxBackend = (): OutboxStorageBackend => {
  let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

  const getDb = async (): Promise<SQLite.SQLiteDatabase> => {
    if (dbPromise === null) {
      dbPromise = (async () => {
        const db = await SQLite.openDatabaseAsync(OUTBOX_DB_NAME);
        await db.execAsync("PRAGMA journal_mode = WAL;");
        const versionRow = await db.getFirstAsync<{ user_version: number }>("PRAGMA user_version;");
        const version = versionRow?.user_version ?? 0;
        if (version < 1) {
          await db.execAsync(`
            CREATE TABLE IF NOT EXISTS outbox_captures (
              id TEXT PRIMARY KEY NOT NULL,
              handoff_id TEXT,
              instance_id TEXT,
              status TEXT NOT NULL,
              meta_json TEXT NOT NULL,
              files_json TEXT NOT NULL,
              attempts INTEGER NOT NULL DEFAULT 0,
              next_attempt_at INTEGER NOT NULL,
              last_error_code TEXT,
              last_error_message TEXT,
              created_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_outbox_status_next
              ON outbox_captures (status, next_attempt_at);
          `);
        }
        if (version < OUTBOX_SCHEMA_VERSION) {
          await db.execAsync(`
            DROP INDEX IF EXISTS idx_outbox_handoff_id;
            UPDATE outbox_captures
              SET handoff_id = NULL,
                  meta_json = '{"v":1,"inputKind":"text","intent":"extract"}',
                  files_json = '[]'
              WHERE status = 'sent';
            CREATE UNIQUE INDEX IF NOT EXISTS idx_outbox_active_handoff_id
              ON outbox_captures (handoff_id)
              WHERE handoff_id IS NOT NULL AND status != 'sent';
            PRAGMA user_version = ${OUTBOX_SCHEMA_VERSION};
          `);
        }
        return db;
      })();
    }
    return dbPromise;
  };

  return {
    init: async () => {
      await getDb();
    },
    findByHandoffId: async (handoffId, instanceId) => {
      const db = await getDb();
      const row =
        instanceId === undefined || instanceId === null
          ? await db.getFirstAsync<OutboxRow>(
              "SELECT * FROM outbox_captures WHERE handoff_id = ? AND status != 'sent' LIMIT 1;",
              [handoffId],
            )
          : await db.getFirstAsync<OutboxRow>(
              `SELECT * FROM outbox_captures
               WHERE handoff_id = ?
                 AND status != 'sent'
                 AND (instance_id IS NULL OR instance_id = ?)
               LIMIT 1;`,
              [handoffId, instanceId],
            );
      return row === null ? null : rowToEntry(row);
    },
    getById: async (id) => {
      const db = await getDb();
      const row = await db.getFirstAsync<OutboxRow>(
        "SELECT * FROM outbox_captures WHERE id = ? LIMIT 1;",
        [id],
      );
      return row === null ? null : rowToEntry(row);
    },
    insert: async (entry) => {
      const db = await getDb();
      await db.runAsync(
        `INSERT INTO outbox_captures (
          id, handoff_id, instance_id, status, meta_json, files_json,
          attempts, next_attempt_at, last_error_code, last_error_message, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          entry.id,
          entry.handoffId,
          entry.instanceId,
          entry.status,
          JSON.stringify(entry.meta),
          JSON.stringify(entry.files),
          entry.attempts,
          entry.nextAttemptAt,
          entry.lastErrorCode,
          entry.lastErrorMessage,
          entry.createdAt,
        ],
      );
    },
    update: async (entry) => {
      const db = await getDb();
      await db.runAsync(
        `UPDATE outbox_captures
         SET handoff_id = ?, instance_id = ?, status = ?, meta_json = ?, files_json = ?,
             attempts = ?, next_attempt_at = ?, last_error_code = ?, last_error_message = ?
         WHERE id = ?;`,
        [
          entry.handoffId,
          entry.instanceId,
          entry.status,
          JSON.stringify(entry.meta),
          JSON.stringify(entry.files),
          entry.attempts,
          entry.nextAttemptAt,
          entry.lastErrorCode,
          entry.lastErrorMessage,
          entry.id,
        ],
      );
    },
    claimForUpload: async (id, instanceId, nowMs) => {
      const db = await getDb();
      const result = await db.runAsync(
        `UPDATE outbox_captures
         SET instance_id = ?, status = 'uploading'
         WHERE id = ?
           AND (instance_id IS NULL OR instance_id = ?)
           AND (status = 'staged' OR (status = 'retrying' AND next_attempt_at <= ?));`,
        [instanceId, id, instanceId, nowMs],
      );
      if (result.changes !== 1) return null;
      const row = await db.getFirstAsync<OutboxRow>(
        "SELECT * FROM outbox_captures WHERE id = ? LIMIT 1;",
        [id],
      );
      return row === null ? null : rowToEntry(row);
    },
    pruneSentReceipts: async (keepLimit) => {
      const db = await getDb();
      await db.runAsync(
        `DELETE FROM outbox_captures
         WHERE status = 'sent'
           AND id NOT IN (
             SELECT id FROM outbox_captures
             WHERE status = 'sent'
             ORDER BY created_at DESC
             LIMIT ?
           );`,
        [keepLimit],
      );
    },
    remove: async (id) => {
      const db = await getDb();
      await db.runAsync("DELETE FROM outbox_captures WHERE id = ?;", [id]);
    },
    listAll: async () => {
      const db = await getDb();
      const rows = await db.getAllAsync<OutboxRow>(
        "SELECT * FROM outbox_captures WHERE status != 'sent' ORDER BY created_at ASC;",
      );
      return rows.map(rowToEntry);
    },
    resetStaleUploading: async () => {
      const db = await getDb();
      await db.runAsync("UPDATE outbox_captures SET status = 'staged' WHERE status = 'uploading';");
    },
  };
};

const engine = createOutboxEngine(createSqliteOutboxBackend(), createNativeFileStager());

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
