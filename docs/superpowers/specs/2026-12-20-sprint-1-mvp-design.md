# Sprint 1 design: the popup MVP

Status: approved. Date: 2026-12-20. Updated after the Electrobun and Electron trials and two reviews.

## Why

You write to people in Egyptian Arabic without an Arabic keyboard. The conversion already works well in tests, but there is no tool around it.

The project starts as a personal tool, then grows to a few users, then to a community tool on several operating systems. It grows in sprints, and only the next sprint is planned in detail. Mobile is not a target yet.

Sprint 1 gives you something you can use every day on this machine.

## What you get

Press a hotkey in any app. A small box opens on the active screen, ready to type in.

```
┌──────────────────────────────────────────────
│ 5od balak men nafsak w sallemly 3ala 3ammo
│ ──────────────────────────────────────────
│ خد بالك من نفسك وسلملي على عمو
└─ Enter: copy · Shift+Enter: new line · Esc: close
```

The Arabic appears when you pause typing. Enter copies it and closes the box. You paste it yourself.

## Goals

- Go from hotkey to Arabic on the clipboard without touching the mouse.
- Make it possible to add other ways of converting later without changing the popup or the test.
- Make the test run the same code as the popup, so its scores describe the real tool.

## Not in Sprint 1

- Pasting for you, or converting text inside other apps
- Any backend other than Gemma 26B
- A settings screen, plug-ins or automatic switching between backends
- Unloading the model when idle
- Windows, macOS, other Linux desktops, or an installer for other people
- The final name. "franco" is used for now and can change.

## What would make it a failure

- It copies something wrong without you noticing: an old result, a cut-off message or an error text.
- You lose what you typed.
- Your messages leave this machine or are saved to a file. (Copied messages are now saved to a local file: see `2026-12-26-message-log-design.md`. They still never leave this machine.)
- It is slow enough that you stop reaching for it.

## Approaches considered

**How you reach it**

| Option | Trade-off |
|---|---|
| **Popup box (picked)** | You see the result before using it, and most of it can be reused on other systems. You type in a separate box. |
| Convert in place | Feels smoother, but you can't check first, and it depends on simulated copy and paste in every app. Can be added later. |
| Input method | Fits in best, but must be rebuilt for each operating system, and the model needs whole sentences. |

**How backends connect**

| Option | Trade-off |
|---|---|
| **Whole message in, whole message out (picked)** | Works for a language model, a dictionary with a probability model, or a mix. Each backend handles context itself. |
| Word by word | Simple for a dictionary, but loses context. `men` can be من or the English "men". |
| Separate plug-in programs | Most flexible, but too much machinery for one backend. |

**What it's built with**

| Option | What we found |
|---|---|
| **TypeScript with Electron (picked)** | Tried on this desktop. Runs directly on Wayland, ready to type in about 0.25 seconds, fits your 1.25 scaling and opens where KDE puts it, with no workarounds. About 100 MB to download later, and about 250 MB of memory while open. |
| TypeScript with Electrobun | Tried on this desktop. Half the download size, but runs through X11 and needed three workarounds: keyboard focus, window size and a KDE-only way to find the active screen. Some Arabic words sat slightly low on the line. |
| Python with PySide6 | The first proposal. Reuses the Python test as is, but packaging for Windows and macOS is harder, and the page and converter couldn't later move into a browser extension. |
| TypeScript with Tauri | Not tried. Needs Rust, and uses the same web engine on Linux as Electrobun. |

## The parts

```
popup page ── main process ─┐
                            ├─ convert(message) ── language model backend ── llama-server (Gemma)
test ───────────────────────┘
```

| Path | What it does |
|---|---|
| `package.json` | Dependencies and commands. License `LicenseRef-MITNC-1.0`. |
| `src/convert.ts` | `convert(text, backend = "llm")`, and the short list of backends |
| `src/llm.ts` | The prompt, the 3 examples and the call to the model server |
| `src/main.ts` | Electron's main process: the window, copying, and calls to `convert()` |
| `src/preload.ts` | The narrow bridge between the page and the main process |
| `src/popup/` | The page: HTML, CSS and its script |
| `eval/run.ts` | The test, moved from `eval/run.py` |
| `linux/` | The background service, the hotkey entry and a short setup script for this machine |

Bun installs the packages, runs the test and the automated tests, and bundles the code Electron loads. Electron 45 no longer downloads its program during installation, so that is a separate step: `bunx install-electron`.

`.gitignore` gains `node_modules/` and the bundle output folder.

