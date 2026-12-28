# Real recipe validation

Measured on 2026-12-27. The public pages were fetched anonymously with GET requests.
The repository stores measurements, URLs and small regression cases. Source HTML
and complete recipe text stay outside the repository.

## Scope

- 50 pages from 19 sites. Of these, 47 publish a schema.org `Recipe` (22 French,
  13 English and 12 Finnish). The other three Finnish pages were checked for text
  sufficiency only.
- The full HTML pass covered page parsing, evidence distillation, schema.org
  extraction, ingredient parsing and draft validation.
- A second pass on reduced HTML exercised `convertCapture` through the structured
  worker path. The unit and ingredient lookup used real seed rows in memory.
  PostgreSQL trigram suggestions were stubbed empty. The complete JSON-LD path
  bypasses AI, image processing and `verifyDraftFacts`.
- The local run did not use a production database, worker queue, private accounts,
  a paid AI provider or the device owner's data.

The following listing pages were unavailable. cookieandkate.com (403),
papillesetpupilles.fr (403), simplyrecipes.com (402), yhteishyva.fi (404).

## Method

Two independent readers checked the published JSON-LD, leading quantities and
visible page text. They share no parsing code with Forkcast.

| Check on the 47 structured recipes                                                 | Result        |
| ---------------------------------------------------------------------------------- | ------------- |
| Valid, complete draft                                                              | 47/47         |
| Title equal to the JSON-LD and visible on the page                                 | 47/47         |
| Ingredient lines kept (516)                                                        | 47/47 recipes |
| Step text kept (362 steps after the fixes), start of each step visible on the page | 47/47 recipes |
| Leading quantity equal to the independent reader                                   | 428/428       |
| Unit equal, for the common units the reader knows                                  | 288/288       |
| Language correct                                                                   | 47/47         |

One recipe has fewer steps than its JSON-LD because three uppercase headings became section
titles. The quantity reader covers only the start of a line. Names, notes and alternatives
were inspected manually without a quantified accuracy estimate.

Servings were also searched in the visible text of 14 pages. The search found them on 11:

- 8 agree with the draft, counting the page that states only a piece yield.
- `ricardocuisine.com`: the page says 4 to 6, its JSON-LD says 6.
- `kinuskikissa.fi`: the page says 8 pieces, its JSON-LD says only `8`, so we store 8 servings.
- `cuisineaz.com`: the visible match concerned another recipe and was inconclusive.

## Fixed

| Defect                                              | Seen on                                 | Fix                                |
| --------------------------------------------------- | --------------------------------------- | ---------------------------------- |
| Finnish recipes labelled French                     | 12 of 12 Finnish recipes                | Finnish cues in language detection |
| `annosta` not read as servings                      | arla.fi, soppa365.fi                    | Finnish serving words              |
| `8 - 10 as a side` not read as servings             | recipetineats.com                       | Accept an "as a side/main" suffix  |
| `PT0M` placeholders stored as 0 minutes             | arla.fi, chefsimon.com, kinuskikissa.fi | Zero means not stated              |
| Names ending in `()` from `((Note 1))`, `(, diced)` | recipetineats.com                       | Clean plugin markup                |
| Note `s` from `gousse(s)`                           | cuisineaz.com                           | Drop the plural placeholder        |
| Uppercase headings stored as steps                  | kinuskikissa.fi                         | Promote them to section titles     |
| Author reduced to the given name                    | journaldesfemmes.fr                     | Append `familyName`                |
| Finnish recipe text scored weak or ambiguous        | 15 of 15 Finnish pages                  | Finnish units, verbs and headings  |

The two free chocochili.net recipes score strong. The third page offers a paid
recipe and scores weak.

## Ingredient parsing

The [quantity tests](../../packages/core/src/domain/recipe-quantities.test.ts) cover
mixed fractions joined with _and_, a Finnish approximation prefix, Finnish packet
abbreviations, decimal commas in names and an English heaping spoon. They also
exercise compound chicken descriptors, a second measurement after a slash, nested
parenthetical notes and Finnish unit inflection. Original line text remains available.

