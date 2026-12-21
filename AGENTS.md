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
- **Shared `convert()` (`src/convert.ts`):** the eval runner and future UI call the same backend code, so test scores reflect the real tool.

## Not decided

The interaction style and name are open. Do not pick one silently or build as if it were settled. When the work needs one of them, recommend an option and let the user choose.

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

- Gemma 4 26B-A4B through llama.cpp. Prefer small and MoE models when testing others.
- Turn thinking off (`"enable_thinking": false`) and use temperature 0.
- Keep about 3 examples in the prompt. Going to 20 did not help Gemma.
- It uses roughly 14 GB while loaded and loads in about 5 seconds. `llama-server --sleep-idle-seconds N` can unload it when idle (not tried yet).

## Testing

- The test runs on Bun (`eval/run.ts`), and `eval/score.test.ts` guards the scorer against all 216 saved error counts in `eval/results/`.
- Run the test in `README.md` after changing the prompt, examples, model or model settings, and report the scores before and after.
- Never copy test sentences into the prompt or examples. That makes the scores meaningless.
- Read the wrong answers, not just the score. A fluent sentence with a different meaning is worse than a spelling slip.
- Ignore differences of a point or two. Repeat runs vary that much.
- If the user shares real messages, keep some for testing only. Ask before committing any of them, and remove names and private details.

Known misses with Gemma: `bayez` gives بايز (should be بايظ), and `enta sawa2` gives أنت سواقة (should be سايق or سواق).

## This machine

- Fedora with KDE Plasma on Wayland.
- `wtype` does not work, because KDE does not support the protocol it needs.
- `ydotoold` is running with its socket at `/tmp/.ydotool_socket`, so `ydotool` should be able to press `Ctrl+V` (not tried yet).
- `wl-copy` and `wl-paste` are installed. So are GTK 4 and PySide6 for the system Python.