When bundling, `main.ts` and `preload.ts` target Node, with `electron` left out of the bundle. The preload script imports only `electron`, so the page can run sandboxed.

### Converter

- A backend is a function that takes the message and returns the converted message. If it can't, it throws an error with a short reason that can be shown to you.
- The prompt and examples move out of `eval/run.py` into `src/llm.ts`, unchanged. They then exist in one place only.
- Thinking stays off and temperature stays 0.
- **Length limit:** the answer may be at most about as many tokens as the message has characters, and never fewer than 64. Gemma uses roughly one token per 4 characters here, so this leaves plenty of room without letting a runaway answer go on for long.
- **Longest message:** about 5,000 characters (roughly 900 words), so the prompt, message and answer fit in the server's 8,192 tokens. Longer messages get "Too long to convert" before anything is sent.
- If the model stops at the length limit (`finish_reason` is `"length"`), that is an error. Cut-off text is never returned.
- **Telling loading from not running:** a refused connection means the server isn't running. A 503 means it's still loading. Both were seen on this machine: refused, then 503 for about 4.7 seconds, then ready.
- **Cancelling:** `convert()` accepts an abort signal, and every request has a time limit, so nothing can wait forever. When a request is abandoned, the server cancels it. In a test, a short message right after an abandoned long one took 0.65 seconds instead of waiting about 9 seconds.
- Each request sends the server's key (see Privacy).
- It uses only what Bun and Electron's Node both provide, such as `fetch`, so the test doesn't need Electron.
- The language model backend also accepts a server address, its own examples and model options. The popup uses the defaults. The test passes its own, so it can still compare models and example counts.
- If the long-message test shows line breaks being lost, the backend converts line by line. Blank lines are then kept as they are and never sent. The cost is that one line can't use another line's context, such as who is being spoken to.

### The test moves to TypeScript

- `eval/run.ts` does everything `eval/run.py` does, including the `prefill` mode used for some other models, and prints the same summary lines. It still writes `eval/out-<tag>-<count>.json`, which `.gitignore` already covers.
- **The scoring must give identical results.** The 216 saved answers in `eval/results/` record how many words each got wrong. The new scorer must reproduce every one of those numbers exactly before it is used. The Python scorer already does. Watch for `\w`: in Python it matches Arabic letters, but in JavaScript it never does. Use Unicode classes such as `[\p{L}\p{N}_]` with the `u` flag, or a literal copy would drop every Arabic word.
- `eval/go.sh` runs `bun eval/run.ts` instead of Python. The README command stays the same.
- The "before" scores are taken with the Python test before it is removed.

### Popup

- **Opening:** each hotkey press starts the app, and it exits when the box closes. Only one box can be open, using Electron's single-instance lock. In the trial, a second press opened a second box.
- **Second press:** brings the open box forward and gives it the keyboard. On Wayland, KDE may refuse to hand over the keyboard to an app that didn't just start. If so, the box at least comes forward.
- **Appearing:** the window stays hidden until its page is ready, then appears with the cursor in the text field.
- **Where:** KDE places it on the active screen. The app doesn't position itself, since Wayland doesn't allow that. If KDE turns out not to follow the active screen, a small KWin script can move it there.
- **Window:** no title bar. You drag it by its edges and footer, not by the text field or the Arabic. It runs directly on Wayland.
- **Keys:** Esc and Enter work wherever the cursor is. After a drag, the cursor goes back to the text field. Selecting in the Arabic doesn't pull the cursor back, so the selection stays.
- **Selecting text:** you can select part of the Arabic with the mouse and copy it with Ctrl+C. The box stays open, so you can copy another part or close it with Esc. Enter still copies the whole result and closes.
- **Size:** fits its contents, growing with extra lines up to a limit, then the text field scrolls.
- **Converting:** it starts after a pause of about 0.3 seconds. Only one request runs at a time. If you type more, the running request is cancelled and the newest text is sent instead. A box with only spaces or line breaks counts as empty and sends nothing.
- **Showing:** a result only counts if it matches the text in the box right now. While it is out of date, it is dimmed.
- **Enter:** copies the result for the current text. If that isn't ready, it waits for it, then copies and closes. This includes waiting for the model to load. With an empty box it does nothing. Long messages take a while: about 9 seconds for 400 words in the test.
- **While Enter is waiting:** the footer changes to "Copies when ready · Esc: stop waiting", so you can see that Enter was noticed. Esc then stops only the waiting. The box stays open with your text, the Arabic still appears when it's ready, and nothing is copied until you press Enter again. Editing the text also stops the waiting.
- **Esc:** otherwise closes the box and leaves the clipboard alone.
- **Text direction:** the text field and the Arabic each take their direction from their own first letter, as most chat apps do. No hidden direction marks are added to the copied text.
- **Copying:** uses Electron's clipboard. In the trial the copied text was still there after the app closed. If that fails in real use, it falls back to `wl-copy`, with the text sent through standard input.
- **Typing never freezes** while the model is working.
- The waiting, matching and copying rules live in one small module that can be tested without a window.