Of 516 lines, 429 had a quantity in the worker draft. The independent reader could
check 428 of those. The catalog matcher assigned an ingredient id to 305 lines,
flagged 140 as ambiguous and left 71 unmatched. These counts describe the decisions
the matcher made. A human did not certify every assignment.

## Shopping coverage

Each draft was evaluated separately at its source serving count with a fresh list,
without prior price choices. The catalog snapshot was version `2026.12.2`
(248 ingredients and 1,384 aliases). The provider returned valid public pack
or weight prices for 60 reviewed product numbers. The offline pass used those
observations through the suggestion handler, then the client shopping snapshot,
serialization and the shared aggregation engine.

Excluding five optional lines left 511 lines. Grouping compatible needs produced
492 shopping items across 47 lists. Of the 60 product references, 41 were returned
for quantified ingredients in this sample and 31 supplied a usable quote.

| Outcome, counting each shopping item once        | Items |
| ------------------------------------------------ | ----: |
| Priced using a reviewed product                  |   158 |
| Quantity missing                                 |    82 |
| Ambiguous ingredient with a quantity             |   108 |
| Unlinked ingredient with a quantity              |    54 |
| Recognized ingredient without a reviewed product |    64 |
| Product known but unit conversion missing        |    26 |
| Total                                            |   492 |

One recipe had a full quote, 40 had partial quotes and six had none. Manual choices,
additional product searches and personal conversions were excluded from these
counts. Results apply to this sample and the reviewed references at the time of
the test. Product pages can change.

### Six servings of crêpes

