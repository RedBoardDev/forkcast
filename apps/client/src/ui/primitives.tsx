import { Image } from "expo-image";
import { type ReactElement, type ReactNode, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  type StyleProp,
  StyleSheet,
  Text,
  type TextStyle,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { strings } from "../lib/strings";
import { CookbookArt, CoverArt } from "./cover-art";
import { feedback } from "./feedback";
import { Icon, type IconName } from "./icons";
import { splitIntoColumns } from "./masonry";
import { useRefreshControl } from "./refresh-control";
import { Tactile } from "./tactile";
import { radii, type Tokens, type, useTokens } from "./tokens";

type TextVariant = keyof typeof type;
type TextTone = "primary" | "secondary" | "olive" | "mint" | "coral";

const toneColor = (tokens: Tokens, tone: TextTone): string =>
  ({
    primary: tokens.text,
    secondary: tokens.textSecondary,
    olive: tokens.oliveText,
    mint: tokens.mintText,
    coral: tokens.coralText,
  })[tone];

export interface AppTextProps {
  readonly children: ReactNode;
  readonly variant?: TextVariant;
  readonly tone?: TextTone;
  readonly numberOfLines?: number;
  readonly selectable?: boolean;
  readonly style?: StyleProp<TextStyle>;
}

export const AppText = ({
  children,
  variant = "body",
  tone = "primary",
  numberOfLines,
  selectable,
  style,
}: AppTextProps) => {
  const tokens = useTokens();
  return (
    <Text
      accessibilityRole={
        variant === "largeTitle" || variant === "recipeTitle" || variant === "section"
          ? "header"
          : undefined
      }
      numberOfLines={numberOfLines}
      selectable={selectable}
      style={[type[variant], { color: toneColor(tokens, tone) }, style]}
    >
      {children}
    </Text>
  );
};

export const Centered = ({ children }: { readonly children: ReactNode }) => {
  const tokens = useTokens();
  return <View style={[styles.centered, { backgroundColor: tokens.background }]}>{children}</View>;
};

export const Loading = () => {
  const tokens = useTokens();
  return (
    <Centered>
      <ActivityIndicator accessibilityLabel={strings.loading} color={tokens.oliveText} />
    </Centered>
  );
};

export interface EmptyStateProps {
  readonly icon?: IconName;
  readonly title: string;
  readonly body?: string;
  readonly action?: ReactElement;
}

export const EmptyState = ({ icon = "book", title, body, action }: EmptyStateProps) => {
  const tokens = useTokens();
  return (
    <View style={styles.empty}>
      {icon === "book" ? (
        <CookbookArt />
      ) : (
        <View style={[styles.emptyBadge, { backgroundColor: tokens.oliveTint }]}>
          <Icon name={icon} size={30} color={tokens.oliveText} />
        </View>
      )}
      <AppText variant="section" style={styles.textCenter}>
        {title}
      </AppText>
      {body === undefined ? null : (
        <AppText variant="secondary" tone="secondary" style={styles.textCenter}>
          {body}
        </AppText>
      )}
      {action ? <View style={styles.emptyAction}>{action}</View> : null}
    </View>
  );
};

export interface FilterChipProps {
  readonly label: string;
  readonly selected?: boolean;
  readonly count?: number | undefined;
  readonly icon?: IconName | undefined;
  readonly emoji?: string | null | undefined;
  readonly tone?: "olive" | "mint" | "coral";
  readonly onPress?: () => void;
}

export const FilterChip = ({
  label,
  selected = false,
  count,
  icon,
  emoji,
  tone = "olive",
  onPress,
}: FilterChipProps) => {
  const tokens = useTokens();
  const activeBg = tone === "mint" ? tokens.mint : tone === "coral" ? tokens.coral : tokens.olive;
  const activeText =
    tone === "mint" ? tokens.onMint : tone === "coral" ? tokens.onCoral : tokens.onOlive;
  return (
    <Tactile
      onPress={onPress}
      disabled={!onPress}
      accessible
      accessibilityRole={onPress ? "button" : "text"}
      accessibilityState={onPress ? { selected } : {}}
      style={[
        styles.filterChip,
        {
          backgroundColor: selected ? activeBg : tokens.subtle,
          borderColor: "transparent",
        },
      ]}
    >
      {emoji ? <Text style={styles.chipEmoji}>{emoji}</Text> : null}
      {icon !== undefined ? (
        <Icon name={icon} size={14} color={selected ? activeText : tokens.textSecondary} />
      ) : null}
      <Text
        numberOfLines={1}
        style={[styles.filterChipLabel, { color: selected ? activeText : tokens.text }]}
      >
        {label}
      </Text>
      {count === undefined ? null : (
        <Text
          style={[styles.filterChipCount, { color: selected ? activeText : tokens.textSecondary }]}
        >
          {count}
        </Text>
      )}
    </Tactile>
  );
};

export interface GlassIconButtonProps {
  readonly icon: IconName;
  readonly color?: string | undefined;
  readonly activeBg?: string | undefined;
  readonly plain?: boolean;
  readonly disabled?: boolean;
  readonly badgeCount?: number | undefined;
  readonly label: string;
  readonly onPress: () => void;
}

export const GlassIconButton = ({
  icon,
  color,
  activeBg,
  plain = false,
  disabled = false,
  badgeCount,
  label,
  onPress,
}: GlassIconButtonProps) => {
  const tokens = useTokens();
  return (
    <Tactile
      onPress={onPress}
      accessibilityRole="button"
      disabled={disabled}
      accessibilityState={{ disabled }}
      accessibilityLabel={badgeCount ? [label, badgeCount].join(", ") : label}
      hitSlop={4}
      style={[
        styles.glassButton,
        {
          backgroundColor: plain ? "transparent" : (activeBg ?? tokens.glassBg),
          borderColor: plain ? "transparent" : tokens.glassBorder,
          opacity: disabled ? 0.45 : 1,
        },
      ]}
    >
      <Icon name={icon} size={plain ? 25 : 22} color={color ?? tokens.text} />
      {badgeCount !== undefined && badgeCount > 0 ? (
        <View style={[styles.badgeDot, { backgroundColor: tokens.olive }]}>
          <Text style={[styles.badgeDotText, { color: tokens.onOlive }]}>{badgeCount}</Text>
        </View>
      ) : null}
    </Tactile>
  );
};

export interface PhotoCardItem {
  readonly annotation?: { heading: string; detail: string; complete: boolean } | undefined;
  readonly id: string;
  readonly title: string;
  readonly meta: string;
  readonly cuisine?: string | null;
  readonly rating?: number | null;
  readonly isFavorite?: boolean;
  readonly toCook?: boolean;
  readonly image: { readonly uri: string; readonly headers?: Record<string, string> } | null;
  readonly imageThumbhash?: string | null;
  readonly placeholderIndex: number;
}

const PhotoCard = ({
  item,
  compact = false,
  fullWidth = false,
  onPress,
}: {
  readonly item: PhotoCardItem;
  readonly compact?: boolean;
  readonly fullWidth?: boolean;
  readonly onPress: () => void;
}) => {
  const tokens = useTokens();
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const imageUri = item.image?.uri ?? null;
  const imageFailed = imageUri !== null && failedUri === imageUri;
  const photo = [styles.photo, compact ? styles.square : null, fullWidth ? styles.wide : null];

  return (
    <Tactile
      pulse="light"
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[
        item.title,
        item.meta,
        item.cuisine,
        item.annotation?.heading,
        item.annotation?.detail,
        item.isFavorite && strings.library.views.favorites,
        item.toCook && strings.library.views.toCook,
        item.rating && strings.library.rating(item.rating),
      ]
        .filter(Boolean)
        .join(", ")}
      style={compact ? [styles.compactCard, { borderColor: tokens.hairline }] : styles.card}
    >
      <View style={[styles.photoWrap, compact && styles.thumbnail]}>
        {item.image === null || imageFailed ? (
          <View style={photo}>
            <CoverArt title={item.title} seed={item.placeholderIndex} />
          </View>
        ) : (
          <Image
            source={item.image}
            placeholder={item.imageThumbhash ? { thumbhash: item.imageThumbhash } : null}
            placeholderContentFit="cover"
            transition={200}
            onError={() => setFailedUri(imageUri)}
            style={[photo, { backgroundColor: tokens.oliveTint }]}
            contentFit="cover"
          />
        )}
      </View>
      <View style={compact ? styles.compactText : styles.cardText}>
        <AppText
          variant={fullWidth ? "section" : "body"}
          numberOfLines={compact || fullWidth ? 3 : 2}
          style={!fullWidth && styles.cardTitle}
        >
          {item.title}
        </AppText>
        {item.meta || item.cuisine || item.isFavorite || item.toCook || item.rating ? (
          <View style={styles.metadata}>
            {item.meta || item.cuisine ? (
              <AppText variant={compact || fullWidth ? "secondary" : "caption"} tone="secondary">
                {item.meta || item.cuisine}
              </AppText>
            ) : null}
            {item.rating ? (
              <View style={styles.score}>
                <Icon name="starFilled" size={15} color={tokens.mustardText} />
                <AppText variant="caption" style={styles.bold}>
                  {item.rating}
                </AppText>
              </View>
            ) : null}
            {item.isFavorite ? (
              <Icon name="heartFilled" size={17} color={tokens.coralText} />
            ) : null}
            {item.toCook ? <Icon name="bookmarkFilled" size={16} color={tokens.oliveText} /> : null}
          </View>
        ) : null}
        {item.annotation ? (
          <View style={{ gap: 3 }}>
            <AppText
              variant="caption"
              tone={item.annotation.complete ? "mint" : "olive"}
              style={styles.bold}
            >
              {item.annotation.heading}
            </AppText>
            <AppText variant="caption" tone="secondary">
              {item.annotation.detail}
            </AppText>
          </View>
        ) : null}
      </View>
      {compact ? <Icon name="chevronRight" size={17} color={tokens.textSecondary} /> : null}
    </Tactile>
  );
};

