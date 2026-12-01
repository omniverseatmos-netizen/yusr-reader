#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
echo '===== RC3.2.2.2 Integrated/Live QA ====='
bash "$ROOT/03_RC3_2_1_INTEGRATED_STAGING/run_integrated_qa.sh"
echo '===== RC3.1.4 Mock QA ====='
bash "$ROOT/04_RC3_1_4_MOCK_REFERENCE/run_mock_qa.sh"
echo 'ALL RC3.2.2.2 QA SUITES PASSED — mocked/local only; not Android UAT and not a live Google validation.'