### Model server

- `llama-server` runs as a background service for your user, starts at login and restarts if it crashes.
- It listens on `127.0.0.1` only, on port 18095. It requires a key and has its built-in chat page turned off (`--api-key-file`, `--no-ui`). The test uses 18094, so both can run together, at the cost of a second 14 GB.
- It keeps Gemma loaded, using about 14 GB all the time.
- It uses the same model settings as the test.
- The setup script fills in this machine's folder paths, so they aren't stored in the repo.

### Hotkey

- `Meta+F`, set by a `.desktop` entry, the method that worked in the trial. You can change it in System Settings.

## When something goes wrong

| Situation | What the box shows |
|---|---|
| Model still loading | "Loading the model…", and it converts by itself when ready |
| Server not running | "The model isn't running", with the command that starts it |
| Message too long | "Too long to convert", with your text kept |
| Copying fails | "Couldn't copy", and the box stays open |

An error is never copied. If Enter was pressed while the model was loading, it keeps waiting and copies the result once there is one. In the other cases Enter copies nothing.

## Privacy

- Messages go only to the model server on this machine. The page itself has no network access. Only the main process talks to the server.
- **The model server needs a key.** Without one, any website open in your browser could send it requests and read the answers. A test on this machine showed that it allows requests from any website by default. The setup script creates a random key in a file only you can read. The service and the app both read it from there, so it never appears in the process list. With the key set, requests without it were refused, and only the `/health` status stays open.
- **Spell checking is turned off.** In the trial, Electron downloaded an English dictionary from the internet by itself. It would also underline every Franco word. Turning it off in the window's settings isn't enough: the dictionary still downloaded in 4 of 4 fresh runs. Emptying the list of spell-check languages at startup stops it.
- The page can't use Node or load anything from outside the app. This is enforced in two places: a content security policy in the page, and the main process blocking any request that isn't for the app's own files. That block doesn't see Electron's own downloads, such as the dictionary. So Electron's internet name lookups are turned off too, which catches anything else that might connect by name. The model server isn't affected, because the main process calls it by its number, `127.0.0.1`. With both fixes, 3 of 3 fresh runs made no outside connection.
- Nothing is saved on purpose. Electron keeps a profile folder, and we check that no message text ends up there. The server log is checked too. (Copied messages are now saved to a local file: see `2026-12-26-message-log-design.md`. They still never leave this machine.)
- KDE's clipboard history may keep what you copy, as with any copied text.

## Testing

1. Recheck the 216 saved answers with the new scorer, as above. Then run the README test before and after the move. The scores should match within a point or two.
2. Add a third test set with long and multi-line messages. The current sentences are 12 words at most and none has a line break. The test also checks that line breaks are kept. Like the others, this set is written by an AI assistant, so it is only a guide.
3. Automated tests for the converter and the popup rules: old results are never copied, Enter waits, Esc stops the waiting without closing, errors never reach the clipboard.
4. A check that the app opens no network connection except to `127.0.0.1`. The dictionary download was only found by chance.
5. Window checks in a hidden KDE session (`kwin_wayland --virtual`). These cover how fast it opens, whether it has the keyboard and whether Esc works, without touching your desktop. The trials used this.
6. A manual check on your desktop, since these can't be confirmed any other way:
   - the hotkey opens the box and you can type straight away
   - selecting part of the Arabic and pressing Ctrl+C copies just that part. The app has no menu, and Electron sometimes relies on one for copy shortcuts.
   - after dragging the box, Esc and Enter still work without clicking. Electrobun needed a fix for this, and it wasn't rechecked in Electron.
   - a second press while the box is open brings it forward
   - it opens on your second screen when that is active. Both trial presses opened on the main screen, so this is unconfirmed.
   - the copied text is still there after the box closes, and pastes correctly into an app you use

## Done when

