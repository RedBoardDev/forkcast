import type { SKaupatStore } from "@forkcast/core/contracts";
import { Image } from "expo-image";
import * as Linking from "expo-linking";
import { useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { AppText, Button, GlassIconButton, Tactile, useTokens } from "../../ui";
import { mapTiles, tileSize } from "./map";

const attribution = "© OpenStreetMap contributors";
const unavailable = "Carte indisponible";
const headers = { "User-Agent": "Forkcast/1.0 (io.github.redboarddev.forkcast)" };

export function StoreMap({ point }: { point: NonNullable<SKaupatStore["coordinates"]> }) {
  const t = useTokens();
  const [width, setWidth] = useState(0);
  const [zoom, setZoom] = useState(15);
  const [failed, setFailed] = useState(false);
  const height = 242;
  const tiles = mapTiles(point, zoom, width, height);
  const retry = () => setFailed(false);
  return (
    <View
      style={[styles.map, { height, backgroundColor: t.subtle }]}
      onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}
    >
      {failed ? (
        <>
          <AppText tone="secondary">{unavailable}</AppText>
          <Button label="Réessayer" variant="tertiary" onPress={retry} />
        </>
      ) : (
        <>
          {tiles.map(({ uri, left, top }) => (
            <Image
              key={uri}
              source={Platform.OS === "web" ? { uri } : { uri, headers }}
              cachePolicy="memory-disk"
              style={{ position: "absolute", left, top, width: tileSize, height: tileSize }}
              onError={() => setFailed(true)}
              accessible={false}
            />
          ))}
          <View pointerEvents="none" style={styles.pin}>
            <Svg width="46" height="54" viewBox="0 0 46 54">
              <Path
                d="M23 52S3 32 3 22a20 20 0 1 1 40 0c0 10-20 30-20 30Z"
                fill="#204936"
                stroke="#fff"
                strokeWidth="3"
                strokeLinejoin="round"
              />
              <Circle cx="23" cy="22" r="8" fill="#D1EC66" />
            </Svg>
          </View>
          <View style={[styles.zoom, { backgroundColor: t.card }]}>
            <GlassIconButton
              plain
              label="Zoom avant"
              icon="plus"
              color={t.oliveText}
              onPress={() => setZoom(Math.min(18, zoom + 1))}
              disabled={zoom >= 18}
            />
            <GlassIconButton
              plain
              label="Zoom arrière"
              icon="minus"
              color={t.oliveText}
              onPress={() => setZoom(Math.max(10, zoom - 1))}
              disabled={zoom <= 10}
            />
          </View>
          <Tactile
            accessibilityRole="link"
            style={styles.credit}
            hitSlop={8}
            onPress={() =>
              void Linking.openURL("https://www.openstreetmap.org/copyright").catch(() =>
                setFailed(true),
              )
            }
          >
            <AppText variant="caption" style={styles.creditText}>
              {attribution}
            </AppText>
          </Tactile>
        </>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  map: {
    borderRadius: 22,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  zoom: {
    position: "absolute",
    right: 10,
    top: 10,
    borderRadius: 18,
    boxShadow: "0 1px 5px rgba(0,0,0,.15)",
  },
  pin: { position: "absolute", left: "50%", top: "50%", marginLeft: -23, marginTop: -52 },
  credit: {
    position: "absolute",
    right: 0,
    bottom: 0,
    paddingHorizontal: 9,
    paddingVertical: 4,
    backgroundColor: "rgba(255,255,255,0.94)",
    borderTopLeftRadius: 8,
  },
  creditText: { color: "#254C43", fontSize: 12, textDecorationLine: "underline" },
});
