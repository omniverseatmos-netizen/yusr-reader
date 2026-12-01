#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LIB="$ROOT/01_CANONICAL_RC3_1_4_LIBRARY"
UI="$ROOT/03_RC3_2_1_INTEGRATED_STAGING"
echo '== Live Lab v0.2 audio-core regression =='
node "$ROOT/02_LIVE_LAB_V0_2_RUNTIME/test-lab-core.mjs"
node "$ROOT/02_LIVE_LAB_V0_2_RUNTIME/test-net-policy.mjs"
echo '== Canonical RC3.1.4 library regression =='
node "$LIB/test-guided-teaching-library.mjs"
echo '== RC3.1.4 Mock agent regression =='
node "$ROOT/04_RC3_1_4_MOCK_REFERENCE/test-agent-v0.mjs"
node "$ROOT/04_RC3_1_4_MOCK_REFERENCE/test-agent-response-audit.mjs"
echo '== RC3.2.2.2 contract (retained contract) =='
node "$UI/test-integrated-contract.mjs"
echo '== RC3.2.2.4 Integrated agent with phase diagnostics =='
node "$UI/test-integrated-agent.mjs"
echo '== RC3.2.2.4 UI smoke mocked DOM/provider =='
node "$UI/test-integrated-ui-smoke.mjs"
node "$UI/test-integrated-ui-provider-error.mjs"
node "$UI/test-integrated-ui-timeout-after-503.mjs"
echo '== RC3.2.2.5 stalled response-body deadline regression =='
node "$UI/test-integrated-body-deadline.mjs"
echo '== Syntax checks =='
for f in "$ROOT"/01_CANONICAL_RC3_1_4_LIBRARY/*.mjs "$ROOT"/02_LIVE_LAB_V0_2_RUNTIME/*.mjs "$ROOT"/04_RC3_1_4_MOCK_REFERENCE/*.mjs "$UI"/*.mjs; do
  node --check "$f" >/dev/null
  echo "PASS $(basename "$f")"
done
echo '== Source and privacy invariants =='
grep -q 'guided-teaching-library.mjs' "$UI/integrated-contract.mjs"
grep -q 'connect-src https://generativelanguage.googleapis.com' "$UI/teacher-agent-live-staging.html"
! grep -R -nE 'localStorage|sessionStorage|document\.cookie' "$UI"/*.mjs
echo 'PASS canonical catalog linked; CSP host allowlist; no browser persistence APIs in live UI'
echo 'ALL RC3.2.2.4 LOCAL TESTS PASSED — no live Google call; not Android UAT.'
