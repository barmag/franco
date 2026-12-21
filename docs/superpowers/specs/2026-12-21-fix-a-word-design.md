# Fix a word in the popup

Status: approved. Date: 2026-12-21.

## Why

Sometimes one word comes out wrong. `el9eed felmaya el3ekrah` gives القيد instead of الصيد. The Sprint 1 design made the Arabic read-only and assumed you would change the Franco instead. That doesn't work here: `el9ed`, `elseed` and `elsayd` all still came out wrong.

You can edit Arabic, but you need an on-screen keyboard to type it.

## What you get

Click a word in the Arabic. The cursor goes there and KDE's on-screen Arabic keyboard opens. Fix the word, then press Enter to copy.

```
┌────────────────────────────────────────┐
│ el9eed felmaya el3ekrah                │
│ ────────────────────────────────────── │
│                 ال|يد في الماية العكرة │
│ Enter: copy · Shift+Enter: new line …  │
└────────────────────────────────────────┘
[ KDE's Arabic keyboard, bottom of screen ]
```

## Approaches considered

| Option | Trade-off |
|---|---|
| **Editable Arabic with KDE's keyboard (picked)** | Can fix anything, with a full Arabic layout and little to build. Opens by itself only on KDE, and covers the bottom of the screen. |
| Small Arabic keyboard inside the popup | Would also work on Windows and macOS later. More to build and maintain, and a much taller popup. |
| Click a word and pick a replacement | No typing, but the right word may not be listed. The model's own suggestions were mostly junk. |

## How it behaves

**Editing**

- You can edit the Arabic only when it matches the Franco in the box. While it is converting, or showing an error, it is read-only.
- Enter copies exactly what you see, including your edits. If you have deleted all the Arabic, Enter does nothing.
- Changing the Franco converts the whole message again and replaces your edits. (Replaced by [2026-12-21-keep-edits-design.md](2026-12-21-keep-edits-design.md).)
- Shift+Enter adds a line. Esc closes without copying. Both work the same as in the Franco field.
- Corrections aren't remembered.

**The keyboard**

- A click or double-click in the Arabic opens it. Dragging to select text doesn't, so selecting part and pressing Ctrl+C stays as it is now.
- Going back to the Franco field hides it.
- Enter on the on-screen keyboard does the same as Enter on your real one: it copies and closes.
- If the keyboard can't be opened, for example on another desktop, nothing is shown. You can still edit with a normal keyboard.

**If copying fails**

- "Couldn't copy" shows in the footer instead of replacing the Arabic, so your edits stay visible. Enter tries again.

## The parts

| Path | Change |
|---|---|
| `src/session.ts` | Accepts an edited version of the current result. Ignores it if the result is out of date. `take()` returns the edited text. |
| `src/keyboard.ts` (new) | Shows and hides KDE's keyboard. Failures are ignored. |
| `src/main.ts`, `src/preload.ts` | Pass edits and show/hide requests from the page. |
| `src/popup/` | The Arabic becomes a text field that is read-only unless a result is ready. |

The converter, prompt and examples don't change, so the test scores aren't affected.

The page must not rewrite the Arabic field in response to an edit, or the cursor would jump. The current rule that pulls the cursor back to the Franco field must allow it to stay in the Arabic, and still bring it back after the box is dragged.

## Checked before writing this

Tried with a throwaway window in a hidden KDE session, with real clicks on the on-screen keys:

- Electron needs no special options. Letters, backspace and Enter all arrived. Backspace and Enter arrive as normal key presses.
- Show: `busctl --user call org.kde.KWin /VirtualKeyboard org.kde.kwin.VirtualKeyboard forceActivate`
- Hide: `busctl --user set-property org.kde.KWin /VirtualKeyboard org.kde.kwin.VirtualKeyboard active b false`
- Each took about 10 ms or less.
- KDE moved a 480-pixel-high window up so the keyboard didn't cover it. This is why the keyboard opens when a click ends, not when it starts: the window could move during a drag.
- The keyboard went away when the window closed, and didn't reappear in the next app.
- Nothing needs restoring afterwards. `active` follows whichever text field has focus, and the saved keyboard setting didn't change.

Not tried yet: showing the keyboard on your real desktop. The hidden sessions started it with an extra option.

## Testing

0. Before building anything else, confirm that the show command opens the keyboard on your real desktop.
1. Automated tests for the rules: Enter copies the edited text, an edit to an out-of-date result is ignored, changing the Franco discards edits, and an emptied result copies nothing.
2. `linux/window-check.sh` gains a check that edits a result and copies it, and one that the keyboard opens and hides. The existing checks must still pass.
3. A manual check on your desktop: fix a real word with the on-screen keyboard on each screen, and copy part of the Arabic with Ctrl+C.

## Not included

- The `9` problem. The model read `9` as ق in 11 of the 14 `9` words tried. It is a separate fix, planned next.
- Suggested replacements, remembering corrections, and a keyboard built into the popup.

## Docs to update when it's built

- `README.md`: how to fix a word.
- `AGENTS.md`: KDE's on-screen keyboard is the decided way to type Arabic in the popup, with the two commands above.

## Who decided what

**You decided:** editing the Arabic directly, using KDE's keyboard, Enter copying your edits, Franco changes replacing them, and not remembering corrections.

**My proposals, please check:**

- Dragging to select doesn't open the keyboard.
- "Couldn't copy" moves to the footer.
- The Arabic is read-only while converting.

**Left to the builder:** styling, how the page tells a click from a drag, and making sure a double-click still selects the right word when KDE moves a tall popup.
