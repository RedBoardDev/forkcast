# apps/client

Expo SDK 58 universal app (iOS, Android, web). Read the root `AGENTS.md` first; this file adds the client rules.

- Expo changed: read the SDK 58 versioned docs (`https://docs.expo.dev/versions/v58.0.0/`, index at
  `https://docs.expo.dev/llms.txt`) before touching an Expo API. Do not answer from memory.
- Add Expo packages with `pnpm exec expo install <package>` from this folder. Ask before adding any
  dependency.
- Native folders are generated (CNG): `ios/` and `android/` are gitignored. Configure native behavior
  in `app.config.ts` and config plugins, never by hand.
- Routes live only in `src/app`. Everything else goes in `src/features`, `src/ui` or `src/lib`.
- The Apple team id comes from the `APPLE_TEAM_ID` environment variable. Never write it in a file.
- `expo-share-intent` is patched (`patches/expo-share-intent@9.0.0.patch`): the app group is resolved
  at runtime. Regenerate the patch with `pnpm patch` when you upgrade the package.
- Local checks: `pnpm --filter @forkcast/client typecheck test`. Web build check:
  `pnpm --filter @forkcast/client exec expo export --platform web`.
