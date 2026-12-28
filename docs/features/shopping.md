# Shopping and recipe costs

## Scope

From a recipe, choose portions and open **Coût et courses**. Quantities use the same
scaling factor as the recipe. [Settings](settings.md) control the starting portions
and whether optional ingredients start included. Select **Estimer
avec S-kaupat** to review suggestions for ingredients without a chosen price, or tap
one row to search by Finnish name, barcode or public product link. The user can also
enter a euro price for a pack or weight. The final selection requires confirmation.
A reviewed product can start selected. A name match or missing conversion starts
unchecked. Manual search ranks compatible offers by checkout amount, then by
usage cost. Each candidate must cover every measured line for the same ingredient
in the relevant group. An offer covering only grams when another line requires
a packet conversion stays unpriced in the comparison. The user chooses the product.

Adding the recipe saves the quantities for these portions. Adding the same recipe
again replaces its contribution. The library cart opens the combined list. Add an
extra item in ordinary French, remove a recipe or item, mark an entire need as
already at home, or check a purchase. Clearing the list keeps reusable price choices.
A changed need or pack count clears the affected check. Quantities marked at home
are separated before rounding purchases, including when a later price makes two
different units comparable.

**Préciser la quantité** accepts grams, millilitres or pieces in both recipe costs
and the list. An estimate belongs to the original line, its measurement and the
selected portions on that device. The user can edit or remove it after lines
merge. The recipe retains its original wording. Clearing the list clears these
local quantity estimates. A personal equivalence on a product can apply to other
units of the same dimension, such as a decilitre and a millilitre. Refreshing
the price retains this conversion only for the same product, store and sale
format. A change of pack size requires a new confirmation.

## Data ownership

| Object | Identity | Owner and lifetime |
| --- | --- | --- |
| Source line | Recipe id and stable line key | The recipe retains its wording, notes and quantities. A shopping snapshot has a scaled copy. |
| Ingredient | Stable id derived from the English key for seed rows | Catalog. A parent links related foods for discovery. Shopping groups by the specific id. |
| Alias | Language and normalized wording | Catalog. Primary labels are unique within a language. Alternatives can remain ambiguous. |
| Conversion | Ingredient id and unit id | Catalog. Densities, piece weights and container sizes are estimates. A product can provide a more specific weight. |
| Product | Provider and product number | Store adapter. A brand or new package never creates an ingredient. |
| Price | Product, store, currency and observation time | A dated quote with net cents, deposit, quantity, unit and sale mode. |
| Selection | Provider, branch and canonical ingredient id or one unresolved line | Local device and server instance. Includes any personal conversion. An unlinked product selection stays specific to its line. |

