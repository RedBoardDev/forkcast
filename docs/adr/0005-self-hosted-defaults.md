# 0005. Make the first instance usable without provider accounts

Implemented on 2026-12-28. This revises the cloud default in PRODUCT §5,
the owner session proposal in D3 and the provider and deployment proposals
in D17 and D26.

## Context

Each owner operates a separate cookbook with independent providers.
Only the provider knows the account's plan and current quota. Manual entry
and structured imports should work before the owner selects a provider.
A separate web sign-in duplicates the existing pairing flow.

## Decision

Ship the web export in the runtime image. The browser uses the current
origin and claims a revocable device token with a single-use CLI code.
Keep code issuance and revocation of other devices in the CLI.

Generate explicit `off` selectors for recipe AI and speech. Validate required
keys when services are enabled. Publish capabilities so clients can adapt.
Keep quotas, API prices and billing at the provider. Adapters return the
extracted recipe, transcript or fridge contents directly.

## Consequences

The first run needs no provider credential. A browser session may require a
fresh code after closing a tab. Browser storage is accessible to scripts on
the app origin, so serve the app on its own origin and restrict script sources.

Owners control model access through the two selectors and their provider
accounts. Earlier spending settings are ignored. The retired database table
remains compatible with the previous server image and is excluded from the
generated Prisma client. The upgrade performs no deletion of historical data.
See [AI and speech](../ai.md#upgrading) and the [operations guide](../self-hosting.md).
