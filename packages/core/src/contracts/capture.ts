import { z } from "zod";
import { listQuerySchema, pageSchema } from "./list";
import { recipeViewSchema, recipeWriteSchema, sourceKindSchema } from "./recipe";
import { defineRoute } from "./route";
import { httpUrlSchema } from "./url";

export const CAPTURE_INPUT_KINDS = {
  TEXT: "text",
  URL: "url",
  AUDIO: "audio",
  IMAGE: "image",
  VIDEO: "video",
  PROMPT: "prompt",
} as const;

export const CAPTURE_INTENTS = {
  EXTRACT: "extract",
  GENERATE: "generate",
} as const;

export const CAPTURE_STATUSES = {
  QUEUED: "queued",
  ACQUIRING: "acquiring",
  CONVERTING: "converting",
  NEEDS_INPUT: "needs_input",
  DRAFT_READY: "draft_ready",
  COMMITTED: "committed",
  FAILED: "failed",
  DISCARDED: "discarded",
} as const;

export const CAPTURE_REASON_CODES = {
  INSUFFICIENT_CONTENT: "INSUFFICIENT_CONTENT",
  LOGIN_WALL: "LOGIN_WALL",
  MULTIPLE_RECIPES: "MULTIPLE_RECIPES",
  DUPLICATE_URL: "DUPLICATE_URL",
  AI_UNCONFIGURED: "AI_UNCONFIGURED",
  ASR_UNCONFIGURED: "ASR_UNCONFIGURED",
  FETCH_FAILED: "FETCH_FAILED",
  UNREADABLE_MEDIA: "UNREADABLE_MEDIA",
  EXTRACTION_FAILED: "EXTRACTION_FAILED",
  MEDIA_EXPIRED: "MEDIA_EXPIRED",
} as const;

export const EVIDENCE_KINDS = {
  USER_TEXT: "user_text",
  PAGE_META: "page_meta",
  CAPTION: "caption",
  JSONLD: "jsonld",
  PAGE_TEXT: "page_text",
  AUDIO: "audio",
  IMAGE: "image",
  VIDEO: "video",
  FRAME: "frame",
  TRANSCRIPT: "transcript",
} as const;

export const ASSET_VARIANTS = {
  THUMB: "thumb",
  CARD: "card",
} as const;

export const captureInputKindSchema = z.enum(CAPTURE_INPUT_KINDS);
export const captureIntentSchema = z.enum(CAPTURE_INTENTS);
export const captureStatusSchema = z.enum(CAPTURE_STATUSES);
const captureReasonCodeSchema = z.enum(CAPTURE_REASON_CODES);
export const evidenceKindSchema = z.enum(EVIDENCE_KINDS);
const assetVariantSchema = z.enum(ASSET_VARIANTS);

export type CaptureInputKind = z.infer<typeof captureInputKindSchema>;
export type CaptureIntent = z.infer<typeof captureIntentSchema>;
export type CaptureStatus = z.infer<typeof captureStatusSchema>;
export type CaptureReasonCode = z.infer<typeof captureReasonCodeSchema>;
export type EvidenceKind = z.infer<typeof evidenceKindSchema>;
export type AssetVariant = z.infer<typeof assetVariantSchema>;

const captureMetaFileSchema = z.object({
  ordinal: z.number().int().nonnegative().max(20),
  role: z.string().min(1).max(64),
  mimeType: z.string().max(128).optional(),
  filename: z.string().max(255).optional(),
});

const captureMetaPageSchema = z.object({
  title: z.string().max(500).optional(),
  description: z.string().max(8000).optional(),
  canonicalUrl: httpUrlSchema.optional(),
  author: z.string().max(300).optional(),
  jsonLd: z.array(z.string().max(100_000)).max(20).optional(),
  mainText: z.string().max(100_000).optional(),
});

