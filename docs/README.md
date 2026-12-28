# Forkcast documentation

[Project overview](../README.md) · [Contributing](../CONTRIBUTING.md) · [Product direction](../PRODUCT.md)

## Run an instance

| I want to… | Start here |
| --- | --- |
| Run my first server and connect a phone | [Self-hosting](self-hosting.md) |
| Keep a copy and recover on a new host | [Backup and restore](self-hosting.md#back-up-and-update) |
| Choose models or keep AI off | [AI and speech](ai.md) |
| Select the right shop | [Settings and store selection](features/settings.md) |
| Find recipes for food I have | [Fridge search](features/fridge-search.md) |
| Understand matches, units and price estimates | [Ingredients](features/ingredients.md) and [Shopping](features/shopping.md) |

## Codebase

| Path | Responsibility |
| --- | --- |
| [apps/client](../apps/client) | Expo Router screens and device storage for web, iOS and Android |
| [apps/server](../apps/server) | Fastify API, PostgreSQL jobs, import and store adapters, migrations and CLI |
| [packages/core](../packages/core) | Shared contracts, domain rules and capture types |
| [deploy](../deploy) | Runtime Compose stack, separate development databases and setup script |
| [tooling](../tooling) | TypeScript presets and architecture checks |

The [architecture](architecture/ARCHITECTURE.md) includes design proposals and a
[decision log](architecture/ARCHITECTURE.md#16-decisions-log-and-open-decisions).
For the currently shipped installation, use the guides above and the
[Compose file](../deploy/compose.yaml). The [product brief](../PRODUCT.md)
describes the longer-term goals.

- [Capture sources](architecture/capture-sources.md) explains how to add a connector.
- [Decision records](adr/) explain changes in direction, including
  [self-hosted defaults](adr/0005-self-hosted-defaults.md).
- [Shared contracts](../packages/core/src/contracts/) define the HTTP API used by both apps.
