# Contributing to Forkcast

Forkcast is built around one person running their own cookbook. Preserve a useful
installation without an AI account. In an issue or pull request, describe the
recipe, device or hosting problem you are solving and how to reproduce it with
public or synthetic data.

For a running instance, follow [Self-hosting](docs/self-hosting.md). The steps
below are for changing source code.

## Set up the workspace

Use the Node version in [.node-version](.node-version) and the pnpm version in
[package.json](package.json). Install FFmpeg with both `ffmpeg` and `ffprobe` on
your `PATH` for the server tests. They generate a short video and check the
extracted audio and frames. Docker is needed for the full stack. Native builds
also need their platform toolchain.

```sh
pnpm install --frozen-lockfile
pnpm --filter @forkcast/server generate
```

Generation creates the local Prisma client without connecting to a database.
Installation configures the repository's [Git hooks](.githooks/). Install
[Gitleaks](https://github.com/gitleaks/gitleaks) for the pre-commit check.

## Find the right boundary

- Start with the [codebase map](docs/README.md#codebase) and the relevant
  [feature notes](docs/features/). Use English for code and documentation.
- Define HTTP contracts once in [core](packages/core/src/contracts/). Declare
  authentication explicitly. Keep device, database and provider SDKs in the apps.
- For imports, follow the [capture source guide](docs/architecture/capture-sources.md).
  Use recorded public fixtures or synthetic inputs and mock external provider calls.
- Use [development databases](deploy/compose.dev.yaml) for stateful work.
  Keep them separate from a real cookbook. Use forward migrations for schema changes.

## Check a change

Run the checks for the package and behavior you changed. For example, when
working on provider configuration, run these from the repository root.

```sh
pnpm --filter @forkcast/server typecheck
pnpm --filter @forkcast/server test src/infra/config/env.test.ts
```

The pre-push hook runs `pnpm check` (Biome, type checking, Knip and unit tests).
Run `pnpm run knip` to check the full workspace and the production entry points
separately. This catches code reachable only from tests. Keep fixture helpers
with their tests and declare new entry points in [knip.ts](knip.ts) only when
the tool cannot discover them.

CI also checks migrations and integration
tests on a fresh PostgreSQL instance and starts the Docker stack without API keys.
Describe the checks you ran, the result and anything left unverified.

## Keep personal data private

Remove tokens, pairing links, private URLs, photos, receipts and identifying
details from examples and bug reports. Keep private corpora and research out of
commits. Use a short synthetic recipe to demonstrate a bug.

For changes to an installation step, model preset or product behavior, update
the corresponding [guide](docs/README.md). Contributions use the project's
[AGPL-3.0-only license](LICENSE).