- The hotkey opens a box you can type in within about half a second. The trial took about 0.25 seconds. If the real app is too slow, it stays running in the background instead. That mode was only tried in the hidden session, so on your desktop KDE might not give it the keyboard when it reappears.
- A normal sentence shows its Arabic within about a second of pausing.
- The test scores are within a point or two of today's.
- You have used it for real messages and noted what it got wrong. That list decides Sprint 2.

## Docs to update when it's built

- `README.md`: status, how to install and use it, layout, the new test command and test set.
- `AGENTS.md`: the popup, TypeScript with Electron, Bun and the shared `convert()` are now decided. The name is still open. The machine notes gain the hidden KDE session for testing.

## Later sprints

A direction, not a plan. Reorder after each sprint.

2. **Smoother, for you:** paste automatically, fix what real use shows, test Gemma 12B and E4B.
3. **First users, on Linux:** simple install, choice of model size or server, a check on GNOME. If the smaller models fall short, a dictionary with a probability model comes here.
4. **Community:** Windows and macOS, installers. Shipping Electron means including its license notices.

Later still, the same page and converter could become a browser extension.

## Who decided what

**You decided:** personal use first, then a wider community in sprints; room for several kinds of backend; the popup; this Sprint 1 scope; TypeScript with Electron, after trying it against Electrobun; selecting part of the Arabic; Enter waiting while the model loads, with a status and a way to stop it; approval of this design, including the proposals below.

**My proposals, please check:**

- Bun to install packages, run tests and bundle the code. It's installed, runs TypeScript directly and is what you asked about.
- Moving the test to TypeScript, so there is one copy of the prompt.
- Opening fresh on each press rather than staying in the background.
- `Meta+F` as the hotkey.
- Converting while you type, so you press Enter once instead of twice.
- Keeping the model loaded all the time for now.
- The Arabic in the box can't be edited. To fix a word, you change the Franco.
- The length rules above: about 5,000 characters in, and an answer limit that grows with the message.

**Left to the builder:** styling, exact wording of messages, exact pause length, the exact length numbers, the request time limit, the height limit, how the setup script is written.

## Appendix: what the trials used

The trial code was thrown away. These are the details worth keeping.

**Hidden KDE session.** It runs apart from your desktop and can't take your keyboard.

```bash
env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_ACTIVATION_TOKEN -u DESKTOP_STARTUP_ID \
  XDG_CONFIG_HOME=$SCRATCH/config XDG_CACHE_HOME=$SCRATCH/cache XDG_DATA_HOME=$SCRATCH/data \
  KWIN_SCREENSHOT_NO_PERMISSION_CHECKS=1 \
  timeout 90 dbus-run-session -- kwin_wayland --virtual --output-count 2 --xwayland \
    --no-lockscreen --no-global-shortcuts --socket franco-test-0 \
    --width 1500 --height 1000 --exit-with-session ./checks.sh
```

- Inside `checks.sh`, `kscreen-doctor output.1.scale.1.25 output.2.scale.1.25` sets your scaling. The `--scale` option had no effect with `--virtual`.
- For X11 apps, `echo "Xft.dpi: 120" | xrdb -merge` matches your font scaling.
- `spectacle -b -n -f -o shot.png` takes a screenshot.
- The session has no keyboard, so key presses were sent from inside the page.
- Each run takes about 10 to 30 seconds.
- Unix socket paths must stay under 108 characters. The scratch folder was too deep for one.

**Hotkey entry.** This file in `~/.local/share/applications/`, followed by `kbuildsycoca6`, registered `Meta+F` without a re-login:

```ini
[Desktop Entry]
Type=Application
Name=franco
Exec=/absolute/path/to/launcher
NoDisplay=true
StartupNotify=true
X-KDE-Shortcuts=Meta+F
```

To check it registered: `busctl --user call org.kde.kglobalaccel /component/<file name with - and . as _> org.kde.kglobalaccel.Component allShortcutInfos`.

**Electron window.** Electron 45.8.2. It ran on Wayland by default.

- Window options: `frame: false`, `resizable: false`, `show: false`, `backgroundColor` matching the page, and a preload script.
- It was shown on `ready-to-show`, then the page put the cursor in the text field.
- Dragging used `-webkit-app-region: drag` on the body and `no-drag` on the text field.
- Keys were listened for on `window`. When the text field lost the cursor, it took it back.
- `app.setPath("userData", …)` kept the profile in the scratch folder.

**Measured on your desktop:** ready to type in 0.25 and 0.26 seconds, at 1.25 scaling on the main screen.

