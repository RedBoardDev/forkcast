# syntax=docker/dockerfile:1
# Build from the repository root: docker build -f apps/server/Dockerfile .
ARG NODE_VERSION=26.14.0

FROM node:${NODE_VERSION}-alpine AS base
RUN apk add --no-cache openssl \
 && npm install --global pnpm@12.21.0
WORKDIR /repo
ENV CI=true

FROM base AS manifests
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY patches patches
COPY apps/server/package.json apps/server/
COPY apps/client/package.json apps/client/
COPY packages/core/package.json packages/core/
COPY tooling/guards/package.json tooling/guards/
FROM manifests AS web
ENV EXPO_NO_TELEMETRY=1 EXPO_NO_DOTENV=1
RUN pnpm install --frozen-lockfile --filter @forkcast/client...
COPY tooling/tsconfig tooling/tsconfig
COPY packages/core packages/core
COPY apps/client apps/client
RUN pnpm --filter @forkcast/client exec expo export --platform web --max-workers 2 --output-dir /web

FROM manifests AS deps
RUN pnpm install --frozen-lockfile --filter @forkcast/server...

FROM deps AS build
COPY tooling/tsconfig tooling/tsconfig
COPY packages/core packages/core
COPY apps/server apps/server
RUN pnpm --filter @forkcast/server generate \
 && pnpm --filter @forkcast/server build

FROM build AS prod-deps
RUN pnpm --filter @forkcast/server deploy --prod /out

FROM build AS migrator
RUN apk add --no-cache postgresql18-client
WORKDIR /repo/apps/server
USER node
CMD ["sh", "-ec", "./node_modules/.bin/prisma migrate deploy --config database/prisma.config.ts && node dist/cli.mjs catalog seed --if-pending && exec node dist/cli.mjs search reindex --if-pending"]

FROM node:${NODE_VERSION}-alpine AS runtime
RUN apk add --no-cache tini ffmpeg
ARG GIT_SHA=unknown
ENV NODE_ENV=production \
    GIT_SHA=${GIT_SHA} \
    FORKCAST_MEDIA_DIR=/app/data/media
WORKDIR /app
COPY --from=prod-deps /out/node_modules ./node_modules
COPY --from=build /repo/apps/server/dist ./dist
COPY --from=build /repo/apps/server/database/seed ./database/seed
COPY --from=web /web ./web
RUN mkdir -p /app/data/media \
 && chown -R node:node /app/data \
 && printf '#!/bin/sh\nexec node /app/dist/cli.mjs "$@"\n' > /usr/local/bin/forkcast \
 && chmod 755 /usr/local/bin/forkcast
USER node
RUN test -s web/index.html \
 && test -w "$FORKCAST_MEDIA_DIR" \
 && node --check dist/server.mjs \
 && forkcast --help \
 && ffmpeg -version \
 && ffprobe -version \
 && node --input-type=module -e 'import sharp from "sharp"; await sharp({create:{width:1,height:1,channels:3,background:"red"}}).jpeg().toBuffer()'
EXPOSE 8080
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "dist/server.mjs"]
