# franco

Type Egyptian Arabic in Latin letters (Franco / Arabizi) and get Arabic script, using a model that runs on your own machine.

```
5od balak men nafsak w sallemly 3ala 3ammo
خد بالك من نفسك وسلملي على عمو

3amalt push lel code 3ala GitHub bas el tests lessa betfail
عملت push لل code على GitHub بس ال tests لسه بتfail
```

**Status:** boilerplate. The model is chosen and tested. The tool itself is not designed or built yet.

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

## Run the test

Needs a llama.cpp build at `~/code/llama.cpp-qwen4/build-vulkan` and the model in `~/models/gemma-4-26b-a4b-it-qat`.

```bash
SETS="set.json set2.json" RUNS='gemma|{"enable_thinking":false,"shots":3}' \
  eval/go.sh 18094 gemma \
  -m ~/models/gemma-4-26b-a4b-it-qat/gemma-4-26B-A4B-it-qat-UD-Q4_K_XL.gguf
```

This starts a temporary server, runs both sets, prints the scores and stops the server.

## Layout

| Path | What it is |
|---|---|
| `AGENTS.md` | Instructions for AI coding agents |
| `CLAUDE.md` | Points Claude Code to `AGENTS.md` |
| `LICENSE` | MITNC-1.0 license text |
| `eval/set.json`, `eval/set2.json` | Test sentences with accepted answers, separated by `\|` |
| `eval/shots.json` | 17 extra examples for the prompt (3 more are in `run.py`) |
| `eval/run.py`, `eval/go.sh` | Prompt, scoring and test runner |
| `eval/results/` | Saved model answers |

## Not decided yet

- How it works day to day: a popup box, converting text in place, or both
- Language and UI toolkit
- Final name

## License

[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE), from [the-shop/mitnc](https://github.com/the-shop/mitnc). It has MIT-style terms for everyone except Anthropic, PBC and its affiliates. It is source-available, not an OSI-approved open source license.
