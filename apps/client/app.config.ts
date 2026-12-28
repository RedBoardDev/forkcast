import type { ExpoConfig } from "expo/config";

const bundleIdentifier = "io.github.redboarddev.forkcast";

// Never commit a team id: a build reads it from the environment.
const appleTeamId = process.env.APPLE_TEAM_ID;

const config: ExpoConfig = {
  name: "Forkcast",
  slug: "forkcast",
  scheme: "forkcast",
  version: "0.0.0",
  updates: {
    enabled: false,
  },
  ios: {
    userInterfaceStyle: "automatic",
    bundleIdentifier,
    supportsTablet: false,
    ...(appleTeamId ? { appleTeamId } : {}),
    infoPlist: {
      // Self-hosted servers are often plain HTTP on a LAN or tailnet address.
      NSAppTransportSecurity: {
        NSAllowsArbitraryLoads: true,
        NSAllowsLocalNetworking: true,
      },
      NSLocalNetworkUsageDescription:
        "Forkcast connects to your Forkcast server on your local network.",
    },
  },
  android: {
    package: bundleIdentifier,
  },
  web: {
    output: "single",
  },
  experiments: {
    typedRoutes: true,
  },
  plugins: [
    "expo-router",
    "expo-status-bar",
    "expo-secure-store",
    "expo-image",
    "expo-sqlite",
    "expo-asset",
    [
      "expo-audio",
      {
        microphonePermission: "Forkcast utilise le micro pour dicter vos recettes à la voix.",
      },
    ],
    [
      "expo-image-picker",
      {
        photosPermission:
          "Forkcast utilise vos photos et vidéos pour importer des recettes, choisir une couverture ou identifier les aliments du frigo.",
        cameraPermission:
          "Forkcast utilise l’appareil photo pour photographier vos recettes, vos plats ou les aliments de votre frigo.",
      },
    ],
    [
      "expo-notifications",
      {
        // Free Apple IDs cannot sign the `aps-environment` entitlement; timers only need local notifications.
        enableRemoteNotifications: false,
      },
    ],
    [
      "expo-share-intent",
      {
        iosAppGroupIdentifier: `group.${bundleIdentifier}`,
        iosActivationRules: {
          NSExtensionActivationSupportsWebURLWithMaxCount: 1,
          NSExtensionActivationSupportsWebPageWithMaxCount: 1,
          NSExtensionActivationSupportsText: true,
          NSExtensionActivationSupportsImageWithMaxCount: 10,
          NSExtensionActivationSupportsMovieWithMaxCount: 1,
          NSExtensionActivationSupportsFileWithMaxCount: 10,
        },
        // Whitelist ONLY safe recipe fields and strip all arbitrary Safari meta tags
        // before serialization so session/CSRF/private page metadata never leaves Safari.
        preprocessorInjectJS:
          "try { var rawTitle = String(metas['og:title'] || metas['twitter:title'] || document.title || '').trim().slice(0, 500); var rawDesc = String(metas['og:description'] || metas['description'] || metas['twitter:description'] || '').trim().slice(0, 8000); var rawAuthor = String(metas['author'] || metas['article:author'] || '').trim().slice(0, 300); Object.keys(metas).forEach(function (k) { delete metas[k]; }); if (rawTitle) { metas['title'] = rawTitle; metas['__title'] = rawTitle; } if (rawDesc) { metas['__description'] = rawDesc; } if (rawAuthor) { metas['__author'] = rawAuthor; } metas['__url'] = String(document.URL || '').slice(0, 2048); var sel = String(window.getSelection ? window.getSelection() : '').trim().slice(0, 50000); if (sel) { metas['__selection'] = sel; } var ldOut = []; var ldTotal = 0; Array.from(document.querySelectorAll('script[type=\"application/ld+json\"]')).slice(0, 20).forEach(function (e) { var s = String(e.textContent || '').trim().slice(0, 95000); if (s && ldTotal + s.length <= 180000) { ldOut.push(s); ldTotal += s.length; } }); metas['__jsonld'] = JSON.stringify(ldOut); } catch (e) { Object.keys(metas).forEach(function (k) { delete metas[k]; }); metas['__url'] = String(document.URL || '').slice(0, 2048); }",
      },
    ],
  ],
};

export default config;