export interface PhotoCardGridProps {
  readonly items: readonly PhotoCardItem[];
  readonly compact?: boolean;
  readonly onPressItem: (id: string) => void;
  readonly onEndReached?: () => void;
  readonly onRefresh: () => Promise<unknown>;
  readonly footer?: ReactElement | null;
  readonly loadingMore?: boolean;
  readonly header?: ReactElement;
  readonly empty?: ReactElement | null;
}

const END_THRESHOLD_PX = 400;

export const PhotoCardGrid = ({
  items,
  compact = false,
  onPressItem,
  onEndReached,
  onRefresh,
  footer,
  loadingMore,
  header,
  empty,
}: PhotoCardGridProps) => {
  const tokens = useTokens();
  const { width, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const available = Math.min(width - insets.left - insets.right, 800);
  const single = !compact && items.length === 1;
  const columns =
    compact || single || available / fontScale < 320 ? 1 : available / fontScale >= 680 ? 3 : 2;
  const refresh = useRefreshControl(onRefresh);
  const bottom = loadingMore ? (
    <ActivityIndicator
      accessibilityLabel={strings.loading}
      color={tokens.oliveText}
      style={styles.footer}
    />
  ) : (
    footer
  );
  if (Platform.OS !== "web" || columns === 1) {
    const cardWidth = (available - 36 - (columns - 1) * 14) / columns;
    return (
      <FlatList
        key={columns}
        style={{ backgroundColor: tokens.background }}
        contentInsetAdjustmentBehavior="automatic"
        data={items}
        numColumns={columns}
        columnWrapperStyle={columns > 1 ? styles.gridRow : null}
        renderItem={({ item }) => (
          <View style={{ width: cardWidth }}>
            <PhotoCard
              item={item}
              compact={compact}
              fullWidth={columns === 1 && !compact}
              onPress={() => onPressItem(item.id)}
            />
          </View>
        )}
        initialNumToRender={8}
        windowSize={5}
        ListHeaderComponent={header}
        ListFooterComponent={bottom ?? undefined}
        ListEmptyComponent={empty ?? undefined}
        contentContainerStyle={[styles.grid, { width: available, gap: compact ? 0 : 16 }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
        automaticallyAdjustKeyboardInsets
        onEndReached={onEndReached}
        onEndReachedThreshold={0.65}
        refreshControl={refresh}
      />
    );
  }
  const [left, right, third] = splitIntoColumns(items, columns === 3);
  const column = (cards: readonly PhotoCardItem[]) => (
    <View style={styles.gridColumn}>
      {cards.map((item) => (
        <PhotoCard key={item.id} item={item} onPress={() => onPressItem(item.id)} />
      ))}
    </View>
  );
  const onScroll = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { layoutMeasurement, contentOffset, contentSize } = nativeEvent;
    if (layoutMeasurement.height + contentOffset.y >= contentSize.height - END_THRESHOLD_PX) {
      onEndReached?.();
    }
  };
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: tokens.background }}
      contentContainerStyle={styles.grid}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="none"
      automaticallyAdjustKeyboardInsets
      onScroll={onScroll}
      scrollEventThrottle={200}
      refreshControl={refresh}
    >
      {header}
      {items.length === 0 ? (
        empty
      ) : (
        <View style={styles.gridRow}>
          {column(left)}
          {column(right)}
          {third ? column(third) : null}
        </View>
      )}
      {bottom}
    </ScrollView>
  );
};

