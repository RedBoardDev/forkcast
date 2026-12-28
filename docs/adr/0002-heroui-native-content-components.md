# 0002. Content components come from HeroUI Native

- Status: accepted (2026-12-05, owner choice)
- Reverses: D21 ("own UI primitives on Uniwind; no HeroUI Native")

## Context

D21 proposed building every UI primitive on Uniwind, mainly to keep one component set across
native and web, and rejected HeroUI Native because it is not recommended for web.

While designing the interface, the owner asked for a complete component library instead of
hand-built primitives, and chose HeroUI Native (free tier, Apache-2.0, built on Uniwind and
Reanimated). The visual direction (`docs/design/visual-direction.md`) relies on real Liquid
Glass, which only native chrome provides.

## Decision

- Content components (buttons, chips, cards, list rows, text fields, toasts) come from HeroUI
  Native, imported only through wrappers in `apps/client/src/ui`.
- Navigation and system chrome stay native: NativeTabs, large titles, `formSheet`, `@expo/ui`
  menus and glass buttons. HeroUI overlays (BottomSheet, Dialog, Menu, Select) are not used on
  iOS.
- Own primitives fill the gaps: photo card grid, segmented control, servings stepper, empty
  state.
- Tokens from the visual direction feed the HeroUI theme through Uniwind.

## Consequences

- Less UI code to write and maintain; the look follows HeroUI's update cadence.
- Web is not covered yet: heroui-native 1.1.1 crashes at import on react-native-web (upstream
  issue #552). Each wrapper needs a `.web.tsx` fallback until that is fixed; this is checked
  again at the step that ships web.
- Adding the package is a dependency change and needs the owner's approval when the first
  screen is built.
