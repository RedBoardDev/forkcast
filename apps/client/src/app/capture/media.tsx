import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import {
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { CaptureFrame } from "../../features/capture/frame";
import {
  appendMediaPages,
  buildImageCapturePayload,
  buildVideoCapturePayload,
  formatMediaDuration,
  formatMegabytes,
  isVideoDurationExceeded,
  MAX_CAPTURE_PAGES,
  MAX_VIDEO_DURATION_MS,
  moveMediaPage,
  normalizePickedImage,
  normalizePickedVideo,
  type PickedMediaPage,
  type PickedVideoMedia,
  parseMediaCaptureKind,
  removeMediaPage,
} from "../../features/capture/media-capture";
import { enqueueCapture } from "../../features/capture/outbox";
import { captureAddress } from "../../features/capture/share-parser";
import { useCaptureSubmission } from "../../features/capture/submission";
import { VideoPreview } from "../../features/capture/video-preview";
import { useServerInfo } from "../../lib/api/server-info";
import { useSession } from "../../lib/api/session";
import { strings } from "../../lib/strings";
import { AppText, Button, Icon, radii, useTokens } from "../../ui";
import { feedback } from "../../ui/feedback";
import { ImageViewer } from "../../ui/image-viewer";

export default function MediaCaptureScreen() {
  const { state: sessionState } = useSession();
  const caps = useServerInfo().data?.capabilities;
  const pageLimit = Math.min(MAX_CAPTURE_PAGES, caps?.maxImages ?? MAX_CAPTURE_PAGES);

  const tokens = useTokens();

  const params = useLocalSearchParams<{
    kind?: string;
    supersedesId?: string;
    initialUrl?: string;
  }>();

  const kind = parseMediaCaptureKind(params.kind);
  const supersedesId =
    typeof params.supersedesId === "string" && params.supersedesId.trim() !== ""
      ? params.supersedesId.trim()
      : undefined;
  const preservedInitialUrl =
    typeof params.initialUrl === "string" && params.initialUrl.trim() !== ""
      ? params.initialUrl.trim()
      : "";

  const nextSeqRef = useRef(1);
  const submittingRef = useRef(false);
  const [stagingPage, setStagingPage] = useState<number | null>(null);
  const [pages, setPages] = useState<readonly PickedMediaPage[]>([]);
  const [video, setVideo] = useState<PickedVideoMedia | null>(null);
  const [noteValue, setNoteValue] = useState("");
  const [urlValue, setUrlValue] = useState(preservedInitialUrl);
  const [limitNotice, setLimitNotice] = useState<string | null>(null);
  const [cameraDenied, setCameraDenied] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sourcePreview, setSourcePreview] = useState<string | null>(null);

  const { progress, publish } = useCaptureSubmission(
    Boolean(pages.length || video || noteValue.trim() || urlValue !== preservedInitialUrl),
    submitting,
    sourcePreview,
  );

  const allocLocalId = (): string => {
    const id = `media-page-${nextSeqRef.current}`;
    nextSeqRef.current += 1;
    return id;
  };

  const handleTakePhoto = async () => {
    if (submitting || pages.length >= pageLimit) return;
    setErrorText(null);
    setCameraDenied(false);
    setLimitNotice(null);

    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setCameraDenied(true);
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        quality: 0.9,
      });
      if (result.canceled || result.assets.length === 0) return;

      const incoming = result.assets.map((asset, idx) =>
        normalizePickedImage(asset, pages.length + idx, allocLocalId()),
      );
      const merged = appendMediaPages(pages, incoming, pageLimit);
      setPages(merged.pages);
      if (merged.truncatedCount > 0) {
        setLimitNotice(strings.capture.media.pagesLimitNotice(merged.truncatedCount, pageLimit));
      }
      feedback("selection");
    } catch {
      setErrorText(strings.capture.media.pickerError);
    }
  };

  const handlePickPhotos = async () => {
    if (submitting || pages.length >= pageLimit) return;
    setErrorText(null);
    setCameraDenied(false);
    setLimitNotice(null);

    const remaining = pageLimit - pages.length;
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsMultipleSelection: true,
        selectionLimit: remaining,
        orderedSelection: true,
        quality: 0.9,
      });
      if (result.canceled || result.assets.length === 0) return;

      const incoming = result.assets.map((asset, idx) =>
        normalizePickedImage(asset, pages.length + idx, allocLocalId()),
      );
      const merged = appendMediaPages(pages, incoming, pageLimit);
      setPages(merged.pages);
      if (merged.truncatedCount > 0) {
        setLimitNotice(strings.capture.media.pagesLimitNotice(merged.truncatedCount, pageLimit));
      }
      feedback("selection");
    } catch {
      setErrorText(strings.capture.media.pickerError);
    }
  };

  const handlePickVideo = async () => {
    if (submitting) return;
    setErrorText(null);

    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["videos"],
        allowsEditing: Platform.OS === "ios",
        videoMaxDuration: MAX_VIDEO_DURATION_MS / 1000,
        allowsMultipleSelection: false,
      });
      if (result.canceled || result.assets.length === 0) return;
      const first = result.assets[0];
      if (first === undefined) return;
      const picked = normalizePickedVideo(first, {
        durationInSeconds: Platform.OS === "web",
      });
      setVideo(picked);
      feedback("selection");
    } catch {
      setErrorText(strings.capture.media.pickerError);
    }
  };

  const invalidUrl =
    kind === "video" && urlValue.trim() !== "" && captureAddress(urlValue) === null;
  const videoExceeded = video !== null && isVideoDurationExceeded(video.durationMs);

  const handleSubmit = async () => {
    if (submittingRef.current) return;
    setErrorText(null);

    const instanceId = sessionState.status === "paired" ? sessionState.session.instanceId : null;

    if (caps?.recipeAi === false || (kind === "video" && caps?.video === false)) {
      setErrorText("Ce type d’import est désactivé sur le serveur.");
      return;
    }
    if (kind === "image") {
      if (pages.length > pageLimit) {
        setErrorText(`Le serveur accepte jusqu’à ${pageLimit} photos par import.`);
        return;
      }
      if (pages.length === 0) {
        setErrorText(strings.capture.media.photosEmptyHint);
        return;
      }

      const payload = buildImageCapturePayload({
        pages,
        note: noteValue,
        url: urlValue,
        supersedesId,
      });

      submittingRef.current = true;
      setSubmitting(true);
      setSourcePreview(
        noteValue.trim() ||
          preservedInitialUrl ||
          strings.capture.media.pagesCount(pages.length, pageLimit),
      );

      let preparing: number | null = null;
      try {
        const entry = await enqueueCapture({
          onStageFile: (ordinal) => {
            preparing = ordinal + 1;
            setStagingPage(preparing);
          },
          instanceId,
          meta: payload.meta,
          files: payload.files,
        });

        preparing = null;
        setStagingPage(null);
        const failure = await publish(entry);
        if (failure === null) return;
        setErrorText(failure);
      } catch {
        setErrorText(
          preparing === null ? strings.errors.generic : strings.capture.media.pageError(preparing),
        );
      } finally {
        setStagingPage(null);
        submittingRef.current = false;
        setSubmitting(false);
      }
      return;
    }

    if (invalidUrl) {
      setErrorText(strings.capture.forms.urlInvalid);
      return;
    }
    if (video === null) {
      setErrorText(strings.capture.media.videoRequired);
      return;
    }
    if (videoExceeded) {
      setErrorText(strings.capture.media.videoTooLong);
      return;
    }

    const payload = buildVideoCapturePayload({
      video,
      note: noteValue,
      url: urlValue,
      supersedesId,
    });

    submittingRef.current = true;
    setSubmitting(true);
    setSourcePreview(video.filename);

    try {
      const entry = await enqueueCapture({
        instanceId,
        meta: payload.meta,
        files: payload.files,
      });

      const failure = await publish(entry);
      if (failure === null) return;
      setErrorText(failure);
    } catch {
      setErrorText(strings.errors.generic);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const title =
    kind === "image"
      ? supersedesId !== undefined
        ? strings.capture.media.photosSupersedeTitle
        : strings.capture.media.photosTitle
      : supersedesId !== undefined
        ? strings.capture.media.videoSupersedeTitle
        : strings.capture.media.videoTitle;

  const subtitle =
    kind === "image"
      ? supersedesId !== undefined
        ? strings.capture.media.photosSupersedeSubtitle
        : strings.capture.media.photosSubtitle
      : supersedesId !== undefined
        ? strings.capture.media.videoSupersedeSubtitle
        : strings.capture.media.videoSubtitle;

  const formattedVideoDuration = video !== null ? formatMediaDuration(video.durationMs) : null;
  const formattedVideoSize = video !== null ? formatMegabytes(video.fileSizeBytes) : null;

  const [pagePreview, setPagePreview] = useState<PickedMediaPage | null>(null);
  const carousel = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const move = (page: PickedMediaPage, index: number, direction: "left" | "right") => {
    feedback("selection");
    setPages((prev) => moveMediaPage(prev, page.localId, direction));
    carousel.current?.scrollTo({
      x: (index + (direction === "left" ? -1 : 1)) * (PAGE_WIDTH + 12),
      animated: true,
    });
  };
  return (
    <CaptureFrame
      title={title}
      subtitle={subtitle}
      progress={progress}
      footer={
        <>
          {errorText ? (
            <AppText tone="coral" variant="secondary">
              {errorText}
            </AppText>
          ) : null}
          {stagingPage !== null ? (
            <View style={{ height: 4, backgroundColor: tokens.hairline }}>
              <View
                style={{
                  height: 4,
                  backgroundColor: tokens.olive,
                  width: `${(stagingPage / pages.length) * 100}%`,
                }}
              />
            </View>
          ) : null}
          {kind === "image" ? (
            <Button
              label={
                stagingPage !== null
                  ? strings.capture.media.preparingPage(stagingPage, pages.length)
                  : submitting
                    ? strings.capture.forms.sending
                    : strings.capture.media.submitPhotos
              }
              disabled={submitting || pages.length === 0}
              onPress={() => void handleSubmit()}
            />
          ) : (
            <Button
              label={submitting ? strings.capture.forms.sending : strings.capture.media.submitVideo}
              disabled={submitting || invalidUrl || video === null || videoExceeded}
              onPress={() => void handleSubmit()}
            />
          )}
        </>
      }
    >
      {supersedesId !== undefined && preservedInitialUrl !== "" ? (
        <View style={[styles.preservedUrlBox, { backgroundColor: tokens.card }]}>
          <AppText variant="caption" tone="secondary" style={styles.bold}>
            {strings.capture.review.sourceUrlLabel}
          </AppText>
          <AppText variant="caption" tone="olive" numberOfLines={2}>
            {preservedInitialUrl}
          </AppText>
        </View>
      ) : null}

      {kind === "image" ? (
        <>
          {cameraDenied ? (
            <View
              style={[
                styles.alertBox,
                { backgroundColor: tokens.coralTint, borderColor: tokens.coral },
              ]}
            >
              <AppText variant="secondary" tone="coral" style={styles.bold}>
                {strings.capture.media.cameraPermissionDeniedTitle}
              </AppText>
              <AppText variant="caption" tone="coral">
                {strings.capture.media.cameraPermissionDeniedBody}
              </AppText>
              {Platform.OS !== "web" ? (
                <Button
                  variant="secondary"
                  label={strings.capture.voice.openSettings}
                  onPress={() =>
                    void Linking.openSettings().catch(() =>
                      setErrorText(strings.capture.voice.settingsError),
                    )
                  }
                />
              ) : null}
            </View>
          ) : null}

          <View style={styles.pickerButtonsRow}>
            <Pressable
              disabled={submitting || pages.length >= pageLimit}
              onPress={() => void handleTakePhoto()}
              accessibilityRole="button"
              accessibilityLabel={strings.capture.media.takePhoto}
              style={({ pressed }) => [
                styles.pickerBtn,
                {
                  backgroundColor: tokens.oliveTint,
                  opacity: submitting || pages.length >= pageLimit ? 0.45 : pressed ? 0.8 : 1,
                },
              ]}
            >
              <Icon name="camera" size={20} color={tokens.oliveText} />
              <AppText variant="secondary" tone="olive" style={styles.bold}>
                {strings.capture.media.takePhoto}
              </AppText>
            </Pressable>

            <Pressable
              disabled={submitting || pages.length >= pageLimit}
              onPress={() => void handlePickPhotos()}
              accessibilityRole="button"
              accessibilityLabel={strings.capture.media.pickPhotos}
              style={({ pressed }) => [
                styles.pickerBtn,
                {
                  backgroundColor: tokens.card,
                  borderColor: tokens.hairline,
                  borderWidth: StyleSheet.hairlineWidth,
                  opacity: submitting || pages.length >= pageLimit ? 0.45 : pressed ? 0.8 : 1,
                },
              ]}
            >
              <Icon name="image" size={20} color={tokens.text} />
              <AppText variant="secondary" style={styles.bold}>
                {strings.capture.media.pickPhotos}
              </AppText>
            </Pressable>
          </View>

          <View style={styles.countRow}>
            <View style={[styles.countPill, { backgroundColor: tokens.card }]}>
              <AppText variant="caption" tone="olive" style={styles.bold}>
                {strings.capture.media.pagesCount(pages.length, pageLimit)}
              </AppText>
            </View>
          </View>

          {limitNotice ? (
            <AppText variant="caption" tone="secondary">
              {limitNotice}
            </AppText>
          ) : null}

          {pages.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              ref={carousel}
              snapToInterval={PAGE_WIDTH + 12}
              decelerationRate="fast"
              contentContainerStyle={styles.pagesStrip}
            >
              {pages.map((page, index) => (
                <View
                  key={page.localId}
                  style={[
                    styles.pageCard,
                    {
                      backgroundColor: tokens.card,
                      borderColor: tokens.hairline,
                    },
                  ]}
                >
                  <Pressable
                    onPress={() => setPagePreview(page)}
                    accessibilityRole="button"
                    accessibilityLabel={strings.capture.actions.viewFullscreen}
                  >
                    <Image
                      source={{ uri: page.uri }}
                      style={styles.pageThumb}
                      contentFit="contain"
                    />
                  </Pressable>
                  <View
                    pointerEvents="none"
                    style={[styles.pageBadge, { backgroundColor: tokens.glassBg }]}
                  >
                    <AppText variant="caption" style={styles.bold}>
                      {strings.capture.media.pageLabel(index + 1)}
                    </AppText>
                  </View>

                  <View style={styles.pageControls}>
                    <Pressable
                      disabled={index === 0 || submitting}
                      onPress={() => {
                        move(page, index, "left");
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={strings.capture.media.moveLeft}
                      style={[
                        styles.pageIconBtn,
                        { backgroundColor: tokens.card, opacity: index === 0 ? 0.35 : 1 },
                      ]}
                    >
                      <Icon name="chevronLeft" size={16} color={tokens.text} />
                    </Pressable>

                    <Pressable
                      disabled={index === pages.length - 1 || submitting}
                      onPress={() => {
                        move(page, index, "right");
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={strings.capture.media.moveRight}
                      style={[
                        styles.pageIconBtn,
                        {
                          backgroundColor: tokens.card,
                          opacity: index === pages.length - 1 ? 0.35 : 1,
                        },
                      ]}
                    >
                      <Icon name="chevronRight" size={16} color={tokens.text} />
                    </Pressable>

                    <Pressable
                      disabled={submitting}
                      onPress={() => {
                        feedback("selection");
                        setPages((prev) => removeMediaPage(prev, page.localId));
                        setLimitNotice(null);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={strings.capture.media.removePage}
                      style={[styles.pageIconBtn, { backgroundColor: tokens.coralTint }]}
                    >
                      <Icon name="trash" size={15} color={tokens.coralText} />
                    </Pressable>
                  </View>
                </View>
              ))}
            </ScrollView>
          ) : null}

          <View style={styles.field}>
            <AppText variant="caption" tone="secondary" style={styles.bold}>
              {strings.capture.media.photosNoteLabel}
            </AppText>
            <TextInput
              value={noteValue}
              editable={!submitting}
              maxLength={10000}
              onChangeText={setNoteValue}
              placeholder={strings.capture.media.photosNotePlaceholder}
              placeholderTextColor={tokens.textSecondary}
              multiline
              numberOfLines={3}
              textAlignVertical="top"
              style={[
                styles.multilineInput,
                {
                  backgroundColor: tokens.card,
                  color: tokens.text,
                  borderColor: tokens.hairline,
                },
              ]}
            />
          </View>
        </>
      ) : (
        <>
          {video === null ? (
            <Pressable
              disabled={submitting}
              onPress={() => void handlePickVideo()}
              accessibilityRole="button"
              accessibilityLabel={strings.capture.media.pickVideo}
              style={({ pressed }) => [
                styles.videoPickerCard,
                {
                  backgroundColor: tokens.card,
                  borderColor: tokens.hairline,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <View style={[styles.videoBadge, { backgroundColor: tokens.oliveTint }]}>
                <Icon name="video" size={28} color={tokens.oliveText} />
              </View>
              <AppText variant="secondary" tone="olive" style={styles.bold}>
                {strings.capture.media.pickVideo}
              </AppText>
            </Pressable>
          ) : (
            <View
              style={[
                styles.videoPreviewCard,
                {
                  backgroundColor: tokens.card,
                  borderColor: videoExceeded ? tokens.coral : tokens.hairline,
                },
              ]}
            >
              <VideoPreview uri={video.uri} />
              <View style={styles.videoPreviewRow}>
                <View
                  style={[
                    styles.videoIconBox,
                    {
                      backgroundColor: videoExceeded ? tokens.coralTint : tokens.oliveTint,
                    },
                  ]}
                >
                  <Icon
                    name="video"
                    size={22}
                    color={videoExceeded ? tokens.coralText : tokens.oliveText}
                  />
                </View>
                <View style={styles.videoMeta}>
                  <AppText variant="secondary" style={styles.bold} numberOfLines={1}>
                    {video.filename}
                  </AppText>
                  <View style={styles.videoStatsRow}>
                    {formattedVideoDuration !== null ? (
                      <AppText variant="caption" tone={videoExceeded ? "coral" : "secondary"}>
                        {strings.capture.media.videoDuration(formattedVideoDuration)}
                      </AppText>
                    ) : null}
                    {formattedVideoSize !== null ? (
                      <AppText variant="caption" tone="secondary">
                        {strings.capture.media.videoSizeMb(formattedVideoSize)}
                      </AppText>
                    ) : null}
                  </View>
                </View>
              </View>

              <View style={styles.videoActionsRow}>
                <Pressable
                  disabled={submitting}
                  onPress={() => void handlePickVideo()}
                  accessibilityRole="button"
                  style={[styles.smallPill, { backgroundColor: tokens.oliveTint }]}
                >
                  <AppText variant="caption" tone="olive" style={styles.bold}>
                    {strings.capture.media.changeVideo}
                  </AppText>
                </Pressable>
                <Pressable
                  disabled={submitting}
                  onPress={() => {
                    setVideo(null);
                    setErrorText(null);
                  }}
                  accessibilityRole="button"
                  style={[styles.smallPill, { backgroundColor: tokens.coralTint }]}
                >
                  <AppText variant="caption" tone="coral" style={styles.bold}>
                    {strings.capture.media.removeVideo}
                  </AppText>
                </Pressable>
              </View>
            </View>
          )}

          <View
            style={[
              styles.noticeBox,
              {
                backgroundColor: tokens.oliveTint,
                borderColor: tokens.oliveText,
              },
            ]}
          >
            <AppText variant="caption" tone="olive" style={styles.bold}>
              {strings.capture.media.videoNoticeTitle}
            </AppText>
            <AppText variant="caption" tone="olive">
              {strings.capture.media.videoNoticeBody}
            </AppText>
          </View>

          {invalidUrl ? (
            <AppText variant="caption" tone="coral">
              {strings.capture.forms.urlInvalid}
            </AppText>
          ) : null}
          {videoExceeded ? (
            <AppText variant="caption" tone="coral">
              {strings.capture.media.videoTooLong}
            </AppText>
          ) : null}

          {supersedesId === undefined || preservedInitialUrl === "" ? (
            <View style={styles.field}>
              <AppText variant="caption" tone="secondary" style={styles.bold}>
                {strings.capture.media.videoUrlLabel}
              </AppText>
              <TextInput
                value={urlValue}
                editable={!submitting}
                onChangeText={setUrlValue}
                placeholder={strings.capture.media.videoUrlPlaceholder}
                placeholderTextColor={tokens.textSecondary}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                inputMode="url"
                style={[
                  styles.singleInput,
                  {
                    backgroundColor: tokens.card,
                    color: tokens.text,
                    borderColor: tokens.hairline,
                  },
                ]}
              />
            </View>
          ) : null}

          <View style={styles.field}>
            <AppText variant="caption" tone="secondary" style={styles.bold}>
              {strings.capture.media.videoNoteLabel}
            </AppText>
            <TextInput
              value={noteValue}
              editable={!submitting}
              maxLength={10000}
              onChangeText={setNoteValue}
              placeholder={strings.capture.media.videoNotePlaceholder}
              placeholderTextColor={tokens.textSecondary}
              multiline
              numberOfLines={3}
              textAlignVertical="top"
              style={[
                styles.multilineInput,
                {
                  backgroundColor: tokens.card,
                  color: tokens.text,
                  borderColor: tokens.hairline,
                },
              ]}
            />
          </View>
        </>
      )}
      {pagePreview ? (
        <ImageViewer
          label={strings.capture.media.pageLabel(pages.indexOf(pagePreview) + 1)}
          source={{ uri: pagePreview.uri }}
          onClose={() => setPagePreview(null)}
        />
      ) : null}
    </CaptureFrame>
  );
}
const PAGE_WIDTH = 218;
const styles = StyleSheet.create({
  bold: { fontWeight: "600" },
  preservedUrlBox: {
    borderRadius: 14,
    padding: 12,
    gap: 4,
  },
  alertBox: {
    borderRadius: 16,
    padding: 12,
    gap: 4,
    borderWidth: 1,
  },
  pickerButtonsRow: {
    flexDirection: "row",
    gap: 10,
  },
  pickerBtn: {
    flex: 1,
    flexDirection: "column",
    minHeight: 98,
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  countRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  countPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radii.capsule,
  },
  pagesStrip: {
    gap: 12,
    paddingVertical: 4,
  },
  pageCard: {
    width: PAGE_WIDTH,
    borderRadius: 18,
    padding: 8,
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pageThumb: {
    width: "100%",
    height: 226,
    borderRadius: 12,
  },
  pageBadge: {
    position: "absolute",
    top: 14,
    left: 14,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radii.capsule,
  },
  pageControls: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 4,
  },
  pageIconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  noticeBox: {
    borderRadius: 16,
    padding: 12,
    gap: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  videoPickerCard: {
    borderRadius: 20,
    padding: 24,
    gap: 12,
    alignItems: "center",
    borderWidth: 1,
    borderStyle: "dashed",
  },
  videoBadge: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: "center",
    justifyContent: "center",
  },
  videoPreviewCard: {
    borderRadius: 18,
    padding: 14,
    gap: 12,
    borderWidth: 1,
  },
  videoPreviewRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  videoIconBox: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
  },
  videoMeta: {
    flex: 1,
    gap: 4,
  },
  videoStatsRow: {
    flexDirection: "row",
    gap: 12,
    flexWrap: "wrap",
  },
  videoActionsRow: { flexWrap: "wrap", flexDirection: "row", gap: 8 },
  smallPill: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radii.capsule,
  },
  field: { gap: 6 },
  singleInput: {
    height: 48,
    borderRadius: 16,
    paddingHorizontal: 14,
    borderWidth: StyleSheet.hairlineWidth,
    fontSize: 17,
  },
  multilineInput: {
    minHeight: 92,
    borderRadius: 16,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    fontSize: 17,
  },
});
