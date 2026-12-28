import { createTag, type Season, SOURCE_KINDS, type Unit } from "@forkcast/core/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { usePreventRemove } from "expo-router";
import {
  type ComponentRef,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { isApiError } from "../../lib/api/client";
import { useApi } from "../../lib/api/session";
import { strings } from "../../lib/strings";
import {
  AppText,
  Button,
  FilterChip,
  GlassIconButton,
  Icon,
  radii,
  Segments,
  Tactile,
  useTokens,
} from "../../ui";
import { feedback } from "../../ui/feedback";
import { useFieldVisibility } from "../../ui/field-visibility";
import { type as typography } from "../../ui/tokens";
import { prepareImageForUpload } from "../capture/image-transcode";
import { normalizePickedImage } from "../capture/media-capture";
import { libraryFacetsOptions } from "../library/queries";
import { unitsOptions } from "./display";
import { EditorFacts } from "./editor-facts";
import { EditorIngredientsSection, QuickAddRow } from "./editor-ingredients";
import {
  CatalogMatchModal,
  PasteIngredientsModal,
  type PasteInsertMeta,
  UnitPickerModal,
} from "./editor-modals";
import { type EditorPage, editorPage, firstErrorSection, type SectionKey } from "./editor-pages";
import {
  buildEditorSubmitPayload,
  createInitialEditorState,
  type EditorInitialValue,
  type EditorLine,
  type EditorMode,
  type EditorSubmitPayload,
  editorReducer,
  isLineBlank,
  type ParsedInsertLine,
  type SourceKind,
} from "./editor-state";
import { EditorStepsSection } from "./editor-steps";

export interface RecipeEditorProps {
  readonly mode: EditorMode;
  readonly initialPage?: EditorPage;
  readonly initialValue: EditorInitialValue;
  readonly submitLabel: string;
  readonly onSubmit: (payload: EditorSubmitPayload) => Promise<() => void>;
  readonly onEditing?: () => void;
  readonly onCancel: () => void;
  readonly banner?: { readonly title: string; readonly body: string } | null;
  readonly topAccessory?: ReactNode;
  readonly conflictMessage?: string | null;
  readonly onReloadConflict?: () => void;
}

const SOURCE_KIND_LIST: readonly SourceKind[] = [
  SOURCE_KINDS.WEB,
  SOURCE_KINDS.SOCIAL,
  SOURCE_KINDS.BOOK,
  SOURCE_KINDS.PERSON,
  SOURCE_KINDS.OTHER,
];

type UnitPickerTarget =
  | { readonly kind: "unit"; readonly groupId: string; readonly lineId: string }
  | { readonly kind: "pack"; readonly groupId: string; readonly lineId: string };

interface CatalogTarget {
  readonly groupId: string;
  readonly lineId: string;
}

const errorMessageFromUnknown = (err: unknown): string => {
  if (isApiError(err)) {
    if (err.code in strings.errors) {
      return strings.errors[err.code as keyof typeof strings.errors];
    }
    return strings.errors.generic;
  }
  return strings.errors.generic;
};

export const RecipeEditor = ({
  mode,
  initialPage = "basics",
  initialValue,
  submitLabel,
  onSubmit,
  onCancel,
  onEditing,
  banner,
  topAccessory,
  conflictMessage,
  onReloadConflict,
}: RecipeEditorProps) => {
  const api = useApi();
  const tokens = useTokens();
  const [page, setPage] = useState<EditorPage>(initialPage);
  const [typing, setTyping] = useState(false);
  const focusTitle = useRef(mode === "create");
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setTyping(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setTyping(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const queryClient = useQueryClient();

  const [state, dispatch] = useReducer(editorReducer, initialValue, createInitialEditorState);
  const [validate, setValidate] = useState(false);
  const errors = useMemo(() => {
    if (!validate) return null;
    const result = buildEditorSubmitPayload(state);
    return result.ok ? null : result.errors;
  }, [state, validate]);
  const invalidPage = errors ? editorPage(firstErrorSection(errors)) : null;
  const descriptionRef = useRef<ComponentRef<typeof TextInput> | null>(null);
  const rowY = useRef(new Map<string, number>());
  const recordRow = useCallback((id: string, y: number) => {
    rowY.current.set(id, y);
  }, []);
  const lastUndo = state.undoStack.at(-1);
  const undoLabel = lastUndo?.kind === "insert" ? strings.editor.undoInsert : strings.editor.undo;
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [allowExit, setAllowExit] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [localCoverUri, setLocalCoverUri] = useState<string | null>(null);
  const [coverImageFailed, setCoverImageFailed] = useState(false);
  const [coverError, setCoverError] = useState<string | null>(null);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [dismissedNotice, setDismissedNotice] = useState<typeof lastUndo>(undefined);
  const [tagError, setTagError] = useState<string | null>(null);

  const [detailsOpen, setDetailsOpen] = useState(false);
  const [orgOpen, setOrgOpen] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [newTagDraft, setNewTagDraft] = useState("");

  const [pasteTargetGroupId, setPasteTargetGroupId] = useState<string | null>(null);
  const [unitPickerTarget, setUnitPickerTarget] = useState<UnitPickerTarget | null>(null);
  const [catalogTarget, setCatalogTarget] = useState<CatalogTarget | null>(null);

  const fields = useFieldVisibility();
  const sectionYRef = useRef<Partial<Record<SectionKey, number>>>({});

  const unitsQuery = useQuery(unitsOptions(api));
  const facetsQuery = useQuery(libraryFacetsOptions(api));

  const unitsMap = unitsQuery.data ?? new Map<string, Unit>();
  const unitsList = useMemo(() => [...unitsMap.values()], [unitsMap]);

  const confirmDiscard = useCallback((proceed: () => void) => {
    if (Platform.OS === "web") {
      const ok =
        typeof globalThis.confirm === "function"
          ? globalThis.confirm(`${strings.editor.discardTitle}\n${strings.editor.discardBody}`)
          : true;
      if (ok) proceed();
      return;
    }
    Alert.alert(strings.editor.discardTitle, strings.editor.discardBody, [
      { text: strings.editor.discardKeep, style: "cancel" },
      { text: strings.editor.discardLeave, style: "destructive", onPress: proceed },
    ]);
  }, []);

  const preventRemove = (state.dirty || uploadingCover || submitting) && !allowExit;
  useEffect(() => {
    if (preventRemove) onEditing?.();
  }, [preventRemove, onEditing]);
  const disablePrevention = usePreventRemove(preventRemove, ({ repeat }) => {
    if (submitting) return;
    confirmDiscard(() => {
      setAllowExit(true);
      repeat();
    });
  });

  const createTagMutation = useMutation({
    mutationFn: (name: string) => api.call(createTag, { body: { name } }),
    onSuccess: (created) => {
      setTagError(null);
      dispatch({ type: "ADD_TAG", tagId: created.id });
      setNewTagDraft("");
      void queryClient.invalidateQueries({ queryKey: ["library", "facets"] });
      void queryClient.invalidateQueries({ queryKey: ["search"] });
    },
    onError: (err) => {
      setTagError(
        isApiError(err) ? errorMessageFromUnknown(err) : strings.editor.actions.tagCreateError,
      );
    },
  });

  const screenTitle =
    mode === "create"
      ? strings.editor.createTitle
      : mode === "edit"
        ? strings.editor.editTitle
        : strings.editor.reviewTitle;

  const estimatedLines = state.groups.reduce(
    (n, group) => n + group.lines.filter((line) => line.qtyOrigin === "estimated").length,
    0,
  );
  const showEstimates = estimatedLines > 0 || (state.servingsEstimated && state.timesEstimated);
  const estimateSummary = strings.editor.estimates(
    state.servingsEstimated,
    state.timesEstimated,
    estimatedLines,
  );
  const selectedTagSet = useMemo(() => new Set(state.tagIds), [state.tagIds]);
  const selectedCollectionSet = useMemo(() => new Set(state.collectionIds), [state.collectionIds]);

  const findLine = (groupId: string, lineId: string): EditorLine | undefined =>
    state.groups.find((g) => g.localId === groupId)?.lines.find((l) => l.localId === lineId);

  const activeUnitLine =
    unitPickerTarget === null
      ? undefined
      : findLine(unitPickerTarget.groupId, unitPickerTarget.lineId);

  const activeCatalogLine =
    catalogTarget === null ? undefined : findLine(catalogTarget.groupId, catalogTarget.lineId);

  const handleCancelPress = () => {
    if (submitting) return;
    if (!preventRemove) {
      onCancel();
      return;
    }
    confirmDiscard(() => {
      setAllowExit(true);
      disablePrevention();
      onCancel();
    });
  };

  const handleSave = async () => {
    if (submitting || uploadingCover || conflictMessage) return;
    setSubmitError(null);
    Keyboard.dismiss();
    const commit = { type: "COMMIT_QUICK_ADD", units: unitsList } as const;
    const ready = editorReducer(state, commit);
    if (ready !== state) dispatch(commit);
    const built = buildEditorSubmitPayload(ready);
    if (!built.ok) {
      setValidate(true);

      if (built.errors.cuisine) setDetailsOpen(true);
      if (built.errors.tagsLimit || built.errors.collectionsLimit) setOrgOpen(true);
      if (built.errors.sourceUrl || built.errors.sourceAuthor) setSourceOpen(true);
      const firstLineErrId = Object.keys(built.errors.lines)[0];
      if (firstLineErrId !== undefined) setEditingLineId(firstLineErrId);

      const targetSection = firstErrorSection(built.errors);
      setPage(editorPage(targetSection));
      const stepId = Object.keys(built.errors.steps)[0];
      const groupId =
        Object.keys(built.errors.groups)[0] ??
        ready.groups.find((group) => group.lines.some((line) => line.localId === firstLineErrId))
          ?.localId;
      requestAnimationFrame(() => {
        let y = sectionYRef.current[targetSection];
        if (y !== undefined && targetSection === "ingredients" && groupId) {
          y += rowY.current.get(groupId) ?? 0;
          if (firstLineErrId && !built.errors.groups[groupId])
            y += rowY.current.get(firstLineErrId) ?? 0;
        }
        if (y !== undefined && targetSection === "steps" && stepId)
          y += rowY.current.get(stepId) ?? 0;
        if (y !== undefined) {
          fields.ref.current?.scrollTo({ y: Math.max(0, y - 12), animated: true });
        }
      });
      feedback("error");
      return;
    }
    setValidate(false);
    setSubmitting(true);
    try {
      const navigate = await onSubmit(built.payload);
      disablePrevention();
      navigate();
      setAllowExit(true);
      feedback("success");
    } catch (err) {
      setSubmitError(errorMessageFromUnknown(err));
      feedback("error");
    } finally {
      setSubmitting(false);
    }
  };

  const undo = () => {
    setDismissedNotice(undefined);
    feedback("selection");
    dispatch({ type: "UNDO" });
  };

  const handleCreateTag = () => {
    const trimmed = newTagDraft.trim();
    if (trimmed === "" || createTagMutation.isPending || submitting) return;
    setTagError(null);
    createTagMutation.mutate(trimmed);
  };

  const uploadSelectedCover = async (asset: ImagePicker.ImagePickerAsset) => {
    setCoverError(null);
    setCoverImageFailed(false);
    setUploadingCover(true);
    const normalized = normalizePickedImage(asset, 0, "cover");
    // Retain immediate local preview URI until the remote asset finishes loading.
    setLocalCoverUri(normalized.uri);

    try {
      const prepared = await prepareImageForUpload({
        uri: normalized.uri,
        mimeType: normalized.mimeType,
        filename: normalized.filename,
        ...(normalized.blob !== undefined ? { blob: normalized.blob } : {}),
      });
      const uploaded = await api.uploadCover({
        uri: prepared.uri,
        mimeType: prepared.mimeType,
        name: prepared.filename,
        ...(prepared.blob !== undefined ? { blob: prepared.blob } : {}),
      });
      dispatch({
        type: "SET_META",
        patch: { imageAssetId: uploaded.id, imageThumbhash: uploaded.thumbhash },
      });
      feedback("success");
    } catch (err) {
      setLocalCoverUri(null);
      setCoverError(
        isApiError(err) ? errorMessageFromUnknown(err) : strings.editor.cover.uploadError,
      );
      feedback("error");
    } finally {
      setUploadingCover(false);
    }
  };

  const handlePickCoverFromGallery = async () => {
    if (uploadingCover || submitting) return;
    setCoverError(null);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsMultipleSelection: false,
        quality: 0.9,
      });
      if (result.canceled || result.assets.length === 0) return;
      const first = result.assets[0];
      if (first === undefined) return;
      await uploadSelectedCover(first);
    } catch {
      setCoverError(strings.editor.cover.uploadError);
    }
  };

  const handleTakeCoverPhoto = async () => {
    if (uploadingCover || submitting) return;
    setCoverError(null);
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setCoverError(strings.editor.cover.cameraPermissionDenied);
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        quality: 0.9,
      });
      if (result.canceled || result.assets.length === 0) return;
      const first = result.assets[0];
      if (first === undefined) return;
      await uploadSelectedCover(first);
    } catch {
      setCoverError(strings.editor.cover.uploadError);
    }
  };

  const handleRemoveCover = () => {
    if (uploadingCover || submitting) return;
    setCoverError(null);
    setLocalCoverUri(null);
    setCoverImageFailed(false);
    dispatch({ type: "SET_META", patch: { imageAssetId: null, imageThumbhash: null } });
    feedback("selection");
  };

  const handleOpenPaste = useCallback((groupId: string) => {
    setPasteTargetGroupId(groupId);
  }, []);

  const handleOpenUnitPicker = useCallback(
    (kind: "unit" | "pack", groupId: string, lineId: string) => {
      setUnitPickerTarget({ kind, groupId, lineId });
    },
    [],
  );

  const handleOpenCatalogPicker = useCallback((groupId: string, lineId: string) => {
    setCatalogTarget({ groupId, lineId });
  }, []);

  const handlePasteInsert = (
    groupId: string,
    lines: readonly ParsedInsertLine[],
    meta: PasteInsertMeta,
  ) => {
    dispatch({ type: "INSERT_PARSED_LINES", groupId, lines, pasteFallback: meta.fallbackUsed });
  };

  const collections = facetsQuery.data?.collections ?? [];
  const tags = facetsQuery.data?.tags ?? [];
  const cuisines = facetsQuery.data?.cuisines ?? [];
  const seasonTags = tags.filter((t) => t.kind === "season");
  const userTags = tags.filter((t) => t.kind === "user");

  const baseLang = state.language.split("-")[0]?.toLowerCase() ?? "fr";
  const showOtherLang = baseLang !== "fr" && baseLang !== "en";
  const hasCover = state.imageAssetId !== null || localCoverUri !== null;

  const soleGroup = state.groups.length === 1 ? state.groups[0] : undefined;
  const editingInGroup = soleGroup?.lines.some((line) => line.localId === editingLineId);
  const nextPage = page === "basics" ? "ingredients" : page === "ingredients" ? "steps" : null;
  const switchPage = (next: EditorPage) => {
    if (page === next) return;
    if (next === "basics" || mode !== "create") Keyboard.dismiss();
    setPage(next);
  };
  const recordSectionY = (key: SectionKey) => (y: number) => {
    sectionYRef.current[key] = y;
  };

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: tokens.background }]}>
      <KeyboardAvoidingView
        style={styles.screen}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View
          style={[
            styles.topBar,
            {
              backgroundColor: tokens.background,
              borderBottomColor: tokens.hairline,
            },
          ]}
        >
          <GlassIconButton
            plain
            disabled={submitting}
            icon="x"
            label={strings.editor.cancel}
            onPress={handleCancelPress}
          />

          <View style={styles.flex1}>
            <AppText variant="body" style={[styles.headerTitle, styles.bold]} numberOfLines={2}>
              {screenTitle}
            </AppText>
          </View>

          <View style={styles.headerRight}>
            {state.undoStack.length > 0 ? (
              <Pressable
                disabled={submitting}
                onPress={undo}
                accessibilityRole="button"
                accessibilityLabel={undoLabel}
                style={[styles.undoBtn, { backgroundColor: tokens.oliveTint }]}
              >
                <Icon name="rotateCcw" size={18} color={tokens.oliveText} />
              </Pressable>
            ) : (
              <View style={styles.headerRightSpacer} />
            )}
          </View>
        </View>

        <View style={styles.pages}>
          <Segments
            options={
              [
                {
                  value: "basics",
                  label: strings.editor.sections.basics,
                  invalid: invalidPage === "basics",
                },
                {
                  value: "ingredients",
                  label: strings.editor.sections.ingredients,
                  invalid: invalidPage === "ingredients",
                },
                {
                  value: "steps",
                  label: strings.editor.sections.steps,
                  invalid: invalidPage === "steps",
                },
              ] as const
            }
            selected={page}
            onSelect={switchPage}
          />
        </View>
        <ScrollView
          key={page}
          {...fields}
          keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.scrollContent}
        >
          {page === "basics" ? (
            <>
              <View
                onLayout={(e) => recordSectionY("title")(e.nativeEvent.layout.y)}
                style={styles.document}
              >
                <TextInput
                  value={state.title}
                  editable={!submitting}
                  autoFocus={focusTitle.current}
                  onFocus={() => {
                    focusTitle.current = false;
                  }}
                  accessibilityLabel={strings.editor.fields.titleLabel}
                  multiline
                  scrollEnabled={false}
                  submitBehavior="submit"
                  returnKeyType="next"
                  onSubmitEditing={() => {
                    if (mode === "create" && state.title.trim()) switchPage("ingredients");
                    else descriptionRef.current?.focus();
                  }}
                  onChangeText={(title) => dispatch({ type: "SET_META", patch: { title } })}
                  placeholder={strings.editor.fields.titlePlaceholder}
                  placeholderTextColor={tokens.textSecondary}
                  style={[typography.recipeTitle, styles.titleInput, { color: tokens.text }]}
                />
                {errors?.title ? (
                  <AppText variant="caption" tone="coral">
                    {strings.editor.validation[errors.title]}
                  </AppText>
                ) : null}
                <TextInput
                  ref={descriptionRef}
                  editable={!submitting}
                  multiline
                  scrollEnabled={false}
                  accessibilityLabel={strings.editor.fields.descriptionLabel}
                  placeholder={strings.editor.fields.descriptionPlaceholder}
                  placeholderTextColor={tokens.textSecondary}
                  style={[styles.description, { color: tokens.text }]}
                  value={state.description}
                  onChangeText={(description) =>
                    dispatch({ type: "SET_META", patch: { description } })
                  }
                />
                {errors?.description ? (
                  <AppText variant="caption" tone="coral">
                    {strings.editor.validation[errors.description]}
                  </AppText>
                ) : null}
                <View style={styles.coverRow}>
                  <Tactile
                    disabled={uploadingCover || submitting}
                    style={styles.coverPicker}
                    onPress={() => void handlePickCoverFromGallery()}
                  >
                    <View style={[styles.coverThumb, { backgroundColor: tokens.oliveTint }]}>
                      {uploadingCover ? (
                        <ActivityIndicator color={tokens.oliveText} />
                      ) : hasCover && !coverImageFailed ? (
                        <Image
                          source={
                            localCoverUri !== null
                              ? { uri: localCoverUri }
                              : state.imageAssetId !== null
                                ? api.assetImageSource(state.imageAssetId, "thumb")
                                : null
                          }
                          placeholder={
                            state.imageThumbhash ? { thumbhash: state.imageThumbhash } : null
                          }
                          contentFit="cover"
                          style={StyleSheet.absoluteFill}
                          onError={() => setCoverImageFailed(true)}
                        />
                      ) : (
                        <Icon name="image" size={23} color={tokens.oliveText} />
                      )}
                    </View>
                    <AppText variant="secondary" style={[styles.flex1, styles.bold]} tone="olive">
                      {uploadingCover
                        ? strings.editor.cover.uploading
                        : hasCover
                          ? strings.editor.cover.changePhoto
                          : strings.editor.cover.pickPhoto}
                    </AppText>
                  </Tactile>
                  {Platform.OS !== "web" ? (
                    <GlassIconButton
                      icon="camera"
                      disabled={uploadingCover || submitting}
                      label={strings.editor.cover.takePhoto}
                      onPress={() => void handleTakeCoverPhoto()}
                    />
                  ) : null}
                  {hasCover ? (
                    <GlassIconButton
                      icon="trash"
                      color={tokens.coralText}
                      disabled={uploadingCover || submitting}
                      label={strings.editor.cover.removePhoto}
                      onPress={handleRemoveCover}
                    />
                  ) : null}
                </View>
                {coverError ? (
                  <AppText variant="caption" tone="coral">
                    {coverError}
                  </AppText>
                ) : null}
              </View>
              {topAccessory ?? null}

              {banner ? (
                <View
                  style={[
                    styles.bannerCard,
                    { backgroundColor: tokens.oliveTint, borderColor: tokens.oliveText },
                  ]}
                >
                  <AppText variant="secondary" tone="olive" style={styles.bold}>
                    {banner.title}
                  </AppText>
                  <AppText variant="secondary" tone="olive">
                    {banner.body}
                  </AppText>
                </View>
              ) : null}

              {showEstimates ? (
                <View
                  style={[
                    styles.bannerCard,
                    { backgroundColor: tokens.estimatedTint, borderColor: tokens.estimatedBorder },
                  ]}
                >
                  <View style={styles.bannerTopRow}>
                    <View style={styles.flex1}>
                      <AppText
                        variant="secondary"
                        style={[styles.bold, { color: tokens.estimatedText }]}
                      >
                        {strings.editor.estimatedBannerTitle}
                      </AppText>
                      <Tactile
                        style={styles.estimateAction}
                        disabled={submitting}
                        onPress={() => {
                          if (estimatedLines > 0) {
                            switchPage("ingredients");
                          } else {
                            fields.ref.current?.scrollTo({ y: sectionYRef.current.servings ?? 0 });
                          }
                        }}
                      >
                        <AppText
                          variant="secondary"
                          style={{ color: tokens.estimatedText, flexShrink: 1 }}
                        >
                          {estimateSummary}
                        </AppText>
                        <Icon name="chevronRight" size={18} color={tokens.estimatedText} />
                      </Tactile>
                    </View>
                    <Pressable
                      disabled={submitting}
                      onPress={() => {
                        feedback("selection");
                        dispatch({ type: "CONFIRM_ALL_ESTIMATES" });
                      }}
                      accessibilityRole="button"
                      style={styles.confirmAllPill}
                    >
                      <Icon name="check" size={16} color={tokens.oliveText} />
                      <Text style={[styles.confirmAllText, { color: tokens.oliveText }]}>
                        {strings.editor.confirmAllEstimates}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}

              <View onLayout={(e) => recordSectionY("servings")(e.nativeEvent.layout.y)}>
                <EditorFacts
                  state={state}
                  errors={errors}
                  disabled={submitting}
                  dispatch={dispatch}
                />
              </View>
            </>
          ) : null}
          {page === "ingredients" ? (
            <View onLayout={(e) => recordSectionY("ingredients")(e.nativeEvent.layout.y)}>
              <EditorIngredientsSection
                recordRow={recordRow}
                groups={state.groups}
                language={state.language}
                unitsMap={unitsMap}
                unitsList={unitsList}
                errors={errors}
                editingLineId={editingLineId}
                submitting={submitting}
                onSetEditingLineId={setEditingLineId}
                onOpenPaste={handleOpenPaste}
                onOpenUnitPicker={handleOpenUnitPicker}
                onOpenCatalogPicker={handleOpenCatalogPicker}
                dispatch={dispatch}
              />
            </View>
          ) : null}

          {page === "steps" ? (
            <View onLayout={(e) => recordSectionY("steps")(e.nativeEvent.layout.y)}>
              <EditorStepsSection
                recordRow={recordRow}
                steps={state.steps}
                errors={errors}
                submitting={submitting}
                dispatch={dispatch}
              />
            </View>
          ) : null}

          {page === "basics" ? (
            <>
              <View
                onLayout={(e) => recordSectionY("details")(e.nativeEvent.layout.y)}
                style={[styles.card, { borderTopColor: tokens.hairline }]}
              >
                <Pressable
                  accessibilityState={{ expanded: detailsOpen }}
                  onPress={() => setDetailsOpen((prev) => !prev)}
                  accessibilityRole="button"
                  style={styles.disclosureHeader}
                >
                  <AppText variant="body" style={{ fontWeight: "600", flexShrink: 1 }}>
                    {strings.editor.sections.details}
                  </AppText>
                  <Icon
                    name={detailsOpen ? "chevronUp" : "chevronDown"}
                    size={18}
                    color={tokens.textSecondary}
                  />
                </Pressable>

                {detailsOpen ? (
                  <View style={styles.disclosureBody}>
                    <View style={styles.field}>
                      <AppText variant="caption" tone="secondary" style={styles.bold}>
                        {strings.editor.fields.languageLabel}
                      </AppText>
                      <View style={styles.chipsWrap}>
                        <FilterChip
                          label={strings.editor.languages.fr}
                          selected={baseLang === "fr"}
                          onPress={() => {
                            if (!submitting)
                              dispatch({ type: "SET_META", patch: { language: "fr" } });
                          }}
                        />
                        <FilterChip
                          label={strings.editor.languages.en}
                          selected={baseLang === "en"}
                          onPress={() => {
                            if (!submitting)
                              dispatch({ type: "SET_META", patch: { language: "en" } });
                          }}
                        />
                        {showOtherLang ? (
                          <FilterChip label={baseLang.toUpperCase()} selected />
                        ) : null}
                      </View>
                    </View>

                    <View style={styles.field}>
                      <AppText variant="caption" tone="secondary" style={styles.bold}>
                        {strings.editor.fields.cuisineLabel}
                      </AppText>
                      <TextInput
                        value={state.cuisine}
                        editable={!submitting}
                        onChangeText={(cuisine) =>
                          dispatch({ type: "SET_META", patch: { cuisine } })
                        }
                        accessibilityLabel={strings.editor.fields.cuisineLabel}
                        placeholder={strings.editor.fields.cuisinePlaceholder}
                        placeholderTextColor={tokens.textSecondary}
                        style={[
                          styles.input,
                          {
                            backgroundColor: tokens.background,
                            color: tokens.text,
                            borderColor: errors?.cuisine ? tokens.coral : tokens.hairline,
                          },
                        ]}
                      />
                      {errors?.cuisine ? (
                        <AppText variant="caption" tone="coral">
                          {strings.editor.validation[errors.cuisine]}
                        </AppText>
                      ) : null}
                      {cuisines.length > 0 ? (
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={styles.horizontalStrip}
                        >
                          {cuisines.map((c) => (
                            <FilterChip
                              key={c}
                              label={c}
                              selected={state.cuisine.trim().toLowerCase() === c.toLowerCase()}
                              onPress={() => {
                                if (!submitting)
                                  dispatch({ type: "SET_META", patch: { cuisine: c } });
                              }}
                            />
                          ))}
                        </ScrollView>
                      ) : null}
                    </View>
                  </View>
                ) : null}
              </View>

              <View
                onLayout={(e) => recordSectionY("org")(e.nativeEvent.layout.y)}
                style={[styles.card, { borderTopColor: tokens.hairline }]}
              >
                <Pressable
                  accessibilityState={{ expanded: orgOpen }}
                  onPress={() => setOrgOpen((prev) => !prev)}
                  accessibilityRole="button"
                  style={styles.disclosureHeader}
                >
                  <AppText variant="body" style={{ fontWeight: "600", flexShrink: 1 }}>
                    {strings.editor.sections.organization}
                  </AppText>
                  <Icon
                    name={orgOpen ? "chevronUp" : "chevronDown"}
                    size={18}
                    color={tokens.textSecondary}
                  />
                </Pressable>

                {orgOpen ? (
                  <View style={styles.disclosureBody}>
                    {errors?.collectionsLimit ? (
                      <AppText variant="caption" tone="coral">
                        {strings.editor.validation[errors.collectionsLimit]}
                      </AppText>
                    ) : null}
                    {errors?.tagsLimit ? (
                      <AppText variant="caption" tone="coral">
                        {strings.editor.validation[errors.tagsLimit]}
                      </AppText>
                    ) : null}

                    {collections.length > 0 ? (
                      <View style={styles.field}>
                        <AppText variant="caption" tone="secondary" style={styles.bold}>
                          {strings.recipe.collectionsTitle}
                        </AppText>
                        <View style={styles.chipsWrap}>
                          {collections.map((col) => (
                            <FilterChip
                              key={col.id}
                              label={col.name}
                              emoji={col.emoji}
                              selected={selectedCollectionSet.has(col.id)}
                              onPress={() => {
                                if (!submitting) {
                                  dispatch({ type: "TOGGLE_COLLECTION", collectionId: col.id });
                                }
                              }}
                            />
                          ))}
                        </View>
                      </View>
                    ) : null}

                    {seasonTags.length > 0 ? (
                      <View style={styles.field}>
                        <AppText variant="caption" tone="secondary" style={styles.bold}>
                          {strings.library.filterSeason}
                        </AppText>
                        <View style={styles.chipsWrap}>
                          {seasonTags.map((tag) => {
                            const label =
                              tag.name in strings.seasons
                                ? strings.seasons[tag.name as Season]
                                : tag.name;
                            return (
                              <FilterChip
                                key={tag.id}
                                label={label}
                                tone="mint"
                                selected={selectedTagSet.has(tag.id)}
                                onPress={() => {
                                  if (!submitting) dispatch({ type: "TOGGLE_TAG", tagId: tag.id });
                                }}
                              />
                            );
                          })}
                        </View>
                      </View>
                    ) : null}

                    <View style={styles.field}>
                      <AppText variant="caption" tone="secondary" style={styles.bold}>
                        {strings.recipe.tagsTitle}
                      </AppText>
                      {userTags.length > 0 ? (
                        <View style={styles.chipsWrap}>
                          {userTags.map((tag) => (
                            <FilterChip
                              key={tag.id}
                              label={tag.name}
                              selected={selectedTagSet.has(tag.id)}
                              onPress={() => {
                                if (!submitting) dispatch({ type: "TOGGLE_TAG", tagId: tag.id });
                              }}
                            />
                          ))}
                        </View>
                      ) : null}
                      <View style={styles.createTagRow}>
                        <TextInput
                          value={newTagDraft}
                          editable={!submitting && !createTagMutation.isPending}
                          onChangeText={(next) => {
                            setNewTagDraft(next);
                            if (tagError !== null) setTagError(null);
                          }}
                          onSubmitEditing={handleCreateTag}
                          accessibilityLabel={strings.recipe.createTagPlaceholder}
                          placeholder={strings.recipe.createTagPlaceholder}
                          placeholderTextColor={tokens.textSecondary}
                          style={[
                            styles.input,
                            styles.flex1,
                            {
                              backgroundColor: tokens.background,
                              color: tokens.text,
                              borderColor: tagError ? tokens.coral : tokens.hairline,
                            },
                          ]}
                        />
                        <Button
                          label={strings.library.collectionCreate}
                          variant="secondary"
                          disabled={
                            newTagDraft.trim() === "" || createTagMutation.isPending || submitting
                          }
                          onPress={handleCreateTag}
                        />
                      </View>
                      {tagError !== null ? (
                        <AppText variant="caption" tone="coral">
                          {tagError}
                        </AppText>
                      ) : null}
                    </View>
                  </View>
                ) : null}
              </View>

              <View
                onLayout={(e) => recordSectionY("source")(e.nativeEvent.layout.y)}
                style={[styles.card, { borderTopColor: tokens.hairline }]}
              >
                <Pressable
                  accessibilityState={{ expanded: sourceOpen }}
                  onPress={() => setSourceOpen((prev) => !prev)}
                  accessibilityRole="button"
                  style={styles.disclosureHeader}
                >
                  <AppText variant="body" style={{ fontWeight: "600", flexShrink: 1 }}>
                    {strings.editor.sections.source}
                  </AppText>
                  <Icon
                    name={sourceOpen ? "chevronUp" : "chevronDown"}
                    size={18}
                    color={tokens.textSecondary}
                  />
                </Pressable>

                {sourceOpen ? (
                  <View style={styles.disclosureBody}>
                    <View style={styles.field}>
                      <AppText variant="caption" tone="secondary" style={styles.bold}>
                        {strings.editor.fields.sourceKindLabel}
                      </AppText>
                      <View style={styles.chipsWrap}>
                        {SOURCE_KIND_LIST.map((kind) => (
                          <FilterChip
                            key={kind}
                            label={strings.editor.sourceKinds[kind]}
                            selected={state.sourceKind === kind}
                            onPress={() => {
                              if (!submitting) {
                                dispatch({
                                  type: "SET_META",
                                  patch: { sourceKind: state.sourceKind === kind ? null : kind },
                                });
                              }
                            }}
                          />
                        ))}
                      </View>
                    </View>

                    <View style={styles.field}>
                      <AppText variant="caption" tone="secondary" style={styles.bold}>
                        {strings.editor.fields.sourceUrlLabel}
                      </AppText>
                      <TextInput
                        value={state.sourceUrl}
                        editable={!submitting}
                        onChangeText={(sourceUrl) =>
                          dispatch({ type: "SET_META", patch: { sourceUrl } })
                        }
                        accessibilityLabel={strings.editor.fields.sourceUrlLabel}
                        placeholder={strings.editor.fields.sourceUrlPlaceholder}
                        placeholderTextColor={tokens.textSecondary}
                        keyboardType="url"
                        autoCapitalize="none"
                        autoCorrect={false}
                        style={[
                          styles.input,
                          {
                            backgroundColor: tokens.background,
                            color: tokens.text,
                            borderColor: errors?.sourceUrl ? tokens.coral : tokens.hairline,
                          },
                        ]}
                      />
                      {errors?.sourceUrl ? (
                        <AppText variant="caption" tone="coral">
                          {strings.editor.validation[errors.sourceUrl]}
                        </AppText>
                      ) : null}
                    </View>

                    <View style={styles.field}>
                      <AppText variant="caption" tone="secondary" style={styles.bold}>
                        {strings.editor.fields.sourceAuthorLabel}
                      </AppText>
                      <TextInput
                        value={state.sourceAuthor}
                        editable={!submitting}
                        onChangeText={(sourceAuthor) =>
                          dispatch({ type: "SET_META", patch: { sourceAuthor } })
                        }
                        accessibilityLabel={strings.editor.fields.sourceAuthorLabel}
                        placeholder={strings.editor.fields.sourceAuthorPlaceholder}
                        placeholderTextColor={tokens.textSecondary}
                        style={[
                          styles.input,
                          {
                            backgroundColor: tokens.background,
                            color: tokens.text,
                            borderColor: errors?.sourceAuthor ? tokens.coral : tokens.hairline,
                          },
                        ]}
                      />
                      {errors?.sourceAuthor ? (
                        <AppText variant="caption" tone="coral">
                          {strings.editor.validation[errors.sourceAuthor]}
                        </AppText>
                      ) : null}
                    </View>
                  </View>
                ) : null}
              </View>
            </>
          ) : null}
        </ScrollView>

        <View
          style={[
            styles.saveBar,
            {
              backgroundColor: tokens.background,
              borderTopColor: tokens.hairline,
              paddingBottom: 10,
            },
          ]}
        >
          {dismissedNotice !== lastUndo &&
          lastUndo !== undefined &&
          (lastUndo.kind !== "insert" || lastUndo.pasteFallback !== null) &&
          !submitting &&
          !conflictMessage &&
          !errors ? (
            <View style={[styles.noticeStrip, { backgroundColor: tokens.mintTint }]}>
              <AppText variant="caption" tone="mint" style={[styles.flex1, styles.bold]}>
                {lastUndo.kind !== "insert"
                  ? strings.editor.removed[lastUndo.kind]
                  : strings.editor.pasteSheet.insertedSummary(
                      lastUndo.lineIds.length,
                      lastUndo.pasteFallback ?? false,
                    )}
              </AppText>
              <Pressable style={styles.headerAction} onPress={undo} accessibilityRole="button">
                <AppText tone="mint" variant="caption" style={styles.bold}>
                  {undoLabel}
                </AppText>
              </Pressable>
              <Pressable
                onPress={() => setDismissedNotice(lastUndo)}
                accessibilityRole="button"
                accessibilityLabel={strings.capture.actions.close}
                style={styles.dismissNoticeBtn}
              >
                <Icon name="x" size={16} color={tokens.mintText} />
              </Pressable>
            </View>
          ) : null}

          {errors !== null ? (
            <AppText variant="caption" tone="coral" style={styles.saveFeedback}>
              {strings.editor.validation.fixErrors}
            </AppText>
          ) : conflictMessage ? (
            <View style={styles.saveConflictRow}>
              <AppText variant="caption" tone="coral" style={[styles.flex1, styles.bold]}>
                {conflictMessage}
              </AppText>
              {onReloadConflict ? (
                <Pressable
                  onPress={onReloadConflict}
                  accessibilityRole="button"
                  style={styles.headerAction}
                >
                  <AppText variant="caption" tone="olive" style={styles.bold}>
                    {strings.editor.conflictReload}
                  </AppText>
                </Pressable>
              ) : null}
            </View>
          ) : submitError !== null ? (
            <AppText variant="caption" tone="coral" style={styles.saveFeedback}>
              {submitError}
            </AppText>
          ) : null}

          {page === "ingredients" && soleGroup && !editingInGroup ? (
            <QuickAddRow
              groupId={soleGroup.localId}
              draft={soleGroup.quickAdd ?? ""}
              autoFocus={!errors && soleGroup.lines.every(isLineBlank)}
              unitsList={unitsList}
              submitting={submitting}
              onCommit={() => fields.ref.current?.scrollToEnd({ animated: true })}
              dispatch={dispatch}
            />
          ) : null}
          <View style={styles.actions}>
            {typing && Platform.OS === "ios" ? (
              <GlassIconButton
                plain
                icon="chevronDown"
                label={strings.search.hideKeyboard}
                onPress={Keyboard.dismiss}
              />
            ) : null}
            {page === "ingredients" && editingInGroup ? (
              <Button
                variant="tertiary"
                label={strings.editor.actions.doneEditing}
                onPress={() => setEditingLineId(null)}
              />
            ) : nextPage && mode === "create" ? (
              <View style={styles.flex1}>
                <Button
                  label={strings.editor.sections[nextPage]}
                  accessibilityLabel={strings.editor.nextSection(strings.editor.sections[nextPage])}
                  variant="secondary"
                  disabled={submitting}
                  onPress={() => switchPage(nextPage)}
                />
              </View>
            ) : null}
            <View style={styles.flex1}>
              <Button
                icon="check"
                disabled={submitting || uploadingCover || Boolean(conflictMessage)}
                onPress={() => void handleSave()}
                label={submitting ? strings.editor.saving : submitLabel}
              />
            </View>
          </View>
        </View>

        <PasteIngredientsModal
          visible={pasteTargetGroupId !== null}
          language={state.language}
          groups={state.groups.map((g) => ({ localId: g.localId, title: g.title }))}
          initialGroupId={pasteTargetGroupId ?? state.groups[0]?.localId ?? ""}
          units={unitsMap}
          onInsert={handlePasteInsert}
          onClose={() => setPasteTargetGroupId(null)}
        />

        <UnitPickerModal
          visible={unitPickerTarget !== null}
          title={
            unitPickerTarget?.kind === "pack"
              ? strings.editor.unitSheet.packTitle
              : strings.editor.unitSheet.title
          }
          language={state.language}
          units={unitsList}
          selectedUnitId={
            unitPickerTarget?.kind === "pack"
              ? (activeUnitLine?.packUnitId ?? null)
              : (activeUnitLine?.unitId ?? null)
          }
          selectedUnitRaw={
            unitPickerTarget?.kind === "pack" ? null : (activeUnitLine?.unitRaw ?? null)
          }
          allowCustom={unitPickerTarget?.kind === "unit"}
          packOnly={unitPickerTarget?.kind === "pack"}
          onSelect={(unitId, unitRaw) => {
            if (unitPickerTarget === null) return;
            dispatch({
              type: "UPDATE_LINE",
              groupId: unitPickerTarget.groupId,
              lineId: unitPickerTarget.lineId,
              patch:
                unitPickerTarget.kind === "pack" ? { packUnitId: unitId } : { unitId, unitRaw },
            });
          }}
          onClose={() => setUnitPickerTarget(null)}
        />

        <CatalogMatchModal
          visible={catalogTarget !== null}
          language={state.language}
          initialQuery={activeCatalogLine?.nameText ?? ""}
          currentIngredientId={activeCatalogLine?.ingredientId ?? null}
          initialCandidates={activeCatalogLine?.candidates ?? []}
          onSelect={(candidate) => {
            if (catalogTarget === null) return;
            dispatch({
              type: "UPDATE_LINE",
              groupId: catalogTarget.groupId,
              lineId: catalogTarget.lineId,
              patch:
                candidate === null
                  ? {
                      ingredientId: null,
                      matchStatus: "manual",
                      matchConfidence: null,
                      matchedLabel: null,
                    }
                  : {
                      ingredientId: candidate.id,
                      matchStatus: "manual",
                      matchConfidence: candidate.score,
                      matchedLabel: candidate.label,
                    },
            });
          }}
          onClose={() => setCatalogTarget(null)}
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex1: { flex: 1 },
  pages: {
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
    paddingHorizontal: 16,
    paddingTop: 2,
    paddingBottom: 8,
  },
  actions: { flexDirection: "row", alignItems: "center", gap: 6 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 4,
    gap: 8,
  },
  headerAction: {
    minWidth: 68,
    minHeight: 44,
    justifyContent: "center",
  },
  headerTitle: { textAlign: "center" },
  headerRight: { minWidth: 44, alignItems: "flex-end" },
  headerRightSpacer: { width: 44, height: 44 },
  undoBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  scrollContent: {
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
    paddingHorizontal: 18,
    paddingTop: 6,
    gap: 12,
    paddingBottom: 24,
  },
  bannerCard: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, gap: 6 },
  bannerTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flexWrap: "wrap",
  },

  confirmAllPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    minHeight: 44,
    borderRadius: radii.capsule,
  },
  estimateAction: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44 },
  confirmAllText: { fontSize: 15, fontWeight: "600" },
  noticeStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 16,
    paddingLeft: 14,
    paddingRight: 6,
    minHeight: 44,
  },
  dismissNoticeBtn: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  card: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 4, gap: 8 },
  field: { gap: 6 },
  document: { gap: 6 },
  titleInput: { padding: 0, minHeight: 46 },
  description: { padding: 0, minHeight: 42, fontSize: 17, lineHeight: 24 },
  coverRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  coverPicker: { flexDirection: "row", flex: 1, alignItems: "center", gap: 12 },
  coverThumb: {
    width: 54,
    height: 54,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    overflow: "hidden",
  },
  disclosureHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 44,
  },
  disclosureBody: { gap: 12 },
  input: {
    minHeight: 44,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
    fontSize: 15,
  },
  chipsWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  horizontalStrip: { gap: 8, paddingTop: 4 },
  createTagRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  saveBar: {
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
    paddingHorizontal: 16,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  saveFeedback: { textAlign: "center", fontWeight: "600" },
  saveConflictRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  bold: { fontWeight: "600" },
});
