#!/bin/bash
set -euo pipefail

MODE="${1:-check}"
REPO="$(cd "$(dirname "$0")/.." && pwd)"
ELECTRON="$REPO/node_modules/electron/dist/electron"
TMP="$(mktemp -d /tmp/fc.XXXXXX)"
SERVER_PID=""

cleanup() {
  if [ -n "$SERVER_PID" ]; then
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
  rm -rf "$TMP"
}
trap cleanup EXIT

if [ ! -x "$ELECTRON" ]; then
  echo "missing electron binary at $ELECTRON" >&2
  exit 1
fi
if [ ! -f "$REPO/dist/main.cjs" ]; then
  echo "missing dist/main.cjs; run bun run build first" >&2
  exit 1
fi

run_in_kwin() {
  local name="$1"
  local timeout_s="$2"
  shift 2

  local use_kb="${ENABLE_KB:-0}"
  local sock="fc-${name}-$$"
  local scan_dir="$TMP/scan-$name"
  local trace_file="$TMP/trace-$name.jsonl"
  local net_log="$TMP/net-$name.json"
  local ss_log="$TMP/ss-$name.log"
  local vis_log="$TMP/vis-$name.log"
  local runner="$TMP/run-$name.sh"
  mkdir -p "$scan_dir/profile" "$scan_dir/config" "$scan_dir/cache" "$scan_dir/data"
  : > "$trace_file"
  : > "$ss_log"

  local kb_args=()
  local vis_sample=""
  if [ "$use_kb" = "1" ]; then
    local kb_bin
    kb_bin="$(command -v plasma-keyboard || true)"
    if [ -z "$kb_bin" ]; then
      echo "missing plasma-keyboard binary" >&2
      exit 1
    fi
    kb_args=(--inputmethod "$kb_bin")
    printf '[Wayland]\nVirtualKeyboardMode=1\n' > "$scan_dir/config/kwinrc"
    printf '[General]\nenabledLocales=ar_AR\n' > "$scan_dir/config/plasmakeyboardrc"
    : > "$vis_log"
    vis_sample="  v=\$(busctl --user get-property org.kde.KWin /VirtualKeyboard org.kde.kwin.VirtualKeyboard visible 2>/dev/null | awk '{print \$2}')
  if [ \"\$v\" = \"true\" ] || [ \"\$v\" = \"false\" ]; then
    echo \"\$v\" >> $(printf '%q' "$vis_log")
  fi"
  fi

  local env_lines=""
  for kv in "$@"; do
    env_lines+="export $(printf '%q' "$kv")"$'\n'
  done

  cat > "$runner" <<EOF
#!/bin/bash
kscreen-doctor output.1.scale.1.25 output.2.scale.1.25 >/dev/null 2>&1 || true
echo "Xft.dpi: 120" | xrdb -merge >/dev/null 2>&1 || true
$env_lines
export FRANCO_PROFILE=$(printf '%q' "$scan_dir/profile")
export FRANCO_TRACE=$(printf '%q' "$trace_file")
export FRANCO_T0="\$(date +%s%3N)"
$(printf '%q' "$ELECTRON") $(printf '%q' "$REPO") --log-net-log=$(printf '%q' "$net_log") >/dev/null 2>&1 &
EPID=\$!
sample_ss() {
  local pids
  pids=\$(python3 -c '
import os, sys
root = int(sys.argv[1])
children = {}
for name in os.listdir("/proc"):
    if not name.isdigit(): continue
    try:
        with open(f"/proc/{name}/stat") as f:
            s = f.read()
        ppid = int(s[s.rfind(")") + 2:].split()[1])
        children.setdefault(ppid, []).append(int(name))
    except OSError:
        pass
seen = []
stack = [root]
while stack:
    p = stack.pop()
    seen.append(str(p))
    stack.extend(children.get(p, []))
print(",".join(seen))
' "\$EPID" 2>/dev/null) || return 0
  ss -tnpH 2>/dev/null | awk -v pids=",\$pids," '{
    for (i = 1; i <= NF; i++) {
      if (match(\$i, /pid=[0-9]+/)) {
        pid = substr(\$i, RSTART + 4, RLENGTH - 4)
        if (index(pids, "," pid ",") > 0) {
          print \$0
          break
        }
      }
    }
  }' >> $(printf '%q' "$ss_log") || true
}
while kill -0 "\$EPID" 2>/dev/null; do
  sample_ss
$vis_sample
  sleep 0.2
done
wait "\$EPID" 2>/dev/null || true
EOF
  chmod +x "$runner"

  env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_ACTIVATION_TOKEN -u DESKTOP_STARTUP_ID \
    XDG_CONFIG_HOME="$scan_dir/config" \
    XDG_CACHE_HOME="$scan_dir/cache" \
    XDG_DATA_HOME="$scan_dir/data" \
    timeout "$timeout_s" dbus-run-session -- kwin_wayland --virtual --output-count 2 --xwayland \
      --no-lockscreen --no-global-shortcuts --socket "$sock" "${kb_args[@]}" \
      --width 1500 --height 1000 --exit-with-session "$runner" \
      >"$TMP/kwin-$name.log" 2>&1 || true
}

start_503_server() {
  local port_file="$TMP/port503"
  python3 -u -c '
import http.server, sys
class H(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        self.send_response(503)
        self.end_headers()
        self.wfile.write(b"loading")
    def log_message(self, *args): pass
s = http.server.HTTPServer(("127.0.0.1", 0), H)
with open(sys.argv[1], "w") as f:
    f.write(str(s.server_address[1]))
s.serve_forever()
' "$port_file" >/dev/null 2>&1 &
  SERVER_PID=$!
  for _ in $(seq 1 50); do
    [ -s "$port_file" ] && break
    sleep 0.05
  done
  PORT503="$(cat "$port_file")"
}

check_network() {
  python3 - "$TMP" <<'PY'
import glob, json, os, re, sys

tmp = sys.argv[1]
bad_urls = set()
url_re = re.compile(r'https?://[^\s"\\]+', re.I)
for path in sorted(glob.glob(os.path.join(tmp, "net-*.json"))):
    with open(path, "r", errors="replace") as f:
        text = f.read()
    for m in url_re.findall(text):
        bad_urls.add((os.path.basename(path), m))

failed = False
if bad_urls:
    failed = True
    for name, url in sorted(bad_urls):
        print(f"OUTSIDE URL ({name}): {url}")
else:
    print("no outside URLs")

bad_conns = set()
for path in sorted(glob.glob(os.path.join(tmp, "ss-*.log"))):
    with open(path, "r", errors="replace") as f:
        for line in f:
            parts = line.split()
            if len(parts) < 5:
                continue
            peer = parts[4]
            if not (peer.startswith("127.0.0.1:") or peer.startswith("[::1]:") or peer.startswith("::1:")):
                bad_conns.add((os.path.basename(path), peer))

if bad_conns:
    failed = True
    for name, peer in sorted(bad_conns):
        print(f"OUTSIDE CONNECTION ({name}): {peer}")
else:
    print("no outside connections")

if failed:
    sys.exit(1)
PY
}

if [ "$MODE" = "e2e" ]; then
  run_in_kwin "e2e-1line" 20 FRANCO_TRACE_TYPE="ahlan ya zebra7, ezayak?" &
  p1=$!
  run_in_kwin "e2e-3line" 20 FRANCO_TRACE_TYPE=$'ahlan zebra7\nezayak el naharda\n5od balak' &
  p2=$!
  run_in_kwin "e2e-select" 20 FRANCO_TRACE_TYPE="sabah el 5eir ya zebra7" FRANCO_TRACE_SELECT=1 &
  p3=$!
  ENABLE_KB=1 run_in_kwin "e2e-edit" 25 FRANCO_TRACE_TYPE="sabah el 5eir ya zebra7" FRANCO_TRACE_EDIT=1 &
  p4=$!
  run_in_kwin "e2e-copyfail" 25 FRANCO_TRACE_TYPE="sabah el 5eir ya zebra7" FRANCO_TRACE_EDIT=1 FRANCO_TRACE_COPY_FAIL=1 &
  p5=$!
  run_in_kwin "e2e-keep" 25 FRANCO_TRACE_TYPE="sabah el 5eir ya zebra7" FRANCO_TRACE_EDIT=1 FRANCO_TRACE_KEEP=1 &
  p6=$!
  wait "$p1" "$p2" "$p3" "$p4" "$p5" "$p6"

  failed=0
  python3 - "$TMP" <<'PY' || failed=1
import itertools, json, os, re, sys
tmp = sys.argv[1]
def load(name):
    rows = []
    with open(os.path.join(tmp, f"trace-{name}.jsonl")) as f:
        for line in f:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows

ok = True
max_heights = {}
for name, want_lines in [("e2e-1line", 1), ("e2e-3line", 3)]:
    rows = load(name)
    copied = [r for r in rows if r["event"] == "copied"]
    sizes = [r["height"] for r in rows if r["event"] == "size"]
    max_h = max(sizes) if sizes else 0
    max_heights[name] = max_h
    c = copied[0] if copied else None
    print(f"{name}: copied={c}, max_height={max_h}, sizes={sizes}")
    if not c or c.get("lines") != want_lines or not c.get("hasArabic"):
        print(f"FAIL: {name} did not copy expected {want_lines}-line Arabic text")
        ok = False

if max_heights["e2e-3line"] <= max_heights["e2e-1line"]:
    print("FAIL: 3-line window was not taller than 1-line window")
    ok = False

sel_rows = load("e2e-select")
sels = [r for r in sel_rows if r["event"] == "select"]
sel = sels[0] if sels else None
print(f"e2e-select: select={sel}")
if not sel or not sel.get("nonEmpty"):
    print("FAIL: selection did not survive")
    ok = False

edit_rows = load("e2e-edit")
a = {r["step"]: r for r in edit_rows if r["event"] == "arabic"}
edit_copied = [r for r in edit_rows if r["event"] == "copied"]
print(f"e2e-edit: arabic={a} copied={edit_copied}")
if not (a.get("empty", {}).get("readOnly") and not a.get("ready", {}).get("readOnly", True)):
    print("FAIL: e2e-edit readOnly state was wrong")
    ok = False
if a.get("selected", {}).get("chars", 0) <= 0:
    print("FAIL: e2e-edit double-click did not select a word")
    ok = False
want_chars = a.get("ready", {}).get("chars", -1) - a.get("selected", {}).get("chars", 0) + 2
if a.get("edited", {}).get("chars") != want_chars:
    print(f"FAIL: e2e-edit edited chars {a.get('edited', {}).get('chars')} != {want_chars}")
    ok = False
if not edit_copied or edit_copied[0].get("chars") != a.get("edited", {}).get("chars") or edit_copied[0].get("lines") != 2:
    print("FAIL: e2e-edit did not copy the edited 2-line text")
    ok = False

kb = [(r["action"], r["ok"]) for r in edit_rows if r["event"] == "keyboard"]
vis_path = os.path.join(tmp, "vis-e2e-edit.log")
vis_raw = open(vis_path).read().split() if os.path.exists(vis_path) else []
seen = [v for v, _ in itertools.groupby(vis_raw)]
sel_kb = [r for r in sel_rows if r["event"] == "keyboard"]
print(f"e2e-edit keyboard: events={kb} vis={seen} select_events={sel_kb}")
if kb != [("show", True), ("hide", True), ("show", True)]:
    print(f"FAIL: e2e-edit keyboard events {kb} != [('show', True), ('hide', True), ('show', True)]")
    ok = False
if seen[:4] != ["false", "true", "false", "true"]:
    print(f"FAIL: e2e-edit keyboard visibility {seen[:4]} != ['false', 'true', 'false', 'true']")
    ok = False
if sel_kb:
    print(f"FAIL: e2e-select unexpectedly triggered keyboard events: {sel_kb}")
    ok = False

cf_rows = load("e2e-copyfail")
cf_edited = [r for r in cf_rows if r["event"] == "arabic" and r["step"] == "edited"]
cf_notice = [r for r in cf_rows if r["event"] == "notice"]
cf_copied = [r for r in cf_rows if r["event"] == "copied"]
print(f"e2e-copyfail: edited={cf_edited} notice={cf_notice} copied={cf_copied}")
if len(cf_notice) != 1 or cf_notice[0].get("footer") != "Couldn't copy":
    print("FAIL: e2e-copyfail did not show Couldn't copy in the footer")
    ok = False
if not cf_edited or not cf_notice or cf_notice[0].get("chars") != cf_edited[0].get("chars"):
    print("FAIL: e2e-copyfail did not keep edited text visible after copy failure")
    ok = False
if len(cf_copied) != 1 or not cf_edited or cf_copied[0].get("chars") != cf_edited[0].get("chars"):
    print("FAIL: e2e-copyfail did not copy edited text on second Enter")
    ok = False

k_rows = load("e2e-keep")
k_step = [r for r in k_rows if r["event"] == "arabic" and r["step"] == "kept"]
k_fix = [r for r in k_rows if r["event"] == "kept"]
k_copied = [r for r in k_rows if r["event"] == "copied"]
print(f"e2e-keep: step={k_step} kept={k_fix} copied={k_copied}")
if not k_fix or not k_fix[0].get("hasFix"):
    print("FAIL: e2e-keep lost the edit after the Franco changed")
    ok = False
if not k_step or not k_copied or k_copied[0].get("chars") != k_step[0].get("chars"):
    print("FAIL: e2e-keep did not copy the merged text")
    ok = False

def load_log(name):
    path = os.path.join(tmp, f"scan-{name}", "data", "franco", "log.jsonl")
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as f:
        return [json.loads(line) for line in f]

log_checks = {
    "e2e-1line": [("shown == copied", lambda r: r["shown"] == r["copied"]), ("no edits", lambda r: r["edits"] == [])],
    "e2e-3line": [("3 Franco lines", lambda r: len(r["franco"].split("\n")) == 3)],
    "e2e-edit": [("shown != copied", lambda r: r["shown"] != r["copied"])],
    "e2e-copyfail": [("shown != copied", lambda r: r["shown"] != r["copied"])],
    "e2e-keep": [("1 earlier edit", lambda r: len(r["edits"]) == 1)],
}
common = [
    ("model is a .gguf file name", lambda r: r["model"].endswith(".gguf") and "/" not in r["model"]),
    ("prompt is 8 hex digits", lambda r: re.fullmatch(r"[0-9a-f]{8}", r["prompt"]) is not None),
]
for name, checks in log_checks.items():
    records = load_log(name)
    print(f"{name}: log records={len(records)}")
    if len(records) != 1:
        print(f"FAIL: {name} logged {len(records)} records, not 1")
        ok = False
        continue
    for what, check in checks + common:
        if not check(records[0]):
            print(f"FAIL: {name} log record: {what}")
            ok = False
if os.path.exists(os.path.join(tmp, "scan-e2e-select", "data", "franco", "log.jsonl")):
    print("FAIL: e2e-select logged a message that was not copied")
    ok = False

if not ok:
    sys.exit(1)
PY

  marker_hits=$(grep -rlaP 'z\x00?e\x00?b\x00?r\x00?a\x00?7' "$TMP"/scan-* 2>/dev/null | grep -v '/data/franco/log\.jsonl$' | wc -l || true)
  echo "files containing marker: $marker_hits"
  if [ "$marker_hits" -ne 0 ]; then
    echo "FAIL: marker found in $marker_hits file(s)"
    failed=1
  fi
  check_network || failed=1
  exit "$failed"
fi

# Standard window check
start_503_server

run_in_kwin "esc" 15 FRANCO_TRACE_ESC=1 &
p_esc=$!
run_in_kwin "30s" 33 &
p_30s=$!
run_in_kwin "closed" 15 FRANCO_SERVER_URL="http://127.0.0.1:9" FRANCO_TRACE_TYPE="ahlan" &
p_closed=$!
run_in_kwin "loading" 15 FRANCO_SERVER_URL="http://127.0.0.1:$PORT503" FRANCO_TRACE_TYPE="ahlan" FRANCO_TRACE_ESC=1 &
p_loading=$!
wait "$p_esc" "$p_30s" "$p_closed" "$p_loading"

for i in 1 2 3 4 5; do
  run_in_kwin "plain-$i" 12
done

failed=0
python3 - "$TMP" <<'PY' || failed=1
import json, os, statistics, sys
tmp = sys.argv[1]
def load(name):
    rows = []
    with open(os.path.join(tmp, f"trace-{name}.jsonl")) as f:
        for line in f:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows

ok = True
shown_ms = []
focused = 0
for i in range(1, 6):
    rows = load(f"plain-{i}")
    s = [r["ms"] for r in rows if r["event"] == "shown"]
    f = [r["id"] for r in rows if r["event"] == "focus"]
    if s:
        shown_ms.append(s[0])
    if f and f[0] == "franco":
        focused += 1
    print(f"plain-{i}: shown={s[0] if s else None}ms focus={f[0] if f else None}")

med = statistics.median(shown_ms) if shown_ms else None
print(f"median shown: {med} ms ({len(shown_ms)}/5 runs)")
print(f"focus franco: {focused}/5")
if len(shown_ms) != 5:
    print(f"FAIL: app only appeared in {len(shown_ms)}/5 plain runs")
    ok = False
if focused != 5:
    print(f"FAIL: focus was franco in {focused}/5 runs")
    ok = False

esc_rows = load("esc")
esc_exit = any(r["event"] == "exit" and r.get("reason") == "escape" for r in esc_rows)
print(f"esc after blur closed: {esc_exit}")
if not esc_exit:
    print("FAIL: Esc after blur did not close the app")
    ok = False

closed_rows = load("closed")
closed_err = [r.get("message") for r in closed_rows if r["event"] == "view" and r.get("state") == "error"]
closed_copied = any(r["event"] == "copied" for r in closed_rows)
print(f"closed-port: error={closed_err[0] if closed_err else None} copied={closed_copied}")
if not closed_err or "The model isn't running" not in closed_err[0] or closed_copied:
    print("FAIL: closed-port run did not behave as expected")
    ok = False

load_rows = load("loading")
load_views = [(r.get("state"), r.get("message"), r.get("enterWaiting")) for r in load_rows if r["event"] == "view"]
load_copied = any(r["event"] == "copied" for r in load_rows)
load_exit = any(r["event"] == "exit" and r.get("reason") == "escape" for r in load_rows)
print(f"loading: views={load_views} copied={load_copied} esc_exit={load_exit}")
wait_idx = next((i for i, v in enumerate(load_views) if v == ("error", "Loading the model…", True)), None)
stop_idx = next((i for i, v in enumerate(load_views) if wait_idx is not None and i > wait_idx and v == ("error", "Loading the model…", False)), None)
if wait_idx is None or stop_idx is None or load_copied or not load_exit:
    print("FAIL: loading run did not behave as expected")
    ok = False

s30_rows = load("30s")
if not any(r["event"] == "shown" for r in s30_rows):
    print("FAIL: 30s run never showed the app")
    ok = False

if not ok:
    sys.exit(1)
PY

check_network || failed=1
exit "$failed"
