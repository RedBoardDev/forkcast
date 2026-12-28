# Visual direction

The owner chose "proposition 1" on 2026-12-05 after reviewing nine screens in
light and dark mode. The private design canvas holds the original mockups.
The [theme tokens](../../apps/client/src/ui/tokens.ts) and
[Uniwind theme](../../apps/client/src/global.css) define the colours in the app.

## Intent

Forkcast should feel like a personal cookbook. Let people recognise a dish by its
photo, find a favourite with one hand and follow a step from across the counter.
Use the space on a phone for the task at hand. Keep each primary action within reach.

## Colour and type

Use olive for the active tab and primary actions, mint for cooking and progress,
coral for favourites and destructive actions, and mustard for quantities. Estimates
have a separate tint, a dashed border and an ≈ sign. Pair status colours with text
or a symbol. Check secondary labels and icon buttons on both light and dark surfaces.

On iPhone, use rounded display titles and the system body font. The default sizes
and line heights are 34/41 for large titles, 28/34 for recipe titles, 21/26 for
sections and 17/23 for body text. Cooking instructions use 28/38. Give labels room
to wrap when text size increases. Use tabular numerals for quantities and timers.

## Navigation and controls

- Keep Recettes, Ajouter, Brouillons and Recherche in the tab bar. Put previews for
  planning and shopping in Réglages while those features are in development.
- Use [full-screen tasks](../adr/0003-full-screen-mobile-tasks.md) for forms, filters,
  lists of choices and cooking tools. Keep the title below the status bar and the
  primary action above the keyboard. Back protects unsaved work.
- Reserve glass for floating navigation. Prefer solid controls over photos. Keep
  buttons and rows easy to tap with a target of at least 44 points.
- Use a native segmented picker where all labels fit. On narrow screens and at
  larger text sizes, let the options wrap. Keep validation errors visible.

## Screen patterns

- **Library.** Use a photo grid or a compact list and remember the choice on the
  device. When there is no photo, use a small illustration related to the dish.
  Keep collections and the active filters visible. Apply filter changes together.
- **Add.** Open a source list. Read the clipboard only on request, keep a caption
  with its link and let the cook review the input before sending it.
- **Drafts.** Distinguish imports on this device, work in progress, drafts ready to
  review and items needing input. Show how to complete a missing recipe. If the
  user leaves the progress screen, keep the result in Brouillons.
- **Editor.** Preserve unfinished input across the recipe card, ingredients and
  steps. Take validation errors to the relevant section. Mark each estimate where
  it can be confirmed and link the summary to the fields that need attention.
- **Recipe.** Keep ingredients, steps and the notebook within reach. Group the
  serving controls with the checklist. Keep the edit and cook actions at the bottom.
- **Cooking.** Show one step and the ingredients it mentions. Support both swipe
  and button navigation. Opening the checklist or timers preserves the current step.
  At the end, offer an optional note and a rating from 1 to 5.

## Planned screens

- **Planning.** Show a week strip with lunch and dinner slots. An empty slot opens
  a full-screen recipe chooser. Give leftovers a mint slot of their own and offer
  one action to generate the shopping list.
- **Shopping.** Group items by aisle and merge quantities while retaining their
  recipe of origin. Include recipe filters, progress and a pantry section for
  staples. Store integration is planned.
