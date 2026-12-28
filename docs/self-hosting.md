# Self-hosting Forkcast

[Quick start](../README.md#run-locally) · [Connect a phone](#connect-a-phone) · [Back up](#back-up-and-update) · [Restore](#restore-on-a-new-instance) · [AI and speech](ai.md)

Forkcast serves a single owner's cookbook. One Compose project runs PostgreSQL,
a one-time migration and a server with the web client and import workers.
There is no registration flow or hosted account.

## First start

From a checkout, use a POSIX shell with Docker, Compose v2 with `--wait` and
OpenSSL. The first build needs internet access to fetch images and packages.

```sh
./forkcast up
./forkcast pair
```

Open [the web app](http://localhost:8080) on the same machine. The browser
prefills its own origin. Enter the code, check the displayed host and confirm.
The code expires in five minutes and works once. The app link printed next to
it grants the same access. Keep both out of logs, screenshots and issues.

On first start, the setup script creates a private `deploy/.env` with a random
database password, a server key and both AI selectors set to `off`. It refuses
to overwrite an existing file. The build exports the web app, creates the
server and migration images locally and runs pending migrations, catalog
updates and search indexing before starting the server. An exited `migrate`
container with code 0 is normal. PostgreSQL has no published host port.

If you prefer plain Compose, the equivalent first installation from the
repository root is below. Choose this path or the helper.

```sh
cd deploy
./scripts/init-env.sh http://localhost:8080
docker compose up --build --wait
docker compose exec -T forkcast forkcast pair
```

## Connect a phone

`localhost` on a phone refers to the phone. For a server on another machine,
give the instance an HTTPS address that the phone can reach.

1. Run a trusted HTTPS reverse proxy on the Docker host. Forward the whole
   origin, including `/v1/`, to `http://127.0.0.1:8080`. Use a dedicated hostname
   with the app at the root. Allow the request sizes you plan to upload.
2. Set `FORKCAST_PUBLIC_URL` in `deploy/.env` to that HTTPS origin. Keep the
   default loopback binding when the proxy is on the host. Run `./forkcast up`.
3. Run `./forkcast pair`. Open the HTTPS address in the phone's browser and
   enter the code. If the native app is already installed, you can open the
   printed `forkcast://` link there instead.

A browser and a phone each claim a device token. The web client prefers
session storage and can fall back to local storage or memory. A new tab or
a cleared session may require a new code. Unpair on a shared device. Closing
a tab does not revoke a token at the server.

To review devices or revoke a lost one, run the following from the repository
root. Replace `DEVICE_ID` with the relevant entry before revoking.

```sh
docker compose -f deploy/compose.yaml exec forkcast forkcast devices list
docker compose -f deploy/compose.yaml exec forkcast forkcast devices revoke DEVICE_ID
```

## Configuration

See [the example](../deploy/.env.example) for supported settings. Edit the
private `deploy/.env` and run `./forkcast up` to apply changes. Shell environment
variables take precedence over the file. Do not paste resolved Compose output
into a bug report. It may contain credentials.

| Setting | Meaning |
| --- | --- |
| `FORKCAST_PUBLIC_URL` | Origin shown to clients and embedded in pairing links. Changing this does not change the listening address. |
| `FORKCAST_BIND`, `FORKCAST_PORT` | Host binding, initially `127.0.0.1:8080`. Keep the public URL in sync if you use a different port directly. |
| `FORKCAST_INSTANCE_NAME` | Friendly name shown during pairing |
| `FORKCAST_TRUST_PROXY` | Defaults to `false`. Enable only when a trusted proxy controls every incoming request and replaces forwarded headers. |
| `FORKCAST_MAX_UPLOAD_MB` | Server upload limit, initially 200. Individual operations, proxies and providers may impose lower limits. |
| `FORKCAST_AI_PROVIDER`, `FORKCAST_ASR_PROVIDER` | Select recipe and speech providers separately. See [AI and speech](ai.md) before enabling either. |

Keep `POSTGRES_PASSWORD` stable. Changing it in the file after the initial
database creation does not change the database role's password. Losing the
file can prevent a restart. Keep an encrypted copy separate from the server.

## Back up and update

Postgres uses the `postgres-data` volume. Recipe media lives in `media_data`.
Keep the Compose project name stable across updates. A different project
name creates a separate set of volumes. Avoid commands that delete volumes.

1. Let imports finish. Pause edits, uploads and cleanup while copying data.
2. Run `./forkcast backup` while the stack is running. It creates a new private
   directory in `deploy/data/backups/` and checks both archive listings.
3. Copy the completed directory and a separate protected copy of `deploy/.env`
   to another disk or host. The dump includes private recipes and device records.
4. Record the current revision. Review the [upgrade notes](ai.md#upgrading),
   check out the desired revision and run `./forkcast up`. Check
   `./forkcast status` and open a saved recipe.

The helper writes `database.dump`, then `media.tar.gz`, followed by a
`complete` marker on success. These are separate snapshots. A listing check
does not verify a full recovery. Test a restore periodically. The helper does
not schedule backups, delete old copies or back up browser and phone data such
as local shopping selections. There is no automatic backup before migrations.

## Restore on a new instance

Use an **empty, isolated** Compose project and a matching source revision.
Keep the original instance and volumes intact. On the recovery host, use a
fresh checkout, restore the protected configuration to `deploy/.env` with
owner-only permissions and ensure the port is free. Do this **before** the
first `./forkcast up`. The app must not initialize tables before the restore.

Run from the fresh checkout. Set `archive` to the absolute path of a completed
backup. Keep the same project name for subsequent commands in this checkout.

```sh
set -eu
archive=/path/to/completed-backup
test -f "$archive/complete"
export COMPOSE_PROJECT_NAME=forkcast-recovery
cd deploy
docker compose up -d --wait postgres
docker compose exec -T postgres pg_restore -U forkcast -d forkcast \
  --no-owner --no-acl --exit-on-error < "$archive/database.dump"
docker compose build forkcast
docker compose run --rm --no-deps -T forkcast \
  tar -C /app/data/media -xzf - < "$archive/media.tar.gz"
cd ..
./forkcast up
./forkcast status
```

Use a new pairing code to check recipes and attached media. Review restored
devices before allowing access. The dump contains device state as of the
backup, including any device revoked since then. If a restore fails, diagnose
it and repeat on fresh volumes. Keep the known-good backup unchanged.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Startup stops at configuration | Compare setting **names** with [the example](../deploy/.env.example). Both provider selectors are required, even when set to `off`. |
| A port is in use | Change the host port and public URL together, then run `./forkcast up`. |
| A phone cannot pair | Check HTTPS, the hostname and the proxy. Use a fresh code on the intended server. |
| No camera or voice import | Check [server capabilities](ai.md#what-the-app-shows), browser permissions and HTTPS. |
| The app cannot start after an update | Check `./forkcast status` and the migration logs locally. Keep credentials and personal data out of reports. |

For a local readiness check, use `curl -fsS http://127.0.0.1:8080/health/ready`
with the configured host port. To stop the stack without removing data, run
`./forkcast stop`.
