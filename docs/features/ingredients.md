# Ingredient identity

An ingredient describes the food in a recipe. A product describes a specific package
sold by a retailer. A price belongs to one product at one store at one observation
time. Buying a different brand leaves the recipe intact.

## From source wording to a decision

1. Keep the original line. Parse quantities, ranges, containers, units and notes
   separately. A missing quantity remains unknown.
2. Prefer an explicit recipe association. Removing a link records a manual decision
   with a null id. A later name lookup must respect it.
3. Look up the complete normalized name first. Within a spelling prefer the
   recipe language, then all languages. Stop on the first recognized spelling,
   even when it has multiple owners. Only remove known size and preparation
   words when the entire phrase has no match.
4. Keep substitutions, restrictive notes and ambiguous matches for review.
   Import can offer typo candidates. The shopping list and the fridge use the
   [shared name resolver](../../packages/core/src/domain/ingredient-names.ts)
   without making fuzzy substitutions.
5. Use the exact ingredient id for prices and quantities. A parent relationship
   supports discovery. Whole milk can appear in a search for milk while keeping
   its own product, quantity and price.

A French *crème fraîche* can have two owners. The Finnish word *paprika* is a bell
pepper while the English word can refer to the spice. A single label on a
personal food does not establish a dietary classification.

## Personal catalog

The recipe editor offers three separate actions.

- Select a result to associate only this recipe line.
- Choose **Mémoriser** and confirm the target to save an additional name. The
  original spelling comes from the recipe line. The search box can contain a
  different term to find the intended ingredient.
- Choose **Créer** and confirm a new food when no existing candidate fits.
  A personal id can be used immediately in later recipes and shopping. Its first
  price can be entered manually or selected through product search.

The authenticated `POST /v1/ingredients/names` route accepts a name, a language
and an optional target expressed as a nullable ingredient id. Confirmation writes
to the instance catalog immediately, independently of saving the recipe. A
transaction serializes competing assignments. A repeated spelling resolves to
the existing id. A conflicting or ambiguous owner produces a conflict and a
missing target produces a not-found response. A capture alone never creates a
personal catalog entry.

## Bundled data

Catalog version `2026.12.3` includes 300 foods, 1,783 names and 118 estimated
unit weights. French, English and Finnish have dedicated labels. The shared
contract supports an undetermined language for personal names. The catalog can
grow independently of the store product list.

The [seed data](../../apps/server/database/seed/ingredients.jsonl) marks approximate
weights as drafts. Reference measures for selected dry ingredients come from
the [King Arthur ingredient weight chart](https://www.kingarthurbaking.com/learn/ingredient-weight-chart)
and [USDA reference measures](https://ods.od.nih.gov/pubs/usdandb/DHA-Food.pdf#page=152).
An equivalence belongs to an ingredient and a unit. A teaspoon weight gives
no reliable weight for one pinch.

The deployment runs the pending catalog update and search reindex. It preserves
locked ingredients, personal names and user conversions. If a seed synonym moves
from a parent to a more specific child, the update retires only that superseded
non-primary seed spelling from the parent.

## Reading saved recipes

The stored recipe keeps its original ids. Shopping, fridge matching and search
indexing can refine an automatic `matched` link when the name resolves to one
direct child and both entries are unlocked. For example, an old *lait entier*
line linked to *milk* can use the whole milk product. A manual link, a manual
removal, several candidates or a restrictive note prevent that substitution.
An unrelated match cannot replace a saved id.

Search and import share a catalog snapshot per database in each process.
The snapshot builds separate indexes on demand for supported languages and
shares simultaneous reads. A successful local name or seed write invalidates
the snapshot. Other processes expire their copies after 30 seconds. A failed
load can be retried immediately. A recipe write reads within its transaction.
A full reindex reads the catalog once and reuses the appropriate language
index per recipe. Search revision `2026.12.4` applies these rules to existing
recipes during the next pending reindex.

## Checks

- [Recipe examples](../../apps/server/src/modules/catalog/v1/shared/match-lines.test.ts)
  exercise preparation, compound names, variants, language, uncertain matches
  and conversion into a costed list.
- [Personal names](../../apps/server/src/modules/catalog/v1/routes/remember-ingredient/remember-ingredient.integration.test.ts)
  exercise the authenticated database transaction, concurrent creation and
  subsequent recipe and shopping lookups in CI.
- [Shopping and recipe costs](shopping.md) describes the store boundary, partial
  totals and the six-serving gratin check.
