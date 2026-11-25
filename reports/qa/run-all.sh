#!/usr/bin/env bash
cd "$(dirname "$0")/../.."
L=reports/qa
timeout 700 node scripts/perf/modes.mjs 3 $L/modes-final.json > /dev/null 2>&1; echo "modes $?" > $L/status.txt
rm -rf shots/qa; timeout 1700 node scripts/qa_e2e.mjs shots/qa > $L/qa-e2e.log 2>&1; echo "qa $?" >> $L/status.txt
timeout 900 node scripts/verify_studio.mjs shots/verify-studio > $L/verify-studio.log 2>&1; echo "studio $?" >> $L/status.txt
timeout 900 node scripts/verify_human.mjs shots/verify-human > $L/verify-human.log 2>&1; echo "human $?" >> $L/status.txt
timeout 900 node scripts/verify_climate.mjs shots/verify-climate > $L/verify-climate.log 2>&1; echo "climate $?" >> $L/status.txt
PORT=5245 ATLAS_CACHE_DIR="$TEMP/atlas-probe-cache" node node_modules/tsx/dist/cli.mjs server/serve.ts > /dev/null 2>&1 & SP=$!
sleep 6
timeout 900 node scripts/verify_physio.mjs http://localhost:5245 shots/verify-physio interior interior-layer hydro landforms currents caucasus search az > $L/verify-physio.log 2>&1; echo "physio $?" >> $L/status.txt
kill $SP
echo done >> $L/status.txt
