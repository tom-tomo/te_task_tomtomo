#!/usr/bin/env bash
# Test runner for the SauceDemo web suite.
#
#   ./run.sh all                               run every test (single browser)
#   ./run.sh test TC-WEB-016                   run a single test case by its test case id
#   ./run.sh suite checkout                    run one test suite
#   ./run.sh tag smoke                         run every test carrying a tag
#   ./run.sh parallel-suite [processes]        run test suites in parallel (default: 4)
#   ./run.sh parallel-browser chrome firefox   run all suites on several browsers in parallel
#
# Options through environment variables:
#   BROWSER=chrome|firefox|edge|safari (default chrome)   HEADLESS=true|false (default false)
#   PROCESSES=<n> for parallel-browser (default: number of browsers x 2)
# Extra arguments are forwarded to robot/pabot:  ./run.sh suite login --loglevel DEBUG
cd "$(dirname "$0")" || exit 1
# shellcheck disable=SC1091
[ -d .web_test_saos_venv ] && source .web_test_saos_venv/bin/activate

usage() { sed -n '2,14p' "$0" | sed 's/^# \{0,1\}//'; exit 1; }

MODE="${1:-all}"
[ $# -gt 0 ] && shift
OUT="results/$(date +%Y%m%d_%H%M%S)"
COMMON="--outputdir $OUT --name Web_Automation --loglevel INFO"

case "$MODE" in
  all)   robot $COMMON "$@" tests ;;
  test)  [ -n "$1" ] || usage; ID="$1"; shift; robot $COMMON --include "$ID" "$@" tests ;;
  suite) [ -n "$1" ] || usage; SUITE="$1"; shift; robot $COMMON --suite "$SUITE" "$@" tests ;;
  tag)   [ -n "$1" ] || usage; TAG="$1"; shift; robot $COMMON --include "$TAG" "$@" tests ;;
  parallel-suite)
    PROCESSES="${1:-4}"; [ $# -gt 0 ] && shift
    pabot --processes "$PROCESSES" $COMMON "$@" tests ;;
  parallel-browser)
    [ $# -gt 0 ] || set -- chrome firefox
    ARGFILES=""; COUNT=0; EXTRA=""
    for ARG in "$@"; do
      if [ -f "config/browsers/$ARG.args" ]; then
        COUNT=$((COUNT + 1)); ARGFILES="$ARGFILES --argumentfile$COUNT config/browsers/$ARG.args"
      else
        EXTRA="$EXTRA $ARG"
      fi
    done
    [ "$COUNT" -gt 0 ] || { echo "No known browser given (see config/browsers)."; exit 1; }
    pabot --processes "${PROCESSES:-$((COUNT * 2))}" $ARGFILES $COMMON $EXTRA tests ;;
  *) usage ;;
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
