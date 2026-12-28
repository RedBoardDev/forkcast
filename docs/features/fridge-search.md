# Search with a fridge photo

Open **Recherche → Dans mon frigo**. Take a photo, choose one from the gallery,
or enter ingredients by hand. The preview waits for **Analyser la photo**.
A successful new scan replaces the current draft. An empty or failed scan
keeps the previous draft available.

## Review and search

- Check the food names and approximate amounts. A doubtful identification starts
  unchecked. Tap a row to change the name or quantity, remove it, or leave its
  amount blank. Selecting the star gives an ingredient priority.
- Choose a serving count or use each recipe's yield. Device preferences supply
  the initial count and determine whether optional ingredients participate.
- **Trouver des recettes** submits only selected rows. Combine the fridge filter
  with text and library filters. **Sans courses** keeps only recipes where every
  required amount is covered. Tap **Mon frigo** to adjust the list and the
  cross to clear it. A recipe opens with the requested portions when its yield
  is known. An active cooking session retains its own portions.
- The reviewed list lives in the search screen's memory. A search leaves the
  shopping list, recipes and planner unchanged. Typed search terms follow the
  device's search history preference.

## Recognition and privacy

Both routes require a paired device. The client sends one image to
`POST /v1/search/fridge` as a multipart field named `file`. The smaller of the
configured upload limit and 12 MiB applies. The image processor decodes the
image, applies orientation, strips metadata and bounds its dimensions. The
server forwards the result to the configured vision provider. That provider's
own retention policy applies.

Forkcast creates no recipe, media asset, capture, or saved inventory for the
scan. With AI off, the app offers manual entry alone. The adapter sends one
request per analysis. Manual entry and subsequent searches make no vision calls.

The model proposes up to 40 visible foods. Each has a French name, an
identification confidence and an optional amount in pieces, grams or millilitres.
The prompt distinguishes a package's original size from its remaining contents.
A photo cannot establish freshness, expiry, or the contents of a closed opaque box.

## Matching and ranking

`POST /v1/search/pantry` receives the reviewed ingredients, portions, optional
ingredient preference and existing search filters. It considers active personal
recipes. The query parser recognizes conversational phrases, time limits, diet,
course, mood, seasonal language and grouped exclusions. In
“skillet avec du poulet sans crème en 30 min”, the remaining word “skillet”
drives full-text and typo matching. The ingredient and time filters still apply.
Amounts in free text do not set stock levels. Enter them in **Mon frigo**.

The matcher resolves unambiguous aliases across the catalog languages and
can compare an uncatalogued name literally after normalization. It groups
duplicate stock and recipe lines, scales the recipe, takes the upper end of a
range, and uses the same pack and conversion rules as [shopping](shopping.md).
It applies the [saved ingredient rules](ingredients.md#reading-saved-recipes).
A manually unlinked line, an ambiguous match or a restrictive note stays
separate from confirmed needs. A possible overlap prompts a check without
assigning a quantity or inheriting a starred item's priority.

| Result | Meaning |
| --- | --- |
| `enough` | Available quantity covers the scaled amount. |
| `short` | A comparable amount is on hand and the difference is shown. |
| `missing` | No matching food. The full amount is shown when known. |
| `check` | Identity, conversion, amount or scaling needs confirmation. |

For a recipe yielding two servings, two eggs become three eggs for three
servings. With two eggs available, the result shows one missing egg. A general
“poulet” entry for a recipe calling for “blanc de poulet” needs review.

The server ranks every matching candidate before applying the response limit.
It rewards coverage, the absence of known gaps and starred ingredients. It
keeps the text search order for ties and omits recipes with no overlap.
Each recipe is an independent suggestion. Amounts remain estimates.

## Open question for meal planning

Should the user be able to pass a reviewed list to a new weekly plan and ask
to use starred leftovers during the first meals? A future design would need
to confirm what remains, account for the headcount of each meal, allocate
each portion only once and handle edits to the week. Decide how to treat
cooked leftovers separately from raw ingredients before implementing this.
The current search never schedules meals or deducts stock.
