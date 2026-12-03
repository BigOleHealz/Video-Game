#!/bin/bash
# Load test on Render's starter limits: the game server in a 0.5 CPU / 512 MB container (as production runs it, with the
# director in perf/render-load.ts placing players on the heavy work), BOTS socket players from this machine.
#
#   packages/server/perf/render-load.sh [bots=3] [seconds=720]
#   ASSETS=0 ...     # bots skip downloading the built client (needs `pnpm assets` and the client build otherwise)
#   CHURN=30 ...     # every bot leaves and rejoins every 30 s (a leak check)
#
# Writes the server's per-10 s JSON lines, docker stats and the bots' log to perf-results/render-load/.
set -eu
bots=${1:-3}; secs=${2:-720}
root=$(cd "$(dirname "$0")/../../.." && pwd)
out=$root/perf-results/render-load; mkdir -p "$out" "$out/bundle"
cd "$root/packages/server"
npx esbuild perf/render-load.ts --bundle --platform=node --format=esm --target=node22 --external:bufferutil --external:utf-8-validate \
  "--banner:js=import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" --outfile="$out/bundle/render-load.mjs" --log-level=error
docker rm -f game-load >/dev/null 2>&1 || true
docker run -d --name game-load --cpus=0.5 --memory=512m --memory-swap=512m --network host -e NODE_ENV=production -e STATIC_DIR=/app/public \
  -v "$out/bundle":/app/rl:ro -v "$root/packages/client/dist":/app/public:ro -w /app --user node node:22-slim node rl/render-load.mjs >/dev/null
curl -s --retry 90 --retry-all-errors --retry-delay 1 http://127.0.0.1:8787/healthz -o /dev/null
( while docker inspect game-load >/dev/null 2>&1; do docker stats --no-stream --format '{{.CPUPerc}} {{.MemUsage}}' game-load 2>/dev/null | sed "s/^/$(date +%s) /"; sleep 4; done ) > "$out/docker-stats.log" &
stats=$!
BOTS=$bots SECONDS=$secs ASSETS=${ASSETS:-1} CHURN=${CHURN:-0} node --import tsx perf/render-load-bots.ts > "$out/bots.log" 2>&1
docker logs game-load > "$out/server.log" 2>&1
docker inspect -f 'oom={{.State.OOMKilled}} running={{.State.Running}}' game-load | tee "$out/state.txt"
kill $stats; docker rm -f game-load >/dev/null
