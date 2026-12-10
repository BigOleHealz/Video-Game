# One image for Render (0.5 CPU / 512 MB): the bundled game server, which also serves
# the built client and models. The build stage needs the asset pipeline; the final
# image holds only the server bundle and the static files.
FROM node:22-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/server/package.json packages/server/
COPY packages/client/package.json packages/client/
COPY tools/assets/package.json tools/assets/
RUN pnpm install --frozen-lockfile
COPY packages packages
COPY tools tools
COPY assets assets
RUN pnpm assets && pnpm --filter @game/client build && pnpm --filter @game/server build

FROM node:22-slim
WORKDIR /app
# MALLOC_TRIM_THRESHOLD_: glibc hands freed memory back to the system past 128 KB instead of keeping it. V8's compiles
# of Rapier's WebAssembly free about 180 MB of scratch each start; kept, it took start-up to the 512 MB limit (2026-12-10).
ENV NODE_ENV=production STATIC_DIR=/app/public MALLOC_TRIM_THRESHOLD_=131072
COPY --from=build /app/packages/server/dist/server.mjs ./server.mjs
COPY --from=build /app/packages/client/dist ./public
USER node
EXPOSE 8787
# One V8 helper thread: the plan has half a CPU, and the default pool (one per host core) only queued GC and compile
# threads behind its quota (start-up 2026-12-10: peak 364 MB against 382, and quicker).
CMD ["node", "--v8-pool-size=1", "server.mjs"]
