#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
node tests/security-smoke.cjs
node tests/custom-prompts-storage-safety.mjs
node tests/custom-prompts-race.mjs
node tests/queue-scope-simulation.mjs
node tests/composer-safety-simulation.mjs
node tests/schedule-manager-ui-simulation.mjs
