#!/bin/bash
set -euo pipefail

APP_NAME="franco"
SERVICE_NAME="${APP_NAME}-model"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$SCRIPT_DIR/.." && pwd)"
LLAMA_SERVER="${LLAMA_SERVER:-$HOME/code/llama.cpp-qwen4/build-vulkan/bin/llama-server}"
MODEL="${MODEL:-$HOME/models/gemma-4-e4b-it-qat/gemma-4-E4B-it-qat-UD-Q4_K_XL.gguf}"
LORA="${LORA-$HOME/models/gemma-4-e4b-it-qat/franco-e4b-3k-lora-f16.gguf}"
ELECTRON="$REPO/node_modules/electron/dist/electron"

KEY_DIR="$HOME/.config/$APP_NAME"
KEY_FILE="$KEY_DIR/server.key"
SERVICE_DIR="$HOME/.config/systemd/user"
SERVICE_FILE="$SERVICE_DIR/${SERVICE_NAME}.service"
DESKTOP_DIR="$HOME/.local/share/applications"
DESKTOP_FILE="$DESKTOP_DIR/${APP_NAME}.desktop"

if [ "${1:-install}" = "remove" ]; then
  systemctl --user disable --now "$SERVICE_NAME" 2>/dev/null || true
  rm -f "$SERVICE_FILE" "$DESKTOP_FILE"
  systemctl --user daemon-reload
  kbuildsycoca6 >/dev/null 2>&1 || true
  echo "Removed $SERVICE_NAME and $DESKTOP_FILE (kept $KEY_FILE)."
  case "${XDG_DATA_HOME:-}" in
    /*) LOG_FILE="$XDG_DATA_HOME/$APP_NAME/log.jsonl" ;;
    *) LOG_FILE="$HOME/.local/share/$APP_NAME/log.jsonl" ;;
  esac
  if [ -e "$LOG_FILE" ]; then
    echo "Kept your message log at $LOG_FILE."
  fi
  exit 0
fi

for req in "$LLAMA_SERVER" "$MODEL" "$ELECTRON" "$REPO/dist/main.cjs"; do
  if [ ! -e "$req" ]; then
    echo "Missing required path: $req" >&2
    exit 1
  fi
done
LORA_ARGS=""
if [ -n "$LORA" ]; then
  if [ ! -e "$LORA" ]; then
    echo "Missing required path: $LORA" >&2
    exit 1
  fi
  LORA_ARGS=" --lora $LORA"
fi

mkdir -p "$KEY_DIR" "$SERVICE_DIR" "$DESKTOP_DIR"
chmod 700 "$KEY_DIR"

if [ ! -f "$KEY_FILE" ]; then
  (
    umask 077
    head -c 32 /dev/urandom | base64 -w0 > "$KEY_FILE"
    printf '\n' >> "$KEY_FILE"
  )
  echo "Created $KEY_FILE (mode 600)."
fi

render() {
  local src="$1" dst="$2"
  python3 - "$src" "$dst" "$LLAMA_SERVER" "$MODEL" "$LORA_ARGS" "$ELECTRON" "$REPO" <<'PY'
import sys
src, dst, llama, model, lora_args, electron, repo = sys.argv[1:]
with open(src, "r", encoding="utf-8") as f:
    text = f.read()
for k, v in [
    ("@LLAMA_SERVER@", llama),
    ("@MODEL@", model),
    ("@LORA_ARGS@", lora_args),
    ("@ELECTRON@", electron),
    ("@REPO@", repo),
]:
    text = text.replace(k, v)
with open(dst, "w", encoding="utf-8") as f:
    f.write(text)
PY
}

render "$SCRIPT_DIR/franco-model.service.in" "$SERVICE_FILE"
render "$SCRIPT_DIR/franco.desktop.in" "$DESKTOP_FILE"

kbuildsycoca6 >/dev/null 2>&1 || true
systemctl --user daemon-reload
systemctl --user enable "$SERVICE_NAME"
systemctl --user restart "$SERVICE_NAME"
echo "Installed $SERVICE_FILE and $DESKTOP_FILE, and enabled/restarted $SERVICE_NAME."
