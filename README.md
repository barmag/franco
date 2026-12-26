# franco

Type Egyptian Arabic in Latin letters (Franco / Arabizi) and get Arabic script, using a model that runs on your own machine.

```
5od balak men nafsak w sallemly 3ala 3ammo
خد بالك من نفسك وسلملي على عمو

3amalt push lel code 3ala GitHub bas el tests lessa betfail
عملت push لل code على GitHub بس ال tests لسه بتfail
```

**Status:** Sprint 1 MVP working on KDE Plasma (Wayland). Press `Meta+F` to open the popup, type Franco, and press Enter to copy the Arabic.

## Why

For writing Arabic without an Arabic keyboard. It needs to be quick to reach, handle Egyptian dialect, and cope with English and Arabic mixed in one message.

Existing tools fell short. [Laren](https://github.com/mmaher88/laren), the closest match on Linux, converts one word at a time and ranks formal Arabic above Egyptian. The right word came first for 31 of 50 everyday Egyptian words.

## Model

Gemma 4 26B-A4B (`gemma-4-26B-A4B-it-qat-UD-Q4_K_XL.gguf`, 14 GB), served by llama.cpp on Vulkan.

Words converted correctly, over 36 test sentences:

| Model | No examples | 3 examples | 20 examples |
|---|---|---|---|
| **Gemma 4 26B-A4B** | 94% | **99%** | 99% |
| Qwen4-35B-A3B | 88% | 90% | 94% |
| Inkling-2-Mini | rambled | 79% | 83% |
| Aya Expanse 8B | rambled | 56% | 55% |
| Tiny Aya earth | rambled | 25% | 34% |
| LFM2.5-8B-A1B | 0% | 0% | 0% |

Gemma takes about 0.3 seconds per sentence. Repeat runs can differ by a point or two.

The test sentences and their answers were written by an AI assistant, not collected from real messages, so treat these numbers as a guide.

After moving the test onto the shared TypeScript converter (3 examples, thinking off):

- `set.json`: 22/24 exact, 98.7% words right (153/155), median 0.26s, max 0.34s
- `set2.json`: 12/12 exact, 100.0% words right (72/72), median 0.26s, max 0.37s
- `set3.json` (8 longer messages, 46–65 words, 4 multi-line, also AI-written): 1/8 exact, 95.1% words right (330/347), line breaks kept 4/4, median 1.24s, max 1.67s

## Run the test

Needs [Bun](https://bun.sh) (run `bun install` once), a llama.cpp build at `~/code/llama.cpp-qwen4/build-vulkan`, and the model in `~/models/gemma-4-26b-a4b-it-qat`.

```bash
SETS="set.json set2.json set3.json" RUNS='gemma|{"enable_thinking":false,"shots":3}' \
  eval/go.sh 18094 gemma \
  -m ~/models/gemma-4-26b-a4b-it-qat/gemma-4-26B-A4B-it-qat-UD-Q4_K_XL.gguf
```

This starts a temporary server, runs all three sets, prints the scores and stops the server.

## Install and use (KDE on Wayland)

```bash
bun install
bunx install-electron
bun run build
linux/setup.sh
```

`linux/setup.sh` creates an API key at `~/.config/franco/server.key` (mode 600), installs and enables the `franco-model` user service (which keeps Gemma loaded on `127.0.0.1:18095`, using about 14 GB from login onward), and registers `Meta+F`.

- **`Meta+F`:** open the popup (or bring it forward if already open)
- **Type:** converts automatically after a short pause (`Shift+Enter` adds a new line)
- **`Enter`:** copy the Arabic and close (waits while the model loads or finishes converting)
- **Click a word in the Arabic:** fix it with KDE's on-screen keyboard, or your own. Adding to the Franco afterwards keeps your changes. If you change the part you already converted, fixed words usually stay, but words you added or removed don't
- **Select + `Ctrl+C`:** copy part of the Arabic without closing
- **`Esc`:** stop waiting if Enter is waiting, otherwise close without changing the clipboard

To remove the service and hotkey (keeping `~/.config/franco/server.key` and the message log):

```bash
linux/setup.sh remove
```

## Message log

Each message you copy with `Enter` is saved to `~/.local/share/franco/log.jsonl` (or under `$XDG_DATA_HOME`, if set), so you can see where the model goes wrong. A record holds the Franco, the model's answer, your edits and the text you copied. The file never leaves your machine, only your user account can read it, and nothing in it is added to the prompt or tests automatically.

```bash
bun run review
```

This shows how often you copied without editing, the words you changed most with the Franco they came from, and the messages you edited. A `?` marks a Franco word it isn't sure about. An edit may be rewording rather than a correction, and an unedited message may still contain a mistake, so treat the numbers as a guide.

Messages you close with `Esc` aren't saved, and neither is text copied with `Ctrl+C`. The log is kept until you delete it:

```bash
rm ~/.local/share/franco/log.jsonl
```

## Layout

| Path | What it is |
|---|---|
| `AGENTS.md` | Instructions for AI coding agents |
| `CLAUDE.md` | Points Claude Code to `AGENTS.md` |
| `LICENSE` | MITNC-1.0 license text |
| `src/` | Shared converter (`convert.ts`, `llm.ts`, `errors.ts`), popup logic (`session.ts`, `merge.ts`), message log (`log.ts`, `review.ts`, `match.ts`), and Electron popup (`main.ts`, `preload.ts`, `copy.ts`, `keyboard.ts`, `trace.ts`, `popup/`) |
| `test/` | Unit tests for the converter, popup session, edit merging, message log, review command, and keyboard helper |
| `linux/` | Model service template, `.desktop` hotkey entry, `setup.sh`, and hidden KDE `window-check.sh` |
| `eval/set.json`, `eval/set2.json`, `eval/set3.json` | Test sentences with accepted answers, separated by `\|` (`set3.json` covers longer and multi-line messages) |
| `eval/shots.json` | 17 extra examples for the prompt (3 more are in `src/llm.ts`) |
| `eval/run.ts`, `eval/score.ts`, `eval/score.test.ts`, `eval/go.sh` | Scoring, test runner and scorer parity test |
| `eval/results/` | Saved model answers |

## Not decided yet

- Final name ("franco" is provisional)

## License

[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE), from [the-shop/mitnc](https://github.com/the-shop/mitnc). It has MIT-style terms for everyone except Anthropic, PBC and its affiliates. It is source-available, not an OSI-approved open source license.
