#!/bin/bash
# go.sh <port> <logname> <server args...> -- then runs read from $RUNS ("tag|json" lines)
S=$(dirname "$0"); P=$1; L=$2; shift 2
"$HOME/code/llama.cpp-qwen4/build-vulkan/bin/llama-server" --host 127.0.0.1 --port $P -ngl 99 -c 8192 -np 1 --jinja "$@" > $S/$L.log 2>&1 &
PID=$!; trap "kill $PID; wait $PID 2>/dev/null" EXIT; t0=$(date +%s)
until curl -sf http://127.0.0.1:$P/health >/dev/null; do kill -0 $PID 2>/dev/null || { echo "server died"; tail -15 $S/$L.log; exit 1; }; sleep 1; done
echo "loaded in $(( $(date +%s)-t0 ))s"
while IFS='|' read -r tag kw; do [ -n "$tag" ] && for f in ${SETS:-set.json}; do python3 -I $S/run.py $S $P "$tag" "$kw" $f; done; done <<< "$RUNS"
