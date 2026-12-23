#!/usr/bin/env bash
# Run from the root. Discard ambient provider, database and queue configuration.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
# The independent renderer is only a CI dependency. Studio itself runs Node
# and its pinned Chromium. Do not install software on developer machines.
mode=${1:-journey}
[[ "$mode" =~ ^(journey|chromium|webkit)$ ]] || exit 2
if [[ $mode == journey && ${GITHUB_ACTIONS:-} == true && ${RUNNER_OS:-} == Linux ]]; then
  sudo apt-get -o Acquire::Retries=3 update -qq
  sudo apt-get -o Acquire::Retries=3 install -y --no-install-recommends libreoffice-impress poppler-utils fontconfig woff2 ffmpeg
fi
exec env -i JOURNEY_MODE="$mode" PATH="$PATH" HOME="$HOME" CI="${CI:-}" RUNNER_TEMP="${RUNNER_TEMP:-}" \
  DOCKER_CONFIG="${DOCKER_CONFIG:-$HOME/.docker}" DOCKER_HOST="${DOCKER_HOST:-unix:///var/run/docker.sock}" \
  bash -seu -o pipefail <<'JOURNEY'
[[ $DOCKER_HOST == unix://* ]] || { echo "Local Docker socket required" >&2; exit 1; }
if [[ "$JOURNEY_MODE" == journey ]]; then
(cd apps/studio && node --import tsx ../../scripts/journey/expired-session.mjs)
(cd apps/studio && node --import tsx --test scripts/journey-source-history.test.tsx scripts/journey-acquisition-draft.test.tsx ../../scripts/journey/study-photos.test.mjs src/lib/study-agent/turn-exits.test.ts ../../scripts/journey/study-context.test.mjs)
# verify discovers the files, but these cases need the installed browser.
(
  cd apps/studio
  browser_tests=()
  while IFS= read -r -d '' file; do browser_tests+=("$file"); done < <(
    git grep -lz NOISIA_STUDY_BROWSER -- 'src/*.test.ts' 'src/*.test.tsx'
  )
  (( ${#browser_tests[@]} > 0 )) || { echo "No Studio browser tests found" >&2; exit 1; }
  NOISIA_STUDY_BROWSER=1 node --import tsx --test "${browser_tests[@]}"
)
node --test scripts/journey/kfc-v10.test.mjs
node --import tsx --test scripts/journey/pptx-capture.test.mjs
node --test scripts/journey/continuous.test.mjs scripts/journey/privacy.test.mjs scripts/journey/acceptance/*.test.mjs
fi
if [[ "$(uname -s)" == Darwin ]]; then export PLAYWRIGHT_BROWSERS_PATH="$HOME/Library/Caches/ms-playwright"; fi
mkdir -p .data
scratch=$(mktemp -d "$PWD/.data/test-studio-XXXXXXXX")
pg="" redis=""
cleanup() {
  [[ -z "$pg" ]] || docker stop --time 3 "$pg" >/dev/null || true
  [[ -z "$redis" ]] || docker stop --time 3 "$redis" >/dev/null || true
  node -e 'require("node:fs").rmSync(process.argv[1],{recursive:true})' "$scratch"
}
trap cleanup EXIT
if [[ "$JOURNEY_MODE" == journey ]]; then
  node --import tsx scripts/journey/clip.mjs "$scratch"
  if [[ "$(uname -s)" == Linux ]]; then
    mkdir -p "$scratch/fonts" "$scratch/font-cache"
    cp apps/studio/public/fonts/GoogleSans-*.woff2 "$scratch/fonts/"
    for font in "$scratch"/fonts/*.woff2; do woff2_decompress "$font"; done
    export FONTCONFIG_FILE="$scratch/fonts.conf"
    printf '<fontconfig><dir>%s/fonts</dir><cachedir>%s/font-cache</cachedir><include>/etc/fonts/fonts.conf</include></fontconfig>\n' "$scratch" "$scratch" >"$FONTCONFIG_FILE"
    fc-match --format '%{family}' 'Google Sans' | grep -q 'Google Sans'
  fi
fi
pg=$(docker run --rm --label noisia.journey=disposable -d -p 127.0.0.1::5432 -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=journey_ci \
  mirror.gcr.io/pgvector/pgvector@sha256:5b07d56d9dff59b4dcfa6bb385f1870c9c4a2f30389bab4444e8d361e0739061)
if ! docker image inspect redis:7.4.2 >/dev/null 2>&1; then
  docker pull redis:7.4.2 || docker pull mirror.gcr.io/library/redis:7.4.2
fi
redis_image=redis:7.4.2
docker image inspect "$redis_image" >/dev/null 2>&1 || redis_image=mirror.gcr.io/library/redis:7.4.2
redis=$(docker run --rm --label noisia.journey=disposable -d -p 127.0.0.1::6379 "$redis_image" redis-server --save '' --appendonly no)
dbhost=$(docker port "$pg" 5432/tcp)
queuehost=$(docker port "$redis" 6379/tcp)
[[ "$dbhost" =~ ^127\.0\.0\.1:[0-9]+$ && "$queuehost" =~ ^127\.0\.0\.1:[0-9]+$ ]]
for i in {1..60}; do
  if docker exec "$pg" pg_isready -h 127.0.0.1 -U postgres -d journey_ci >/dev/null; then break; fi
  sleep 1
done
docker exec "$pg" psql -U postgres -d journey_ci -Atc 'show server_version_num' | grep -q '^17'
# Chromium and the disposable PostgreSQL service are both available here.
# Keep the style suite's scratch schema out of the migrated journey database.
if [[ "$JOURNEY_MODE" == journey ]]; then
docker exec "$pg" createdb -U postgres style_throwaway
(
  cd apps/studio
  suite=$(node --input-type=module -e 'import {studioTests} from "./scripts/test-studio.mjs"; console.log(studioTests().browserPostgres.join("\n"))')
  while IFS= read -r file; do
    NOISIA_STYLE_THROWAWAY_PORT="${dbhost##*:}" node --import tsx --test --test-reporter=tap "$file" |
      tee "$scratch/style.tap"
    grep -Eq '^# tests [1-9][0-9]*$' "$scratch/style.tap"
    grep -qx '# skipped 0' "$scratch/style.tap"
  done <<<"$suite"
)
fi
export DATABASE_URL="postgresql://postgres@$dbhost/journey_ci" DATABASE_SSL=false REDIS_URL="redis://$queuehost"
# The smoke command loads dotenv relative to cwd. Run outside the developer's Studio tree.
(
  mkdir -p "$scratch/isolated/db"
  cd "$scratch/isolated/db"
  NOISIA_DB_SMOKE_RESET_SCHEMA=true NOISIA_DB_SMOKE_EMULATE_SUPABASE_ROLES=true \
    "$OLDPWD/infrastructure/db/node_modules/.bin/tsx" "$OLDPWD/infrastructure/db/scripts/smoke-migrations.ts"
)
# Concurrent provider setup needs committed synthetic fixtures. Isolate them from the browser journey.
docker exec "$pg" createdb -U postgres -T journey_ci providers_ci
(cd apps/studio && node --require ../../scripts/journey/offline.cjs --import tsx --test --test-concurrency=1 scripts/journey-providers.mjs scripts/journey-brief.mjs)
NOISIA_AGENT_TOOLS_ENABLED=true node --require ./scripts/journey/offline.cjs --import tsx scripts/journey/run.mjs "$scratch"
JOURNEY
