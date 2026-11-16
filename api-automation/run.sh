#!/usr/bin/env bash
# Test runner for the ReqRes API suite.
#
#   ./run.sh all                    run every test
#   ./run.sh test TC-API-005        run a single test case by its test case id
#   ./run.sh suite create_user      run one test suite
#   ./run.sh tag smoke              run every test carrying a tag
#   ./run.sh parallel [processes]   run suites in parallel (default: 4)
#
# Any extra arguments are forwarded to robot/pabot, e.g. ./run.sh all --loglevel DEBUG
cd "$(dirname "$0")" || exit 1
# shellcheck disable=SC1091
[ -d .api_test_reqres_venv ] && source .api_test_reqres_venv/bin/activate

usage() { sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 1; }

MODE="${1:-all}"
[ $# -gt 0 ] && shift
OUT="results/$(date +%Y%m%d_%H%M%S)"
COMMON="--outputdir $OUT --name API_Automation --loglevel INFO"

case "$MODE" in
  all)      robot $COMMON "$@" tests ;;
  test)     [ -n "$1" ] || usage; ID="$1"; shift; robot $COMMON --include "$ID" "$@" tests ;;
  suite)    [ -n "$1" ] || usage; SUITE="$1"; shift; robot $COMMON --suite "$SUITE" "$@" tests ;;
  tag)      [ -n "$1" ] || usage; TAG="$1"; shift; robot $COMMON --include "$TAG" "$@" tests ;;
  parallel) PROCESSES="${1:-4}"; [ $# -gt 0 ] && shift; pabot --processes "$PROCESSES" $COMMON "$@" tests ;;
  *)        usage ;;
esac
RC=$?

# Dashboard report (non-blocking: the standard report.html/log.html are always produced).
robotmetrics --inputpath "$OUT" --output output.xml >/dev/null 2>&1 \
  || echo "[warn] robotmetrics dashboard was not generated - use report.html instead."

echo
echo "Results : $OUT"
echo "Report  : $OUT/report.html"
echo "Log     : $OUT/log.html"
ls "$OUT"/metrics*.html >/dev/null 2>&1 && echo "Metrics : $(ls "$OUT"/metrics*.html | head -1)"
exit $RC
