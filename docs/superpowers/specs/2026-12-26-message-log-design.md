# Message log and review command

Status: approved, ready to build. Date: 2026-12-26.

## Why

Real use shows where the model goes wrong. The log keeps that evidence so you can improve the prompt, the examples, the test set or the model.

## What you get

- Pressing `Enter` saves one record of the message, after the copy succeeds.
- `bun run review` shows how often you copied without editing, which words you changed most, and the edited sentences.
- The popup looks and behaves the same.

## Must not happen

- Logging stops, delays or changes a copy. If saving fails, the app carries on without a message.
- The log leaves this machine or enters the repo.
- Logged messages move into the prompt, examples or tests automatically.

This replaces the Sprint 1 rule that messages are never saved to a file. The rule that they never leave this machine stays.

## Approaches

| Approach | Trade-off |
|---|---|
| **Text file plus review command (chosen)** | Smallest build, no popup changes. You sort corrections from rewording yourself |
| SQLite plus review command | Easier to search and mark as reviewed, but needs a table layout and upkeep that a personal log doesn't justify |
| Text file plus a question in the popup | Cleaner labels, but adds a step to every fix. Can be added later without changing old records |

## The record

One JSON object per line in `$XDG_DATA_HOME/franco/log.jsonl`, normally `~/.local/share/franco/log.jsonl`. The folder has mode 700 and the file 600.

| Field | What it holds |
|---|---|
| `time` | When it was copied, in UTC |
| `model` | Model file name from the server's reply, without its folder path |
| `prompt` | Short hash of `SYSTEM_PROMPT` and `EXAMPLES`, so it changes when they do |
| `franco` | The final Franco |
| `edits` | Earlier turns you corrected: `franco`, `before`, `after` |
| `raw` | The model's answer to the final Franco |
| `shown` | `raw` with your earlier fixes reapplied, before any further editing |
| `copied` | The text that was copied |

```json
{"time":"2026-12-26T14:03:11.000Z","model":"gemma-4-26B-A4B-it-qat-UD-Q4_K_XL.gguf","prompt":"a1b2c3d4","franco":"el mobile bayez delwa2ty","edits":[{"franco":"el mobile bayez","before":"ال mobile بايز","after":"ال mobile بايظ"}],"raw":"ال mobile بايظ دلوقتي","shown":"ال mobile بايظ دلوقتي","copied":"ال mobile بايظ دلوقتي"}
```

- **Why `edits` is needed:** a fix from an earlier turn is reapplied and also sent to the model as an example. In the record above, the last turn alone would look like the model got it right.
- **Clearing the Franco box** already clears `edits`. So does emptying the Arabic and then changing the Franco.
- **Deleted text:** a correction stays in `edits` even if you later delete that part of the Franco.
- **Not logged:** `Esc`, failed copies, and `Ctrl+C` on selected text.
- **Kept until you delete it.** `linux/setup.sh remove` leaves the log and prints where it is.

## The review command

`bun run review` reads the log and prints:

1. **Copied unedited**, as a count and a share, for each `model` and `prompt` pair. A message counts only if `edits` is empty and `shown` equals `copied`.
2. **Most changed words**, with the Franco they came from, such as `bayez   بايز → بايظ  3`. They come from each `before` → `after` and from `shown` → `copied`. The same change counts once per message. Neighbouring words are paired by their letters. The Franco is matched to the corrected Arabic by sound and order, or to the first answer for a word you removed. A `?` marks a match that doesn't sound alike, and `-` means none was found.
3. **Edited messages**, newest first, with the Franco and each before and after.

It skips unreadable lines and says how many. With no log, it says there is nothing to review yet.

The numbers are a guide: an edit may be rewording, and an unedited message may still contain a mistake.

## Changes to the code

| File | Change |
|---|---|
| `src/session.ts` | Keep `raw` with the current result and with each edit, so going back to an earlier Franco restores the right one. Add a method that returns the record's message fields |
| `src/llm.ts`, `src/convert.ts` | Pass the reply's model name back through an optional callback. `convert()` still returns text, so the test runner is unaffected. Export the prompt hash |
| `src/log.ts` (new) | Build the path, append a record, and catch any write failure |
| `src/main.ts` | Append the record after `copyText` succeeds, before the app closes |
| `src/merge.ts` | Export the existing word comparison for the review command |
| `src/match.ts` (new) | Match Franco words to Arabic words by sound and order |
| `src/review.ts` (new), `package.json` | The review command and its `review` script |
| `linux/window-check.sh` | See below |
| `linux/setup.sh` | Mention the kept log on removal |
| `README.md`, `AGENTS.md`, Sprint 1 design | Describe the log and update the privacy rule |

## Tests

- **Session:** an unedited message, an edit in the last turn, a fix carried over from an earlier turn, going back to an earlier Franco, and clearing the box.
- **Log:** appends one line per record, sets modes 700 and 600, and doesn't throw when the folder can't be written.
- **Review:** the carried-over fix counts as edited, a repeated fix counts once per message, and broken lines are skipped.
- **Window check:** it already sets `XDG_DATA_HOME` to a temporary folder, so your real log is untouched. Each run that copies must leave exactly one record, and the `Esc` run none. The search for the marker word skips only that log file, so it still catches messages saved anywhere else.

The prompt and model settings don't change, so the model scores don't need rerunning.