A manual recipe link takes precedence. The [ingredient resolver](ingredients.md#reading-saved-recipes)
can refine an automatic link to a unique variant. A new recipe preview without
catalog metadata keeps the text and withholds automatic ids to avoid reusing
a price for an unverified product. Existing shopping snapshots stay as saved.
Add the same recipe again to refresh its identity and quantities.
Ambiguous lines, explicit manual exclusions and alternatives stay separate.
Finnish *paprika* maps to a bell pepper, English *paprika* to a spice. Both French
owners of *crème fraîche* remain candidates. An unfamiliar ingredient can always be
recorded in its original script, added to the list and priced individually. A name
alone never merges two unknown lines.

The bundled catalog supplies deterministic ids and labels while a catalog update is
pending. The server queries only relevant ids and aliases. Locked overrides and
retired rows take precedence. Recipe matching uses the database catalog and gets
new names when the existing catalog update runs. No schema migration is required.

## Money and units

1. Scale both bounds, keeping full precision. Use the higher bound for shopping and
   flag the estimate. A missing quantity stays missing.
2. Normalize mass to grams and volume to millilitres. Expand declared container
   sizes. Two different dimensions require a conversion specific to the ingredient,
   the product or a user-entered equivalence. A conversion is visible as an estimate.
3. Group compatible lines by ingredient. For example, two needs of 300 g use one
   600 g pack. The full list can therefore cost less at checkout than purchasing
   separate packs for each recipe.
4. Calculate usage from net price in proportion to the amount used. Round each
   priced group to the nearest cent, with one cent as the minimum for positive usage.
   Divide the resulting recipe cost by the serving count when known.
5. For packs, round the combined need up to a whole pack count, add refundable
   deposits at checkout and show the surplus. A price per kilogram can still
   require whole pieces. For those offers, round the combined need up to the
   next whole piece and apply the rate to the estimated weight bought. Continuous
   goods use the exact weight or volume. A need at home contributes to usage
   cost and leaves the purchase total.
   A check marks shopping progress and keeps the budget for the complete trip.
6. Incomplete prices produce a subtotal with coverage. If no amount can be priced,
   the UI withholds the amount. Online ordering, service fees and promotions tied
   to a personal account are outside this calculation.

## Provider boundary

The POST routes below require a paired device or owner session. Definitions live in
[the shared contracts](../../packages/core/src/contracts/shopping.ts).

| Route | Request | Result |
| --- | --- | --- |
| `/v1/ingredients/shopping` | Up to 200 id/name pairs with optional match status and language | Ordered nullable metadata with Finnish label, category and conversions |
| `/v1/stores/s-kaupat/locations` | Store name, town, postcode or chain filter | Up to 24 matches with addresses and a total count |
| `/v1/stores/s-kaupat/location` | Store id and slug | Exact store with coordinates when known |
| `/v1/stores/s-kaupat/search` | Product query, number or link, optional store id and refresh flag | Up to six inspected offers and a partial-result flag |
| `/v1/stores/s-kaupat/suggestions` | Up to 100 ingredient ids, optional Finnish labels and store id | Reviewed offers first. Missing references can return a name match marked `needsConfirmation`. |

Only clients that send Finnish labels receive approximate name matches. Two workers
try the reviewed ids first, then up to 20 local name searches, inspecting at most
two offers per name. The app batches 20 unique ingredients per request.
A server time limit stops new lookups. Closing the review stops subsequent
batches. A later failure preserves verified offers from earlier batches and
marks the result as partial. An automatic name suggestion must contain the
requested words and only recognized additional terms such as a brand or
package size. This avoids recommending sea salt crisps as sea salt.

Store searches send the query and chain to the public directory. The product index is built
from [public product sitemaps](https://www.s-kaupat.fi/sitemap_index.xml) on the first
product name search. The server indexes short prefixes and three-letter
sequences once per sitemap snapshot. It starts with the smallest candidate list,
checks all terms and keeps up to six distinct product numbers. Product search
words stay on the Forkcast server. Direct product numbers skip the index.
The adapter only requests fixed-origin public resources, with response
limits and deadlines. Concurrent requests share in-flight work. Indexes expire
after 24 hours and the bounded offer cache after one hour. **Actualiser ce produit**
requests a fresh observation for that product and branch. The saved choice changes
only after confirmation. The UI flags S-kaupat observations older than 24 hours.

The adapter relies on data embedded in public product pages. Their format can change.
It checks the product number, store id, price basis and declared pack where possible.
An unsupported format leaves a gap. A provider outage gives a 503 envelope and the
manual workflow stays available. A search result can be a prepared dish or a
non-food product. Check the label and the format before accepting it.

Without a selected store, public product pages supply their reference store.
With a branch selected, the request carries its id through redirects and the cache
key includes the branch. A mismatch leaves the ingredient unpriced. Both lookup
and suggestions enforce this rule. The client also checks the returned id before
displaying or saving an offer. Manual stores use local prices only.

Forkcast displays the store and observation date. It does not check shelf stock,
sign in to a retailer account or write to a cart. [S-kaupat describes store prices,
promotions and service fees](https://www.s-kaupat.fi/tuki/hinnat-palvelumaksut).

## Branch-specific checks

On 2026-12-27 the public [Coop lemon at Alepa Kamppi](https://www.s-kaupat.fi/tuote/2005023400002?storeId=552105918)
quoted €3.29 per kilogram and an estimated 215 g per fruit. Half a lemon
costs about €0.35 to use and €0.71 to buy, leaving about 107.5 g. Two halves
in one list need a single fruit. The [basket test](../../apps/client/src/features/shopping/offer-coverage.test.ts)
also covers saving the offer, reopening the list and changing stock markers.

On 2026-12-27 the [six-serving gratin](https://www.cuisineaz.com/recettes/gratin-dauphinois-simplissime-122377.aspx)
was checked with its imported ingredient text, the bundled catalog in memory,
live public S-kaupat offers from Prisma Kaari Kannelmäki and the client list calculation.
The [variant regression test](../../apps/server/src/modules/stores/v1/recipe-pricing.test.ts)
pins the selected [whole milk](https://www.s-kaupat.fi/tuote/6415712506117?storeId=513971200)
and [waxy potato](https://www.s-kaupat.fi/tuote/6414894501224?storeId=513971200) packs.
Seven lines could be priced directly. The eighth, a pinch of nutmeg, required a
quantity. A simulated personal estimate of 0.2 g brought the recipe to €6.22 used,
€1.04 per serving and €16.06 to buy the packs from an empty pantry. The 0.2 g
value applies only to this example. The observations are dated and exclude fees.

## Extending coverage

- Add an alias to an existing food for synonyms and inflected forms. Create a stable
  new key only for a genuinely distinct ingredient, with a category and primary
  French, English and Finnish labels. Preserve old keys, avoid speculative conversions
  and advance the catalog manifest. Validate with the seed tests.
- A new SKU needs no catalog row. For a common suggestion, verify the public product
  page, food, pack, units and store. Add its number to
  [the reviewed list](../../apps/server/src/modules/stores/v1/s-kaupat-products.ts).
  Store prices are always read at lookup time.
- A chain already present in S-kaupat can use the existing adapter. Add its public
  directory filter to `STORE_CHAINS` and provide its label in the store picker.
- For a new provider, implement [StorePort](../../apps/server/src/infra/adapters/stores/port.ts)
  with product lookup and search, add the provider to the shared contract and
  register its authenticated module, mapping and client selection. Test missing
  prices, identity, units, deposits, partial failure and caching with local fixtures.
  Keep provider-specific parsing outside the [cost engine](../../packages/core/src/domain/shopping.ts).

Shopping data currently uses the device key-value store, scoped to the paired server
instance. Reopening the list works with saved snapshots. New provider requests need a
network connection. There is no cross-device sync, automatic meal planning, partial
pantry depletion or package optimization across brands yet.

See [the real recipe evaluation](../../eval/reports/real-recipes.md) for measured coverage.
