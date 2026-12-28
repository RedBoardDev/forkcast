import { useQueryClient } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { usePathname, useRouter } from "expo-router";
import { type ShareIntent, ShareIntentProvider, useShareIntentContext } from "expo-share-intent";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSession } from "../../lib/api/session";
import { strings } from "../../lib/strings";
import { AppText, Icon, radii, useTokens } from "../../ui";
import { drainOutbox, enqueueCapture } from "./outbox";
import { budgetCaptureMeta, distillUrlOnDevice, shouldDistillPageMeta } from "./page-distill";
import {
  nativeShareNonce,
  type ParsedInlineShareUrl,
  parseInlineShareUrl,
  parseSharePayload,
} from "./share-parser";
import { useOutboxDrain } from "./use-outbox-drain";

interface ToastMessage {
  readonly id: number;
  readonly text: string;
  readonly isError: boolean;
  readonly captureId: string | null;
}

const isInteractiveSessionRoute = (pathname: string): boolean =>
  pathname.startsWith("/cook/") ||
  pathname.startsWith("/capture/") ||
  pathname === "/recipe/new" ||
  pathname.endsWith("/edit");

const ShareIntentBridge = () => {
  const { state } = useSession();
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const tokens = useTokens();
  const insets = useSafeAreaInsets();
  const {
    hasShareIntent,
    shareIntent,
    resetShareIntent,
    error: shareIntentError,
  } = useShareIntentContext();

  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [pendingInlineShares, setPendingInlineShares] = useState<readonly ParsedInlineShareUrl[]>(
    [],
  );
  const latestSession = useRef(state);
  latestSession.current = state;
  const latestNativeId = useRef<string | null>(null);
  const processing = useRef(new Set<string>());
  const handled = useRef(new Set<string>());
  const handledInlineNoncesRef = useRef<Set<string>>(new Set());
  const deliveryNonceMapRef = useRef(new WeakMap<ShareIntent, string>());

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  const showToast = useCallback(
    (text: string, isError = false, captureId: string | null = null) => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      setToast({ id: Date.now(), text, isError, captureId });
      timerRef.current = setTimeout(() => {
        setToast(null);
        timerRef.current = null;
      }, 5000);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    };
  }, []);

  // Surface native share-intent errors instead of silently ignoring them.
  useEffect(() => {
    if (!shareIntentError || shareIntentError.trim() === "") return;
    showToast(strings.capture.toast.shareError, true);
    resetShareIntent(true);
  }, [shareIntentError, showToast, resetShareIntent]);

  useOutboxDrain();

  // Listen for inline share deep links (`forkcast://inline-share?...`) used when the iOS Share
  // Extension has no entitled App Group container (e.g. free Personal Team Xcode installs).
  useEffect(() => {
    const acceptUrl = (rawUrl: string | null) => {
      const parsed = parseInlineShareUrl(rawUrl);
      if (parsed === null) return;
      if (handledInlineNoncesRef.current.has(parsed.nonce)) return;
      handledInlineNoncesRef.current.add(parsed.nonce);
      setPendingInlineShares((queue) => [...queue, parsed]);
    };

    acceptUrl(Linking.getLinkingURL());
    void Linking.getInitialURL()
      .then(acceptUrl)
      .catch(() => undefined);
    const sub = Linking.addEventListener("url", (event) => acceptUrl(event.url));
    return () => {
      sub.remove();
    };
  }, []);

  const ingestIncomingShare = useCallback(
    (incomingIntent: ShareIntent, deliveryNonce: string, onHandled?: () => void) => {
      const parsed = parseSharePayload(incomingIntent, { deliveryNonce });
      if (parsed === null) {
        onHandled?.();
        showToast(strings.capture.toast.shareError, true);
        return;
      }

      if (onHandled) latestNativeId.current = parsed.handoffId;
      if (handled.current.has(parsed.handoffId)) {
        if (!processing.current.has(parsed.handoffId)) onHandled?.();
        return;
      }
      processing.current.add(parsed.handoffId);
      handled.current.add(parsed.handoffId);
      const initialPath = pathnameRef.current;

      const instanceId = state.status === "paired" ? state.session.instanceId : null;

      const enrichAndEnqueue = async () => {
        let meta = parsed.meta;
        if (meta.url !== undefined && shouldDistillPageMeta(meta.page)) {
          const distilled = await distillUrlOnDevice(meta.url);
          if (distilled !== null) {
            meta = {
              ...meta,
              page: {
                ...distilled,
                ...meta.page,
                ...(distilled.description !== undefined &&
                (meta.page?.description === undefined ||
                  distilled.description.length > meta.page.description.length)
                  ? { description: distilled.description }
                  : {}),
                ...(distilled.jsonLd !== undefined &&
                distilled.jsonLd.length > 0 &&
                (meta.page?.jsonLd === undefined || meta.page.jsonLd.length === 0)
                  ? { jsonLd: distilled.jsonLd }
                  : {}),
              },
            };
          }
        }

        const budgetedMeta = budgetCaptureMeta(meta);
        return enqueueCapture({
          handoffId: parsed.handoffId,
          instanceId,
          meta: budgetedMeta,
          files: parsed.files,
        });
      };

      void enrichAndEnqueue()
        .then(async (entry) => {
          processing.current.delete(parsed.handoffId);
          if (latestNativeId.current === parsed.handoffId) onHandled?.();
          const session = latestSession.current;
          if (
            session.status !== "paired" ||
            (instanceId !== null && session.session.instanceId !== instanceId)
          ) {
            showToast(strings.capture.toast.savedInDrafts);
            return;
          }
          showToast(strings.capture.toast.savedInDrafts);
          const result = await drainOutbox(session.api, session.session.instanceId).catch(
            () => null,
          );
          if (latestSession.current !== session) return;
          if (result?.sentIds.length)
            void queryClient.invalidateQueries({ queryKey: ["captures"] });
          const sent = result?.sentIds.includes(entry.id) ?? false;
          if (
            pathnameRef.current === initialPath &&
            !isInteractiveSessionRoute(initialPath) &&
            initialPath !== "/pair"
          ) {
            setToast(null);
            if (sent) router.push({ pathname: "/capture/[id]", params: { id: entry.id } });
            else if (initialPath !== "/captures") router.navigate("/captures");
          } else if (sent) showToast(strings.capture.toast.savedInDrafts, false, entry.id);
        })
        .catch(() => {
          processing.current.delete(parsed.handoffId);
          handled.current.delete(parsed.handoffId);
          showToast(strings.capture.toast.shareError, true);
        });
    },
    [state, queryClient, showToast, router],
  );

  // Capture incoming inline share deep links once session hydration has settled.
  useEffect(() => {
    if (!pendingInlineShares.length || state.status === "loading") return;
    setPendingInlineShares([]);
    for (const current of pendingInlineShares)
      ingestIncomingShare(current.intent, `inline-${current.nonce}`);
  }, [pendingInlineShares, state.status, ingestIncomingShare]);

  useEffect(() => {
    if (!hasShareIntent) return;
    // Wait for session hydration before binding a share to an instance destination.
    if (state.status === "loading") return;

    let deliveryNonce = deliveryNonceMapRef.current.get(shareIntent);
    if (deliveryNonce === undefined) {
      deliveryNonce = nativeShareNonce(Linking.getLinkingURL(), Date.now());
      deliveryNonceMapRef.current.set(shareIntent, deliveryNonce);
    }

    ingestIncomingShare(shareIntent, deliveryNonce, () => {
      resetShareIntent(true);
    });
  }, [hasShareIntent, shareIntent, resetShareIntent, state.status, ingestIncomingShare]);

  if (toast === null) return null;

  const canNavigate = state.status === "paired" && !toast.isError;

  return (
    <View
      pointerEvents="box-none"
      style={[styles.toastHost, { top: Math.max(insets.top, 12) + 8 }]}
    >
      <Pressable
        onPress={() => {
          const targetId = toast.captureId;
          setToast(null);
          if (!canNavigate) return;
          if (targetId !== null) {
            router.push({ pathname: "/capture/[id]", params: { id: targetId } });
          } else {
            router.navigate("/captures");
          }
        }}
        accessibilityRole="button"
        style={[
          styles.toastCard,
          {
            backgroundColor: toast.isError ? tokens.coralTint : tokens.raisedCard,
            borderColor: toast.isError ? tokens.coral : tokens.oliveText,
          },
        ]}
      >
        <View
          style={[
            styles.toastIcon,
            { backgroundColor: toast.isError ? tokens.coral : tokens.oliveTint },
          ]}
        >
          <Icon
            name={toast.isError ? "alertCircle" : "check"}
            size={16}
            color={toast.isError ? tokens.onCoral : tokens.oliveText}
          />
        </View>
        <AppText
          variant="secondary"
          tone={toast.isError ? "coral" : "primary"}
          style={styles.toastText}
        >
          {toast.text}
        </AppText>
        {canNavigate ? (
          <View style={[styles.toastAction, { backgroundColor: tokens.olive }]}>
            <AppText variant="caption" style={[styles.toastActionText, { color: tokens.onOlive }]}>
              {strings.capture.toast.openDrafts}
            </AppText>
          </View>
        ) : null}
      </Pressable>
    </View>
  );
};

export const CaptureShareHost = ({ children }: { readonly children: ReactNode }) => (
  <ShareIntentProvider options={{ resetOnBackground: false }}>
    {children}
    <ShareIntentBridge />
  </ShareIntentProvider>
);

const styles = StyleSheet.create({
  toastHost: {
    position: "absolute",
    left: 16,
    right: 16,
    zIndex: 1000,
    alignItems: "center",
  },
  toastCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radii.capsule,
    borderWidth: 1,
    maxWidth: 420,
    width: "100%",
    shadowColor: "#1D1F14",
    shadowOpacity: 0.14,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  toastIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  toastText: {
    flex: 1,
    fontWeight: "600",
  },
  toastAction: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radii.capsule,
  },
  toastActionText: {
    fontWeight: "700",
  },
});
