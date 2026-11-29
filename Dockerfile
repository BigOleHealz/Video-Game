# Game server image for Render (0.5 CPU / 512 MB). The client and assets ship
# separately as a static site, so this image holds only the bundled server.
FROM node:22-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/server/package.json packages/server/
RUN pnpm install --frozen-lockfile --filter @game/server...
COPY packages/shared packages/shared
COPY packages/server packages/server
RUN pnpm --filter @game/server build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/packages/server/dist/server.mjs ./server.mjs
USER node
EXPOSE 8787
CMD ["node", "server.mjs"]
