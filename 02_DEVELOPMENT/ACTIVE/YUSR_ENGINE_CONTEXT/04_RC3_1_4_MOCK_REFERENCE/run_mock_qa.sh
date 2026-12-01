#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
echo '== Guided Library =='
node "$ROOT/test-guided-teaching-library.mjs"
echo '== Agent and audit =='
node "$ROOT/test-agent-v0.mjs"
node "$ROOT/test-agent-response-audit.mjs"
echo '== Draft readiness =='
node "$ROOT/test-teacher-draft-validator.mjs"
node "$ROOT/test-teacher-agent-ui.mjs"
echo '== Syntax =='
for f in "$ROOT"/*.mjs; do node --check "$f" >/dev/null; echo "PASS $(basename "$f")"; done
echo 'RC3.1.4 MOCK REFERENCE GUARDRAILS PASS — not Android UAT.'