export interface ServingsStepperProps {
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly onChange: (value: number) => void;
  readonly label: string;
  readonly decreaseLabel: string;
  readonly increaseLabel: string;
  /** The value differs from the recipe's own servings: the stepper is outlined in olive. */
  readonly adjusted?: boolean;
  /** Tapping the label goes back to the recipe's own servings. */
  readonly onReset?: () => void;
  readonly resetLabel?: string;
}

export const ServingsStepper = ({
  value,
  min,
  max,
  onChange,
  label,
  decreaseLabel,
  increaseLabel,
  adjusted = false,
  onReset,
  resetLabel,
}: ServingsStepperProps) => {
  const tokens = useTokens();
  const step = (delta: number, disabled: boolean, name: IconName, a11y: string) => (
    <Pressable
      onPress={() => {
        feedback("selection");
        onChange(value + delta);
      }}
      accessibilityState={{ disabled }}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      hitSlop={6}
      style={[styles.stepButton, { opacity: disabled ? 0.4 : 1 }]}
    >
      <Icon name={name} size={18} color={tokens.oliveText} />
    </Pressable>
  );
  return (
    <View
      style={[
        styles.stepper,
        {
          backgroundColor: tokens.oliveTint,
          borderColor: adjusted ? tokens.oliveText : "transparent",
        },
      ]}
    >
      {step(-1, value <= min, "minus", decreaseLabel)}
      <Pressable
        style={styles.resetButton}
        onPress={onReset}
        disabled={!adjusted || onReset === undefined}
        accessibilityRole="button"
        accessibilityLabel={adjusted && resetLabel ? [label, resetLabel].join(", ") : label}
      >
        <AppText
          variant="secondary"
          tone={adjusted ? "olive" : "primary"}
          style={[styles.stepLabel, adjusted ? styles.bold : null]}
        >
          {label}
        </AppText>
      </Pressable>
      {step(1, value >= max, "plus", increaseLabel)}
    </View>
  );
};