export const captureMetaSchema = z.object({
  v: z.literal(1),
  inputKind: captureInputKindSchema,
  intent: captureIntentSchema.default("extract"),
  localeHint: z
    .string()
    .regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/)
    .optional(),
  note: z.string().max(10_000).optional(),
  text: z.string().max(100_000).optional(),
  url: httpUrlSchema.optional(),
  page: captureMetaPageSchema.optional(),
  supersedesId: z.uuid().optional(),
  files: z.array(captureMetaFileSchema).max(20).optional(),
});

export type CaptureMeta = z.infer<typeof captureMetaSchema>;
export type CaptureMetaInput = z.input<typeof captureMetaSchema>;

export const MAX_CAPTURE_WARNING_LENGTH = 500;

export const captureDraftSchema = recipeWriteSchema.extend({
  warnings: z.array(z.string().max(MAX_CAPTURE_WARNING_LENGTH)).default([]),
  duplicateRecipeId: z.uuid().nullable().default(null),
  sourceUrl: httpUrlSchema.nullable().default(null),
});

export type CaptureDraft = z.infer<typeof captureDraftSchema>;

export const captureSummarySchema = z.object({
  id: z.uuid(),
  inputKind: captureInputKindSchema,
  intent: captureIntentSchema,
  status: captureStatusSchema,
  runNo: z.number().int().positive(),
  sourceKind: sourceKindSchema.nullable(),
  sourceUrl: z.string().nullable(),
  titleHint: z.string().nullable(),
  // A retired reason on an older capture must not make the entire inbox unreadable.
  reasonCode: z
    .string()
    .pipe(captureReasonCodeSchema.catch(CAPTURE_REASON_CODES.EXTRACTION_FAILED))
    .nullable(),
  errorMessage: z.string().nullable(),
  draftVersion: z.number().int().nonnegative(),
  committedRecipeId: z.uuid().nullable(),
  duplicateRecipeId: z.uuid().nullable().optional(),
  supersedesId: z.uuid().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export type CaptureSummary = z.infer<typeof captureSummarySchema>;

const captureEvidenceSummaryItemSchema = z.object({
  id: z.uuid(),
  partKey: z.string(),
  ordinal: z.number().int().nonnegative(),
  kind: evidenceKindSchema,
  role: z.string(),
  assetId: z.uuid().nullable(),
  textLength: z.number().int().nonnegative().nullable(),
  inheritedFromId: z.uuid().nullable(),
  createdAt: z.iso.datetime(),
});

export type CaptureEvidenceSummaryItem = z.infer<typeof captureEvidenceSummaryItemSchema>;

export const captureDetailSchema = captureSummarySchema.extend({
  draft: captureDraftSchema.nullable(),
  evidenceSummary: z.array(captureEvidenceSummaryItemSchema),
});

export type CaptureDetail = z.infer<typeof captureDetailSchema>;

const captureAssetRefSchema = z.object({
  id: z.uuid(),
  mimeType: z.string(),
  bytes: z.number().int().positive(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  durationMs: z.number().int().nonnegative().nullable(),
  thumbhash: z.string().nullable().optional(),
});

export const coverAssetResponseSchema = z.object({
  id: z.uuid(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  thumbhash: z.string().min(1),
  mimeType: z.string().min(1),
  bytes: z.number().int().positive(),
});

export type CoverAssetResponse = z.infer<typeof coverAssetResponseSchema>;

const captureEvidenceItemSchema = z.object({
  id: z.uuid(),
  partKey: z.string(),
  ordinal: z.number().int().nonnegative(),
  kind: evidenceKindSchema,
  role: z.string(),
  textContent: z.string().nullable(),
  asset: captureAssetRefSchema.nullable(),
  meta: z.record(z.string(), z.unknown()).nullable(),
  inheritedFromId: z.uuid().nullable(),
  createdAt: z.iso.datetime(),
});

export type CaptureEvidenceItem = z.infer<typeof captureEvidenceItemSchema>;

export const captureEvidenceResponseSchema = z.object({
  captureId: z.uuid(),
  items: z.array(captureEvidenceItemSchema),
});

const captureRetryBodySchema = z.object({
  expectedRunNo: z.number().int().positive(),
  allowDuplicate: z.boolean().default(false),
});

const captureCommitModeSchema = z.enum(["draft", "manual"]);

const captureCommitBodySchema = z.object({
  draftVersion: z.number().int().nonnegative(),
  mode: captureCommitModeSchema.default("draft"),
  recipe: recipeWriteSchema,
  tagIds: z.array(z.uuid()).max(50).optional(),
  collectionIds: z.array(z.uuid()).max(50).optional(),
});

export const captureCommitResponseSchema = z.object({
  recipeId: z.uuid(),
  recipe: recipeViewSchema,
});

export const captureListResponseSchema = pageSchema(captureSummarySchema).extend({
  actionableCount: z.number().int().nonnegative(),
});

const captureParams = z.object({ id: z.uuid() });
const assetParams = z.object({ id: z.uuid() });

const queryBool = z
  .union([z.boolean(), z.enum(["true", "false"]).transform((value) => value === "true")])
  .optional();

export const putCapture = defineRoute({
  method: "PUT",
  path: "/v1/captures/:id",
  auth: "any",
  status: 202,
  altStatuses: [200],
  transport: "multipart",
  params: captureParams,
  response: captureSummarySchema,
});

const captureStatusFilterSchema = z.union([captureStatusSchema, z.enum(["open", "all"])]);

export type CaptureStatusFilter = z.infer<typeof captureStatusFilterSchema>;

export const listCaptures = defineRoute({
  method: "GET",
  path: "/v1/captures",
  auth: "any",
  query: listQuerySchema.extend({
    status: captureStatusFilterSchema.optional(),
    actionableOnly: queryBool,
  }),
  response: captureListResponseSchema,
});

export const getCapture = defineRoute({
  method: "GET",
  path: "/v1/captures/:id",
  auth: "any",
  params: captureParams,
  response: captureDetailSchema,
});

export const getCaptureEvidence = defineRoute({
  method: "GET",
  path: "/v1/captures/:id/evidence",
  auth: "any",
  params: captureParams,
  response: captureEvidenceResponseSchema,
});

export const retryCapture = defineRoute({
  method: "POST",
  path: "/v1/captures/:id/retry",
  auth: "any",
  status: 202,
  params: captureParams,
  body: captureRetryBodySchema,
  response: captureSummarySchema,
});

export const deleteCapture = defineRoute({
  method: "DELETE",
  path: "/v1/captures/:id",
  auth: "any",
  status: 204,
  params: captureParams,
  response: z.void(),
});

export const commitCapture = defineRoute({
  method: "POST",
  path: "/v1/captures/:id/commit",
  auth: "any",
  status: 201,
  altStatuses: [200],
  params: captureParams,
  body: captureCommitBodySchema,
  response: captureCommitResponseSchema,
});

export const getAsset = defineRoute({
  method: "GET",
  path: "/v1/assets/:id",
  auth: "any",
  transport: "binary",
  params: assetParams,
  query: z.object({
    variant: assetVariantSchema.optional(),
  }),
  response: z.unknown(),
});

export const uploadCoverAsset = defineRoute({
  method: "POST",
  path: "/v1/assets/cover",
  auth: "any",
  status: 201,
  transport: "multipart",
  response: coverAssetResponseSchema,
});

export const getRecipeProvenance = defineRoute({
  method: "GET",
  path: "/v1/recipes/:id/provenance",
  auth: "any",
  params: z.object({ id: z.uuid() }),
  response: z.object({
    recipeId: z.uuid(),
    items: z.array(
      z.object({
        id: z.uuid(),
        kind: evidenceKindSchema,
        textContent: z.string().nullable(),
        assetId: z.uuid().nullable(),
      }),
    ),
  }),
});
