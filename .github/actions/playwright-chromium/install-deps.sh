#!/usr/bin/env bash
# Playwright's system packages for Chromium (fonts, mostly: the runner image already has Chrome's libraries).
# A slow or unreachable Ubuntu mirror used to fail whole e2e and perf jobs here. Retry each download, then try
# other mirrors, and if all of them fail go on as long as Chromium launches.
set -uo pipefail

# Let apt itself retry dropped or slow downloads before giving up on an attempt.
printf 'Acquire::Retries "5";\nAcquire::http::Timeout "30";\nAcquire::https::Timeout "30";\n' | sudo tee /etc/apt/apt.conf.d/80-ci-retries >/dev/null

sources=/etc/apt/sources.list.d/ubuntu.sources
[ -f "$sources" ] || sources=/etc/apt/sources.list

# Points every Ubuntu archive and security source at one mirror.
use_mirror() {
  sudo sed -i -E "s#https?://[a-z.]*(archive|security)\.ubuntu\.com/ubuntu/?#$1#g; s#https?://mirrors\.edge\.kernel\.org/ubuntu/?#$1#g" "$sources"
}

attempt=0
for mirror in default http://archive.ubuntu.com/ubuntu/ https://mirrors.edge.kernel.org/ubuntu/; do
  attempt=$((attempt + 1))
  if [ "$mirror" != default ]; then
    echo "::warning::apt mirror failed; trying $mirror"
    use_mirror "$mirror"
  fi
  if pnpm exec playwright install-deps chromium; then
    exit 0
  fi
  sleep $((attempt * 10))
done

# Every mirror failed. Chromium still runs without Playwright's extra fonts; only stop if it can't launch at all.
if pnpm exec node -e "require('@playwright/test').chromium.launch().then((b) => b.close()).catch((e) => { console.error(e); process.exit(1); })"; then
  echo "::warning::couldn't install Playwright's system packages from any mirror; Chromium launches without them, so the job goes on"
  exit 0
fi
echo "::error::couldn't install Playwright's system packages, and Chromium doesn't launch without them"
exit 1
