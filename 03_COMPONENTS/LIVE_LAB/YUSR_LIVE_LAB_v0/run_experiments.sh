#!/usr/bin/env bash
# Works in Termux (pkg install nodejs) or any machine with Node 18+. Never fakes a pass: skipped items are reported as NOT RUN.
set -uo pipefail
cd "$(dirname "$0")"
fail=0
echo "== A. unit tests (offline, mock providers)"
node test-live.mjs && node test-lab-core.mjs || fail=1
echo "== B. plumbing self-test (MOCK, not a model result)"
node exp-live.mjs --tts --selftest || fail=1
echo "== C. live experiments (need your own GEMINI_API_KEY)"
if [ -n "${GEMINI_API_KEY:-}" ]; then node exp-live.mjs --tts || fail=1; else echo "NOT RUN: GEMINI_API_KEY not set"; fi
echo "== D. canonical QA (only if the canonical package sits next to this folder)"
Q=$(ls -d ../YUSR_CANONICAL_INTERNAL_QA_*/03_QA/run_all_qa.sh 2>/dev/null | head -1)
if [ -n "$Q" ]; then bash "$Q" || fail=1; else echo "NOT RUN: canonical package not found"; fi
exit $fail