The [CuisineAZ recipe](https://www.cuisineaz.com/recettes/crepe-facile-78347.aspx)
was exercised with public prices from Prisma Kaari Kannelmäki on 2026-12-27.
The figures use the declared yield in the structured recipe. See the
[offline regression test](../../apps/server/src/modules/stores/v1/recipe-pricing.test.ts).

| Ingredient    | Product number                                                                                      | Pack | Usage in cents | Purchase in cents |
| ------------- | --------------------------------------------------------------------------------------------------- | ---- | -------------: | ----------------: |
| Flour         | [6415712000172](https://www.s-kaupat.fi/tuote/kotimaista-puolikarkea-vehnajauho-2-kg/6415712000172) | 2 kg |             15 |               119 |
| Milk          | [6415712506032](https://www.s-kaupat.fi/tuote/kotimaista-rasvaton-maito-1l/6415712506032)           | 1 l  |             43 |                85 |
| Eggs          | [6414893096523](https://www.s-kaupat.fi/tuote/kotimaista-580g-kananmuna-m10/6414893096523)          | 10   |             59 |               198 |
| Sugar         | [6414000020021](https://www.s-kaupat.fi/tuote/6414000020021)                                        | 1 kg |              8 |               169 |
| Vanilla sugar | [6414203406202](https://www.s-kaupat.fi/tuote/6414203406202)                                        | 40 g |             27 |               145 |
| Salt          | [5701027004129](https://www.s-kaupat.fi/tuote/5701027004129)                                        | 1 kg |              1 |               149 |
| Total         |                                                                                                     |      |            153 |               865 |

The seed estimates one packet of vanilla sugar at 7.5 g and one pinch of salt at
0.4 g. The cost engine uses a one-cent minimum for positive usage. At six servings,
the rounded per-person amount is EUR 0.26. The purchase amount assumes no stock at
home and excludes service fees. This is a quote, with no order placed.

### Device exercise

On an iPhone 17 Pro simulator a temporary loopback service supplied recipe data,
the bundled ingredient lookup and the real S-kaupat adapter. The app displayed
the six-price estimate, allowed excluding and reselecting a product, applied it
to the recipe and recalculated for changed servings. A separate shopping exercise
covered adding a second need to the same ingredient, check invalidation, marking
an item at home, a manual comma-decimal price, restarting the app and reopening
the persisted list. The local service was then unpaired and stopped.

## Remaining limits

- Some Finnish pages still score weak on text alone. Their JSON-LD is complete, so capture works.
- On some pages Readability drops the ingredient list. This matters only without JSON-LD.
- journaldesfemmes.fr publishes a total time shorter than preparation plus cooking. We keep it.
- A bare number in `recipeYield` cannot be told apart from a piece count.
- Source selection from listing pages limits generalization to other sites.

## Pages

Servings, ingredient lines and steps are the values in the final drafts.

| Language | URL                                                                                                                            | Servings   | Ingredients | Steps |
| -------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------- | ----------- | ----- |
| en       | <https://www.bbcgoodfood.com/recipes/pigs-in-blankets-cauliflower-cheese>                                                      | 8          | 12          | 4     |
| en       | <https://www.bbcgoodfood.com/recipes/marry-me-turkey-boursin-pasta>                                                            | 4          | 12          | 3     |
| en       | <https://www.budgetbytes.com/creamy-garlic-chicken/>                                                                           | 4          | 12          | 7     |
| en       | <https://www.budgetbytes.com/how-to-make-the-ultimate-veggie-sandwich/>                                                        | 1          | 15          | 3     |
| en       | <https://www.kingarthurbaking.com/recipes/northern-lights-iced-sugar-cookies-recipe>                                           | none       | 13          | 21    |
| en       | <https://www.kingarthurbaking.com/recipes/pecan-tassies-recipe>                                                                | none       | 10          | 16    |
| en       | <https://www.kingarthurbaking.com/recipes/mini-apple-pies-recipe>                                                              | none       | 9           | 20    |
| en       | <https://www.loveandlemons.com/shakshuka-recipe/>                                                                              | 4          | 14          | 3     |
| en       | <https://www.loveandlemons.com/lentil-soup/>                                                                                   | 4          | 17          | 3     |
| en       | <https://www.recipetineats.com/butter-chicken/>                                                                                | 3          | 17          | 7     |
| en       | <https://www.recipetineats.com/christmas-salad-mango-salad/>                                                                   | 8          | 21          | 11    |
| en       | <https://sallysbakingaddiction.com/speculoos-cookies/>                                                                         | none       | 13          | 10    |
| en       | <https://sallysbakingaddiction.com/apple-slab-pie-maple-icing/>                                                                | none       | 19          | 9     |
| fi       | <https://www.arla.fi/reseptit/lanttulaatikko/>                                                                                 | 8          | 12          | 5     |
| fi       | <https://www.arla.fi/reseptit/nyhtoportobellotacot/>                                                                           | 4          | 23          | 15    |
| fi       | <https://www.arla.fi/reseptit/juustoinen-sienipiirakka/>                                                                       | none       | 12          | 13    |
| fi       | <https://chocochili.net/2026/12/viiden-aineen-biscoff-suklaapiirakka/>                                                         | no JSON-LD | -           | -     |
| fi       | <https://chocochili.net/2026/11/seitankinkku/>                                                                                 | no JSON-LD | -           | -     |
| fi       | <https://chocochili.net/2026/10/kurpitsa-kidneypapupaistos/>                                                                   | no JSON-LD | -           | -     |
| fi       | <https://www.kinuskikissa.fi/kentakilainen-kahvikakku>                                                                         | 20         | 18          | 15    |
| fi       | <https://www.kinuskikissa.fi/smash-burger-tacos>                                                                               | 8          | 13          | 6     |
| fi       | <https://www.kinuskikissa.fi/red-velvet-kakku>                                                                                 | 14         | 9           | 13    |
| fi       | <https://www.kotikokki.net/reseptit/nayta/134541/Laatikko%20t%C3%A4hteist%C3%A4/>                                              | none       | 5           | 2     |
| fi       | <https://www.kotikokki.net/reseptit/nayta/803805/Rauhoittava%20vihre%C3%A4%20keitto/>                                          | none       | 10          | 3     |
| fi       | <https://www.kotikokki.net/reseptit/nayta/890464/Ameriikkalaistyylinen%20Frittikana/>                                          | none       | 14          | 8     |
| fi       | <https://www.soppa365.fi/reseptit/kasvis-juhli-ja-nauti/paahdetut-bataatit-ja-fetatahna>                                       | 8          | 11          | 4     |
| fi       | <https://www.soppa365.fi/reseptit/kala-juhli-ja-nauti/graavilohileivat-ja-paarynasalaatti>                                     | none       | 10          | 3     |
| fi       | <https://www.soppa365.fi/reseptit/kasvis-juhli-ja-nauti-vegaaninen/kokonainen-kukkakaali-uunissa>                              | 4          | 15          | 3     |
| fr       | <https://www.750g.com/confiture-de-tomates-vertes-r39607.htm>                                                                  | 4          | 4           | 4     |
| fr       | <https://www.750g.com/farce-pour-volaille-de-noel-r100316.htm>                                                                 | 4          | 11          | 10    |
| fr       | <https://www.750g.com/soupe-de-potimarron-r100333.htm>                                                                         | 4          | 9           | 3     |
| fr       | <https://chefsimon.com/gourmets/chef-simon/recettes/queue-de-langouste-pochee>                                                 | none       | 2           | 12    |
| fr       | <https://chefsimon.com/gourmets/chef-simon/recettes/roti-de-boeuf--3>                                                          | 6          | 8           | 8     |
| fr       | <https://chefsimon.com/gourmets/chef-simon/recettes/omelette-norvegienne--3>                                                   | 10         | 11          | 12    |
| fr       | <https://cuisine.journaldesfemmes.fr/recette/305309-buche-de-noel>                                                             | 8          | 10          | 6     |
| fr       | <https://cuisine.journaldesfemmes.fr/recette/314735-buche-de-noel-chocolat-et-creme-aux-marrons>                               | 8          | 9           | 6     |
| fr       | <https://cuisine.journaldesfemmes.fr/recette/314551-foie-gras-maison-la-meilleure-recette>                                     | 4          | 4           | 11    |
| fr       | <https://www.cuisineaz.com/recettes/crepe-facile-78347.aspx>                                                                   | 6          | 6           | 3     |
| fr       | <https://www.cuisineaz.com/recettes/gratin-dauphinois-simplissime-122377.aspx>                                                 | 6          | 8           | 4     |
| fr       | <https://www.cuisineaz.com/recettes/evasion-fraise-pistache-le-bavarois-revisite-vu-dans-le-meilleur-patissier-127315.aspx>    | 8          | 18          | 10    |
| fr       | <https://www.hervecuisine.com/recette/recette-tartine-avocat-oeuf-mollet/>                                                     | 4          | 9           | 4     |
| fr       | <https://www.hervecuisine.com/recette/tamago-sando-japonais-le-sandwich-aux-oeufs-ultra-cremeux/>                              | 2          | 8           | 5     |
| fr       | <https://www.hervecuisine.com/recette/panna-cotta-exotique/>                                                                   | 4          | 7           | 8     |
| fr       | <https://www.marmiton.org/recettes/recette_escargots-au-lard-grilles_21919.aspx>                                               | 4          | 9           | 6     |
| fr       | <https://www.marmiton.org/recettes/recette_homard-grille-aux-epices-fines-o_72720.aspx>                                        | 4          | 7           | 12    |
| fr       | <https://www.marmiton.org/recettes/recette_clafoutis-aux-tomates-cerises_16644.aspx>                                           | 6          | 7           | 2     |
| fr       | <https://www.ptitchef.com/recettes/accompagnement/salade-de-pommes-de-terre-souabe-fid-1617670>                                | 6          | 9           | 7     |
| fr       | <https://www.ptitchef.com/recettes/plat/spaghettoni-a-la-creme-de-courge-stracciatella-et-crumble-d-olives-noires-fid-1617392> | 3          | 11          | 9     |
| fr       | <https://www.ptitchef.com/recettes/dessert/pas-besoin-de-moule-pour-realiser-cette-buche-aux-fruits-rouges-fid-1605776>        | 8          | 9           | 9     |
| fr       | <https://www.ricardocuisine.com/recettes/5110-truite-fumee-au-mesquite>                                                        | 6          | 4           | 4     |
