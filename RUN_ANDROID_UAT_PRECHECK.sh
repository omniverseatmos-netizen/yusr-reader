#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
ACTIVE="$ROOT/02_DEVELOPMENT/ACTIVE/YUSR_ENGINE_CONTEXT"
INT="$ACTIVE/03_RC3_2_1_INTEGRATED_STAGING"
MOCK="$ACTIVE/04_RC3_1_4_MOCK_REFERENCE"
PROVIDER="$ROOT/02_DEVELOPMENT/ACTIVE/05_PROVIDER_DIAGNOSTICS"
V10="$ROOT/01_PRODUCTION_BASELINE_v10.8/02_HOST"
V109="$ROOT/01_READER_10.9/02_HOST"
EXPECTED='fa8ab5ced16ec7e20f404403f751da54ff5858ca69e0e0ff3d6a4e65a5741a11'
EXPECTED_109='ea24dd805addd6a3fe67e0bac3f26cd574262dea8f74d4d6e1c6147ee3ec1539'
ACTUAL="$(sha256sum "$V10/index.html" | awk '{print $1}')"
[[ "$ACTUAL" == "$EXPECTED" ]]
echo 'PASS v10.8 frozen index SHA-256'
node "$V10/test-v10_8.mjs" "$V10/index.html"
ACTUAL_109="$(sha256sum "$V109/index.html" | awk '{print $1}')"
[[ "$ACTUAL_109" == "$EXPECTED_109" ]]
echo 'PASS v10.9 reader index SHA-256'
node "$V109/test-v10_9.mjs" "$V109/index.html"
bash "$MOCK/run_mock_qa.sh"
bash "$INT/run_integrated_qa.sh"
node --test "$PROVIDER/test-provider-client.mjs" "$PROVIDER/test-agent-gates.mjs"
node "$ROOT/tests/test-tour.mjs"
node "$ROOT/tests/test-videos.mjs"
echo 'PASS Android UAT precheck — all synthetic/local checks completed.'
echo 'LIMIT: this script does not run Chrome on Android, call Google, or synthesize live TTS.'
