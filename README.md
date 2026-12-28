# Forkcast

**Your recipes, on your own server.** Save a recipe, find something to cook with what
you have, and turn a few dishes into one shopping list.

[Run locally](#run-locally) · [Self-hosting](docs/self-hosting.md) · [Optional AI](docs/ai.md) · [Documentation](docs/README.md) · [Contributing](CONTRIBUTING.md)

Forkcast is an early, single-user cookbook with a French interface. Docker serves
the web app and API together. The same Expo codebase also targets iOS and Android.

## What you can do

- **Keep a cookbook.** Write your own recipe or import a page with structured
  recipe data. Review the draft, adjust servings and follow the steps while cooking.
- **Cook from the fridge.** Enter the ingredients you have, mark what to use first
  and find matches in your library. A vision model can suggest a list from a photo.
- **Shop for several recipes.** Combine quantities, mark food already at home and
  see both the cost of the amount used and the price of whole packs. Use manual
  prices or choose a specific S-kaupat store in Finland.
- **Choose what leaves your server.** Model calls are off on a new install.
  Opt into text extraction, photos, dictation and supported video imports by
  configuring [providers](docs/ai.md). Link imports contact the source website.
  Retailer lookups and map tiles use external services.

Weekly planning and recommendations that learn your tastes are on the
[roadmap](PRODUCT.md). Each instance has one owner who can pair multiple devices.

## Run locally

You need Git, Docker with Compose v2 supporting `--wait`, a POSIX shell and OpenSSL.
The first run builds from source. You can start without Node or any AI account.

```sh
git clone https://github.com/RedBoardDev/forkcast.git
cd forkcast
./forkcast up
./forkcast pair
```

Open [localhost:8080](http://localhost:8080) on the Docker host. Enter the
single-use code within five minutes and confirm the server. Try adding a recipe
by hand. Generate a fresh code for each additional browser or phone.

The default address is local to this machine. For another device, follow
[Connect a phone](docs/self-hosting.md#connect-a-phone). Keep the generated
`deploy/.env` private and [back up](docs/self-hosting.md#back-up-and-update) before updating.

| Command             | What it does                                                        |
| ------------------- | ------------------------------------------------------------------- |
| `./forkcast up`     | Create missing configuration, build, migrate and wait for readiness |
| `./forkcast pair`   | Issue a temporary code and app link                                 |
| `./forkcast status` | Show service state including the one-time migration                 |
| `./forkcast backup` | Save the database and media under `deploy/data/backups/`            |
| `./forkcast stop`   | Stop the stack and keep its volumes                                 |

**Upgrading an existing instance?** Review the [configuration notes](docs/ai.md#upgrading).
Forkcast ignores previous spending settings. Manage quotas and billing with your provider.

## Build with us

Read [Contributing](CONTRIBUTING.md) to set up a development environment,
[explore the codebase](docs/README.md#codebase) or
[add a capture source](docs/architecture/capture-sources.md).
Forkcast is licensed under [AGPL-3.0-only](LICENSE).
