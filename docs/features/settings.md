# Settings

Open **Réglages** from the library. Shopping and recipe costs also have a direct
link to **Mon magasin**. The store picker uses a full screen and confirms the
choice before changing the active store.

## Store selection

- Search by branch name, town or postcode, or choose a chain. Narrow large
  result sets with a more specific query. The [S-kaupat directory](https://www.s-kaupat.fi/myymalat)
  supplies the first 24 matches and the total. The server caches directory
  results for an hour and locations for a day.
- Opening a result fetches the exact branch by its public id and slug. The map
  centers on its published coordinates. The client requests visible tiles from
  [OpenStreetMap](https://www.openstreetmap.org/copyright) with local caching.
  No device location permission is required. The store remains selectable when
  its coordinates or tiles are unavailable. The external map button sends the
  store position or address to the selected platform's mapping service.
- **Ajouter un autre magasin** creates a local store from a name and optional
  address. Use the address to distinguish branches of the same chain. Such
  stores accept manually entered euro prices only.
- Changing stores retains source quantities and pantry marks, clears purchase
  checks and restores that branch's saved prices and conversions. A fresh
  branch starts without prices. Use **Estimer avec S-kaupat** to review offers.
  See [shopping and recipe costs](shopping.md) for calculation and API details.
- A store can be selected again from **Mes magasins**. To return to the
  original reference prices, open the active store. Forgetting an inactive
  store removes its local quotes after confirmation. Erasing prices from
  settings affects the active selection and clears purchase checks.

## Preferences and storage

| Setting | Default | Effect |
| --- | --- | --- |
| Portions | Recipe yield | Choose 1–24 people. An explicit adjustment or resumed session takes priority. Unknown yields remain unscaled. |
| Optional ingredients | Excluded | Controls the recipe cost preview and the initial shopping choice. Existing list entries keep their quantities. |
| Keep screen awake | On | Applies while cooking. |
| Theme | System | Follows the OS or uses a fixed light or dark theme. |
| Library | Grid | Shares the layout control with the library. Existing list preferences carry over. |
| Haptics | On | Controls interaction feedback on native devices. |
| Recipe search history | On | Disabling it clears previous searches with confirmation and prevents new entries. |

The device stores these preferences in `preferences.v1`. Resetting them leaves
recipes, shopping data and pairing intact. The server group shows connection
status, lets the user retry, change servers or disconnect, and keeps the existing
unpair confirmation.

The shopping snapshot remains under `shopping.v1.<instanceId>`. Older snapshots
open in reference mode with their saved offers. The active prices, store and
inactive price sets are written together. A branch key combines provider and
store id. Chain and display name are presentation data. These selections stay on
the device and do not synchronize across installations.