export const TimePill = ({
  icon,
  label,
  value,
  estimated = false,
}: {
  icon: IconName;
  label: string;
  value: string;
  estimated?: boolean;
}) => {
  const tokens = useTokens();
  const ink = estimated ? tokens.estimatedText : tokens.oliveText;
  return (
    <View
      style={styles.pill}
      accessible
      accessibilityLabel={[label, estimated ? strings.recipe.estimatedBadge : null, value]
        .filter(Boolean)
        .join(" ")}
    >
      <Icon name={icon} size={21} color={ink} />
      <View style={{ flexShrink: 1 }}>
        <AppText variant="caption" tone="secondary">
          {label}
        </AppText>
        <AppText
          style={{
            fontWeight: "600",
            color: estimated ? ink : tokens.text,
            fontVariant: ["tabular-nums"],
          }}
        >
          {estimated ? `≈ ${value}` : value}
        </AppText>
      </View>
    </View>
  );
};

export const QuantityChip = ({
  text,
  estimated,
}: {
  readonly text: string;
  readonly estimated: boolean;
}) => {
  const tokens = useTokens();
  return (
    <View
      style={[
        styles.qty,
        estimated
          ? {
              backgroundColor: tokens.estimatedTint,
              borderColor: tokens.estimatedBorder,
              ...styles.qtyEstimated,
            }
          : { backgroundColor: tokens.mustardTint },
      ]}
    >
      <Text
        style={[styles.qtyText, { color: estimated ? tokens.estimatedText : tokens.mustardText }]}
      >
        {text}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  centered: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, padding: 24 },
  empty: {
    flexGrow: 1,
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
    width: "100%",
    maxWidth: 400,
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 28,
  },
  emptyAction: { alignSelf: "stretch", marginTop: 16 },
  emptyBadge: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  textCenter: { textAlign: "center", maxWidth: 300 },
  filterChip: {
    maxWidth: 300,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 13,
    minHeight: 44,
    paddingVertical: 8,
    borderRadius: radii.capsule,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chipEmoji: { fontSize: 14 },
  filterChipLabel: { flexShrink: 1, fontSize: 14, fontWeight: "600" },
  filterChipCount: { fontSize: 12, fontWeight: "700", fontVariant: ["tabular-nums"] },
  glassButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeDot: {
    position: "absolute",
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeDotText: { fontSize: 11, fontWeight: "600", fontVariant: ["tabular-nums"] },
  card: { borderRadius: radii.card },
  compactCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 9,
  },
  thumbnail: { width: 68, borderRadius: 14 },
  compactText: { flex: 1, gap: 4 },
  metadata: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: 6,
    rowGap: 2,
  },
  score: { flexDirection: "row", alignItems: "center", gap: 3 },
  photoWrap: { borderRadius: radii.photo, overflow: "hidden", borderCurve: "continuous" },
  photo: { width: "100%", aspectRatio: 1.08 },
  square: { aspectRatio: 1 },
  wide: { aspectRatio: 1.65, maxHeight: 320 },
  cardText: { paddingTop: 8, paddingHorizontal: 2, gap: 4 },
  cardTitle: { fontWeight: "700", fontSize: 17, lineHeight: 21, letterSpacing: -0.34 },
  grid: {
    flexGrow: 1,
    width: "100%",
    maxWidth: 800,
    alignSelf: "center",
    paddingHorizontal: 18,
    paddingTop: 6,
    gap: 18,
    paddingBottom: 40,
  },
  gridRow: { flexDirection: "row", alignItems: "flex-start", gap: 14 },
  gridColumn: { flex: 1, gap: 22 },
  footer: { paddingVertical: 16 },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: radii.capsule,
    borderWidth: 1.5,
    padding: 1,
    gap: 2,
    alignSelf: "flex-start",
  },
  stepButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  resetButton: { minHeight: 44, justifyContent: "center", flexShrink: 1 },
  stepLabel: {
    minWidth: 62,
    textAlign: "center",
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  pill: { flexDirection: "row", alignItems: "center", gap: 7, flexGrow: 1, minHeight: 52 },
  bold: { fontWeight: "700" },
  qty: {
    maxWidth: "46%",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 9,
    alignSelf: "center",
  },
  qtyEstimated: { borderWidth: 1, borderStyle: "dashed" },
  qtyText: { fontSize: 16, fontWeight: "600", textAlign: "right", fontVariant: ["tabular-nums"] },
});
