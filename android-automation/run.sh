#!/usr/bin/env bash
# Test runner for the Sauce Labs Sample App (Android) suite.
#
#   ./run.sh all                               run every test on the default device
#   ./run.sh test TC-MOB-016                   run a single test case by its test case id
#   ./run.sh suite checkout                    run one test suite
#   ./run.sh tag smoke                         run every test carrying a tag
#   ./run.sh parallel-suite [processes]        spread suites over the device pool
#                                              (config/devices/devices.dat, default: 2 processes)
#   ./run.sh parallel-device device1 device2   run all suites on every listed device at once
#                                              (config/devices/<name>.args)
#
# The default device comes from .env (ANDROID_UDID, APPIUM_PORT, SYSTEM_PORT).
# Extra arguments are forwarded to robot/pabot:  ./run.sh suite login --loglevel DEBUG
cd "$(dirname "$0")" || exit 1
# shellcheck disable=SC1091
[ -d .android_test_saos_venv ] && source .android_test_saos_venv/bin/activate

usage() { sed -n '2,14p' "$0" | sed 's/^# \{0,1\}//'; exit 1; }

MODE="${1:-all}"
[ $# -gt 0 ] && shift
OUT="results/$(date +%Y%m%d_%H%M%S)"
COMMON="--outputdir $OUT --name Android_Automation --loglevel INFO"

case "$MODE" in
  all)   robot $COMMON "$@" tests ;;
  test)  [ -n "$1" ] || usage; ID="$1"; shift; robot $COMMON --include "$ID" "$@" tests ;;
  suite) [ -n "$1" ] || usage; SUITE="$1"; shift; robot $COMMON --suite "$SUITE" "$@" tests ;;
  tag)   [ -n "$1" ] || usage; TAG="$1"; shift; robot $COMMON --include "$TAG" "$@" tests ;;
  parallel-suite)
    PROCESSES="${1:-2}"; [ $# -gt 0 ] && shift
    pabot --processes "$PROCESSES" --resourcefile config/devices/devices.dat \
      $COMMON --variable EXECUTION_MODE:pool "$@" tests ;;
  parallel-device)
    [ $# -gt 0 ] || set -- device1 device2
    ARGFILES=""; COUNT=0; EXTRA=""
    for ARG in "$@"; do
      if [ -f "config/devices/$ARG.args" ]; then
        COUNT=$((COUNT + 1)); ARGFILES="$ARGFILES --argumentfile$COUNT config/devices/$ARG.args"
      else
        EXTRA="$EXTRA $ARG"
      fi
    done
    [ "$COUNT" -gt 0 ] || { echo "No known device given (see config/devices/*.args)."; exit 1; }
    # One process per device: suites for the same device are serialised by a device lock.
    pabot --processes "$COUNT" $ARGFILES $COMMON --variable EXECUTION_MODE:single $EXTRA tests ;;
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
