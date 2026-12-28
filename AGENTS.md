# AGENTS.md

Instructions for AI agents working in this repo. Read `README.md` first for the purpose, status and test results.

## What this must do

- Convert **Egyptian** Arabizi to Arabic script, as an Egyptian would type it in a chat. Never turn it into formal Arabic.
- Support mixed text. Real English words stay in Latin letters, and Arabic script already in the input stays as it is.
- Convert only. Never translate, answer or reword the message.
- Be quick to reach from any app.
- Run on a local model. Do not send the user's text to an online service.

## Decided

- **TypeScript with Electron:** ran directly on Wayland at 1.25 scaling in the trial with no focus or sizing workarounds.
- **Bun:** installs packages, runs tests and bundles the app without extra tools.
- **Shared `convert()` (`src/convert.ts`):** the eval runner and popup call the same backend code, so test scores reflect the real tool.
- **Popup box:** lets you check the Arabic before using it without depending on simulated copy/paste in other apps, and reuses the same page and converter later.
- **Editable Arabic with KDE's on-screen keyboard:** the Arabic field is editable when ready, and KDE's on-screen keyboard (`plasma-keyboard` via KWin D-Bus) is how you type Arabic in it. Edits are kept across Franco changes by passing the latest edit as an extra example and merging remembered edits with `src/merge.ts`.
- **Local message log:** each message copied with Enter is appended to `~/.local/share/franco/log.jsonl` (`src/log.ts`), and `bun run review` summarises it. It shows where the model goes wrong in real use. It stays on this machine, and a logging failure never affects copying.

## Not decided

Only the name is open ("franco" is provisional). Do not rename silently; keep it in one constant per place so a rename stays a search and replace.

## How to work

- Build the smallest thing that works. No extra services, settings or abstractions until they are needed.
- Make the change that was asked for first, then suggest others.
- Explain things in plain language and keep replies short.
- Follow the rules under Git below.
- The license is MITNC-1.0 (`LICENSE`). In package metadata use `LicenseRef-MITNC-1.0`. Do not change the license, and keep the notices of any third-party code.

## Git

- The repo is public. Before each commit, check the staged files for real messages, keys and personal details.
- `main` always works. Work on short branches made from it, and merge each through a pull request with "Rebase and merge", so every commit is kept.
- When working through an approved plan, commit once per finished task, with its tests passing. Put any score change in the message. Commit other work only when asked.
- Ask before pushing, opening a pull request, merging or tagging.
- Commit only with GitHub's private address. If `git config user.email` doesn't end in `users.noreply.github.com`, stop and fix it for this repo first.

## Model

- **Default:** Gemma 4 E4B (`gemma-4-E4B-it-qat-UD-Q4_K_XL.gguf`) + distilled 3K F16 LoRA (`franco-e4b-3k-lora-f16.gguf`) through llama.cpp on Vulkan (~4.7 GiB GTT, ~0.26s short / ~1.35s long). Distilled E4B and E2B LoRAs are published at `yassermakram/franco-gemma-4-E4B-it-lora` and `yassermakram/franco-gemma-4-E2B-it-lora`.
- **Previous baseline:** Gemma 4 26B-A4B (`gemma-4-26B-A4B-it-qat-UD-Q4_K_XL.gguf`, ~14–16 GB, ~5s load). Prefer small and MoE models when testing others.
- Turn thinking off (`"enable_thinking": false`) and use temperature 0.
- Keep about 3 examples in the prompt. Going to 20 did not help Gemma.
- `llama-server --sleep-idle-seconds N` can unload it when idle (not tried yet).

## Testing

- The test runs on Bun (`eval/run.ts`), and `eval/score.test.ts` guards the scorer against all 216 saved error counts in `eval/results/`.
- Run the test in `README.md` after changing the prompt, examples, model or model settings, and report the scores before and after.
- Never copy test sentences into the prompt or examples. That makes the scores meaningless.
- Read the wrong answers, not just the score. A fluent sentence with a different meaning is worse than a spelling slip.
- Ignore differences of a point or two. Repeat runs vary that much.
- The message log holds real messages. Don't commit anything from it, or move it into the prompt, examples or tests, without asking.
- If the user shares real messages, keep some for testing only. Ask before committing any of them, and remove names and private details.

Known misses with 26B-A4B (`bayez` → بايز, `enta sawa2` → أنت سواقة) are fixed by the distilled E4B 3K LoRA (بايظ and وانت سايق). Remaining E4B 3K misses on `set.json`–`set2.json`: `2oltelak` → قولك قلتلك, `estannani` → استنيني, `inglizi` → للـ English, `bthazzar` → بتتحزر.

## This machine

- Fedora with KDE Plasma on Wayland.
- `wtype` does not work, because KDE does not support the protocol it needs.
- `ydotoold` is running with its socket at `/tmp/.ydotool_socket`, so `ydotool` should be able to press `Ctrl+V` (not tried yet).
- `wl-copy` and `wl-paste` are installed. So are GTK 4 and PySide6 for the system Python.
- `linux/window-check.sh` runs popup, focus, Esc, error-state, and network checks inside hidden `kwin_wayland --virtual` sessions (pass `e2e` once `franco-model` is running).
- KDE's on-screen keyboard commands (via `busctl`, in `src/keyboard.ts`):
  - Show: `busctl --user call org.kde.KWin /VirtualKeyboard org.kde.kwin.VirtualKeyboard forceActivate`
  - Hide: `busctl --user set-property org.kde.KWin /VirtualKeyboard org.kde.kwin.VirtualKeyboard active b false`
  - In a hidden `kwin_wayland --virtual` session, KWin needs `--inputmethod "$(command -v plasma-keyboard)"` (plus `VirtualKeyboardMode=1` under `[Wayland]` in `kwinrc` and `enabledLocales=ar_AR` under `[General]` in `plasmakeyboardrc`) for the keyboard to appear.
- `.desktop` hotkeys in `~/.local/share/applications/` register with `kbuildsycoca6` without a re-login.
- Electron 45 traps: run `bunx install-electron` after `bun install` (no postinstall download); resolve app files with `app.getAppPath()`, never `__dirname` (Bun fixes `__dirname` to `src/`); stop Electron's background dictionary/network downloads with both `app.commandLine.appendSwitch("host-resolver-rules", "MAP * ~NOTFOUND")` before `ready` and `session.defaultSession.setSpellCheckerLanguages([])` after `ready`.
