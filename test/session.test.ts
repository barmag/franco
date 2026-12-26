import { expect, test } from "bun:test";
import { ConvertError } from "../src/errors";
import { Session, type View } from "../src/session";

type DeferredCall = {
  text: string;
  signal: AbortSignal;
  example?: [string, string];
  resolve: (value: string) => void;
  reject: (err: unknown) => void;
};

function makeHarness(opts?: { retryMs?: number }) {
  const calls: DeferredCall[] = [];
  const events: { view: View; enterWaiting: boolean }[] = [];

  const convert = (text: string, signal: AbortSignal, example?: [string, string]) =>
    new Promise<string>((resolve, reject) => {
      calls.push({ text, signal, example, resolve, reject });
    });

  const session = new Session(
    convert,
    (view, enterWaiting) => {
      events.push({ view, enterWaiting });
    },
    opts,
  );

  const last = () => events[events.length - 1];
  const flush = () => new Promise<void>((r) => setTimeout(r, 0));
  return { session, calls, events, last, flush };
}

test("whitespace-only is empty and sends nothing", async () => {
  const h = makeHarness();
  h.session.setText("  \n ");
  h.session.convertNow();
  expect(h.calls.length).toBe(0);
  expect(h.last()?.view).toEqual({ state: "empty" });
  expect(await h.session.take()).toBeNull();
  expect(h.calls.length).toBe(0);
});

test("newest text wins: older request is aborted", () => {
  const h = makeHarness();
  h.session.setText("a");
  h.session.convertNow();
  expect(h.calls.length).toBe(1);
  h.session.setText("b");
  expect(h.calls[0].signal.aborted).toBe(true);
});

test("a late result for old text is never shown or taken", async () => {
  const h = makeHarness();
  h.session.setText("a");
  h.session.convertNow();
  h.session.setText("b");
  h.calls[0].resolve("أ");
  await h.flush();
  expect(h.events.some((e) => e.view.state === "ready" && e.view.arabic === "أ")).toBe(false);

  const p = h.session.take();
  expect(h.calls.length).toBe(2);
  expect(h.calls[1].text).toBe("b");
  h.calls[1].resolve("ب");
  expect(await p).toBe("ب");
});

test("take() converts immediately when nothing started", async () => {
  const h = makeHarness();
  h.session.setText("x");
  const p = h.session.take();
  expect(h.calls.length).toBe(1);
  expect(h.calls[0].text).toBe("x");
  h.calls[0].resolve("إكس");
  expect(await p).toBe("إكس");
});

test("take() waits for the running conversion of the same text", async () => {
  const h = makeHarness();
  h.session.setText("x");
  h.session.convertNow();
  const p = h.session.take();
  expect(h.calls.length).toBe(1);
  h.calls[0].resolve("إكس");
  expect(await p).toBe("إكس");
});

test("take() returns null on error and nothing to copy", async () => {
  const h = makeHarness();
  h.session.setText("x");
  const p = h.session.take();
  h.calls[0].reject(new ConvertError("not-running", "down"));
  expect(await p).toBeNull();
  expect(h.last()?.view).toEqual({
    state: "error",
    message: "The model isn't running. Start it with: systemctl --user start franco-model",
  });
});

test("close() during take() resolves null and aborts", async () => {
  const h = makeHarness();
  h.session.setText("x");
  const p = h.session.take();
  h.session.close();
  expect(h.calls[0].signal.aborted).toBe(true);
  expect(await p).toBeNull();
});

test("loading retries until ready", async () => {
  const h = makeHarness({ retryMs: 1 });
  h.session.setText("x");
  const p = h.session.take();
  h.calls[0].reject(new ConvertError("loading", "Loading"));
  await h.flush();
  expect(h.last()?.view).toEqual({ state: "error", message: "Loading the model…" });
  expect(h.last()?.enterWaiting).toBe(true);

  await Bun.sleep(15);
  expect(h.calls.length).toBe(2);
  h.calls[1].resolve("تمام");
  expect(await p).toBe("تمام");
  expect(h.last()?.view).toEqual({ state: "ready", arabic: "تمام" });
  expect(h.last()?.enterWaiting).toBe(false);
});

test("an edit or close() cancels a waiting retry", async () => {
  const h1 = makeHarness({ retryMs: 10 });
  h1.session.setText("a");
  h1.session.convertNow();
  h1.calls[0].reject(new ConvertError("loading", "Loading"));
  await h1.flush();
  h1.session.setText("b");
  await Bun.sleep(30);
  expect(h1.calls.filter((c) => c.text === "a").length).toBe(1);

  const h2 = makeHarness({ retryMs: 10 });
  h2.session.setText("a");
  h2.session.convertNow();
  h2.calls[0].reject(new ConvertError("loading", "Loading"));
  await h2.flush();
  h2.session.close();
  await Bun.sleep(30);
  expect(h2.calls.length).toBe(1);
});

test("same text twice does not convert twice after success", async () => {
  const h = makeHarness();
  h.session.setText("a");
  h.session.convertNow();
  h.calls[0].resolve("أ");
  await h.flush();
  h.session.convertNow();
  expect(h.calls.length).toBe(1);
  expect(await h.session.take()).toBe("أ");
  expect(h.calls.length).toBe(1);
});

test("same text converts again after an error", async () => {
  const h = makeHarness();
  h.session.setText("a");
  h.session.convertNow();
  h.calls[0].reject(new ConvertError("not-running", "down"));
  await h.flush();

  const p = h.session.take();
  expect(h.calls.length).toBe(2);
  h.calls[1].resolve("أ");
  expect(await p).toBe("أ");
});

test("editing while Enter waits cancels that Enter", async () => {
  const h = makeHarness();
  h.session.setText("a");
  const p = h.session.take();
  h.session.setText("b");
  expect(await p).toBeNull();
  expect(h.last()?.enterWaiting).toBe(false);
});

test("escape() while Enter waits stops only the waiting", async () => {
  const h = makeHarness();
  h.session.setText("a");
  const p = h.session.take();
  expect(h.session.escape()).toBe(false);
  expect(await p).toBeNull();
  expect(h.calls[0].signal.aborted).toBe(false);
  expect(h.last()?.enterWaiting).toBe(false);

  h.calls[0].resolve("أ");
  await h.flush();
  expect(h.last()?.view).toEqual({ state: "ready", arabic: "أ" });
  expect(h.session.escape()).toBe(true);
});

test("escape() works the same while the model is loading", async () => {
  const h = makeHarness({ retryMs: 1 });
  h.session.setText("a");
  const p = h.session.take();
  h.calls[0].reject(new ConvertError("loading", "Loading"));
  await h.flush();

  expect(h.session.escape()).toBe(false);
  expect(await p).toBeNull();
  expect(h.last()?.enterWaiting).toBe(false);

  await Bun.sleep(15);
  expect(h.calls.length).toBe(2);
  h.calls[1].resolve("أ");
  await h.flush();
  expect(h.last()?.view).toEqual({ state: "ready", arabic: "أ" });
  expect(h.last()?.enterWaiting).toBe(false);
});

test("enterWaiting is true only while Enter waits", async () => {
  // result
  const h1 = makeHarness();
  h1.session.setText("a");
  const p1 = h1.session.take();
  expect(h1.last()?.enterWaiting).toBe(true);
  h1.calls[0].resolve("أ");
  await p1;
  expect(h1.last()?.enterWaiting).toBe(false);

  // error
  const h2 = makeHarness();
  h2.session.setText("a");
  const p2 = h2.session.take();
  expect(h2.last()?.enterWaiting).toBe(true);
  h2.calls[0].reject(new ConvertError("too-long", "long"));
  await p2;
  expect(h2.last()?.enterWaiting).toBe(false);
  expect(h2.last()?.view).toEqual({ state: "error", message: "Too long to convert" });

  // edit
  const h3 = makeHarness();
  h3.session.setText("a");
  const p3 = h3.session.take();
  expect(h3.last()?.enterWaiting).toBe(true);
  h3.session.setText("b");
  await p3;
  expect(h3.last()?.enterWaiting).toBe(false);

  // escape
  const h4 = makeHarness();
  h4.session.setText("a");
  const p4 = h4.session.take();
  expect(h4.last()?.enterWaiting).toBe(true);
  h4.session.escape();
  await p4;
  expect(h4.last()?.enterWaiting).toBe(false);
});

async function readyHarness(arabic: string) {
  const h = makeHarness();
  h.session.setText("a");
  h.session.convertNow();
  h.calls[0].resolve(arabic);
  await h.flush();
  return h;
}

test("Enter copies the edited text, and the page is not redrawn", async () => {
  const h = await readyHarness("القيد");
  const before = h.events.length;
  h.session.edit("الصيد");
  expect(h.events.length).toBe(before);
  expect(await h.session.take()).toBe("الصيد");
  expect(h.calls.length).toBe(1);
});

test("line breaks in an edit are kept", async () => {
  const h = await readyHarness("أ");
  h.session.edit("أ\nب");
  expect(await h.session.take()).toBe("أ\nب");
});

test("an edit is ignored while converting", async () => {
  const h = await readyHarness("أ");
  h.session.setText("b");
  h.session.convertNow();
  h.session.edit("قديم");
  h.calls[1].resolve("ب");
  await h.flush();
  expect(await h.session.take()).toBe("ب");
});

test("an edit is ignored after an error", async () => {
  const h = makeHarness();
  h.session.setText("a");
  h.session.convertNow();
  h.calls[0].reject(new ConvertError("not-running", "down"));
  await h.flush();
  h.session.edit("قديم");
  const p = h.session.take();
  expect(h.calls.length).toBe(2);
  h.calls[1].resolve("أ");
  expect(await p).toBe("أ");
});

test("an emptied result copies nothing until something is typed", async () => {
  const h = await readyHarness("أ");
  h.session.edit(" \n");
  expect(await h.session.take()).toBeNull();
  expect(h.last()?.enterWaiting).toBe(false);
  expect(h.calls.length).toBe(1);
  h.session.edit("ب");
  expect(await h.session.take()).toBe("ب");
});

// Franco "a" gave القيد حلو and was fixed to الصيد حلو.
async function fixedHarness(opts?: { retryMs?: number }) {
  const h = makeHarness(opts);
  h.session.setText("a");
  h.session.convertNow();
  h.calls[0].resolve("القيد حلو");
  await h.flush();
  h.session.edit("الصيد حلو");
  return h;
}

test("a fix survives a change to the Franco, and Enter copies it", async () => {
  const h = await fixedHarness();
  h.session.setText("a b");
  const p = h.session.take();
  expect(h.calls[1].example).toEqual(["a", "الصيد حلو"]);
  h.calls[1].resolve("القيد حلو اوي");
  expect(await p).toBe("الصيد حلو اوي");
  expect(h.last()?.view).toEqual({ state: "ready", arabic: "الصيد حلو اوي" });
});

test("without edits no example is sent", async () => {
  const h = await readyHarness("أ");
  h.session.setText("b");
  h.session.convertNow();
  expect(h.calls[1].example).toBeUndefined();
});

test("an edit that is undone by hand is not kept", async () => {
  const h = await fixedHarness();
  h.session.edit("القيد حلو");
  h.session.setText("a b");
  h.session.convertNow();
  expect(h.calls[1].example).toBeUndefined();
});

test("changing the Franco back restores the edited text at once", async () => {
  const h = await fixedHarness();
  h.session.setText("a b");
  h.session.convertNow();
  h.session.setText("a");
  expect(h.last()?.view).toEqual({ state: "ready", arabic: "الصيد حلو" });
  h.session.convertNow();
  expect(h.calls.length).toBe(2);
  expect(await h.session.take()).toBe("الصيد حلو");

  h.session.setText("a c");
  h.session.convertNow();
  h.calls[2].resolve("القيد حلو ده");
  await h.flush();
  expect(await h.session.take()).toBe("الصيد حلو ده");
});

test("a second edit builds on the first", async () => {
  const h = await fixedHarness();
  h.session.setText("a b");
  h.session.convertNow();
  h.calls[1].resolve("القيد حلو قوي");
  await h.flush();
  h.session.edit("الصيد حلو اوي");
  h.session.setText("a b c");
  h.session.convertNow();
  expect(h.calls[2].example).toEqual(["a b", "الصيد حلو اوي"]);
  h.calls[2].resolve("القيد حلو قوي يا عم");
  await h.flush();
  expect(await h.session.take()).toBe("الصيد حلو اوي يا عم");
});

test("a later edit can reverse an earlier one", async () => {
  const h = await fixedHarness();
  h.session.setText("a b");
  h.session.convertNow();
  h.calls[1].resolve("القيد حلو اوي");
  await h.flush();
  h.session.edit("القيد حلو اوي");
  h.session.setText("a b c");
  h.session.convertNow();
  h.calls[2].resolve("القيد حلو اوي يا عم");
  await h.flush();
  expect(await h.session.take()).toBe("القيد حلو اوي يا عم");
});

test("a fix survives several changes and an error in between", async () => {
  const h = await fixedHarness();
  h.session.setText("a b");
  h.session.convertNow();
  h.calls[1].reject(new ConvertError("not-running", "down"));
  await h.flush();
  h.session.setText("a b c");
  h.session.convertNow();
  h.session.setText("a b c d");
  h.session.convertNow();
  expect(h.calls[3].example).toEqual(["a", "الصيد حلو"]);
  h.calls[3].resolve("القيد حلو يا عم");
  await h.flush();
  expect(await h.session.take()).toBe("الصيد حلو يا عم");
});

test("clearing the Franco forgets the edits", async () => {
  const h = await fixedHarness();
  h.session.setText(" ");
  h.session.setText("a b");
  h.session.convertNow();
  expect(h.calls[1].example).toBeUndefined();
  h.calls[1].resolve("القيد حلو اوي");
  await h.flush();
  expect(await h.session.take()).toBe("القيد حلو اوي");
});

test("deleting all the Arabic and changing the Franco starts fresh", async () => {
  const h = await fixedHarness();
  h.session.edit(" ");
  h.session.setText("a b");
  h.session.convertNow();
  expect(h.calls[1].example).toBeUndefined();
  h.calls[1].resolve("القيد حلو اوي");
  await h.flush();
  expect(await h.session.take()).toBe("القيد حلو اوي");
});

test("respelling a fixed word drops the fix", async () => {
  const h = makeHarness();
  h.session.setText("el9eed");
  h.session.convertNow();
  h.calls[0].resolve("القيد");
  await h.flush();
  h.session.edit("الصيد");
  h.session.setText("el2eed");
  h.session.convertNow();
  expect(h.calls[1].example).toEqual(["el9eed", "الصيد"]);
  h.calls[1].resolve("القيد");
  await h.flush();
  expect(await h.session.take()).toBe("القيد");
});

test("an added word does not carry into a different message", async () => {
  const h = makeHarness();
  h.session.setText("ana ray7 el beit");
  h.session.convertNow();
  h.calls[0].resolve("أنا رايح البيت");
  await h.flush();
  h.session.edit("أنا مش رايح البيت");
  h.session.setText("ana ray7 el shoghl bokra");
  h.session.convertNow();
  h.calls[1].resolve("أنا رايح الشغل بكرة");
  await h.flush();
  expect(await h.session.take()).toBe("أنا رايح الشغل بكرة");
});

test("an edit that was skipped is used again once its Franco is back", async () => {
  const h = await fixedHarness();
  h.session.setText("b");
  h.session.convertNow();
  h.calls[1].resolve("القيد حلو");
  await h.flush();
  expect(await h.session.take()).toBe("القيد حلو");
  h.session.setText("a c");
  h.session.convertNow();
  h.calls[2].resolve("القيد حلو ده");
  await h.flush();
  expect(await h.session.take()).toBe("الصيد حلو ده");
});

async function convertTo(h: ReturnType<typeof makeHarness>, franco: string, raw: string) {
  h.session.setText(franco);
  h.session.convertNow();
  h.calls.at(-1)!.resolve(raw);
  await h.flush();
}

test("record: nothing before a result, then an unedited message", async () => {
  const h = makeHarness();
  h.session.setText("ezayak");
  expect(h.session.message()).toBeNull();
  await convertTo(h, "ezayak ya 3am", "ازيك يا عم");
  expect(h.session.message()).toEqual({
    franco: "ezayak ya 3am", edits: [], raw: "ازيك يا عم", shown: "ازيك يا عم", copied: "ازيك يا عم",
  });
});

test("record: a last-turn edit shows only in copied", async () => {
  const h = makeHarness();
  await convertTo(h, "el mobile bayez", "ال mobile بايز");
  h.session.edit("ال mobile بايظ");
  expect(h.session.message()).toEqual({
    franco: "el mobile bayez", edits: [], raw: "ال mobile بايز", shown: "ال mobile بايز", copied: "ال mobile بايظ",
  });
});

const FIX = { franco: "el mobile bayez", before: "ال mobile بايز", after: "ال mobile بايظ" };

test("record: a carried-over fix keeps the earlier edit and the raw answer", async () => {
  const h = makeHarness();
  await convertTo(h, FIX.franco, FIX.before);
  h.session.edit(FIX.after);
  await convertTo(h, "el mobile bayez delwa2ty", "ال mobile بايز دلوقتي");
  expect(h.session.message()).toEqual({
    franco: "el mobile bayez delwa2ty",
    edits: [FIX],
    raw: "ال mobile بايز دلوقتي",
    shown: "ال mobile بايظ دلوقتي",
    copied: "ال mobile بايظ دلوقتي",
  });
});

test("record: going back restores the raw answer", async () => {
  const h = makeHarness();
  await convertTo(h, FIX.franco, FIX.before);
  h.session.edit(FIX.after);
  await convertTo(h, "el mobile bayez delwa2ty", "ال mobile بايز دلوقتي");
  h.session.setText(FIX.franco);
  expect(h.session.message()).toEqual({
    franco: FIX.franco, edits: [], raw: FIX.before, shown: FIX.before, copied: FIX.after,
  });
});

test("record: an edit put back leaves no trace", async () => {
  const h = makeHarness();
  await convertTo(h, FIX.franco, FIX.before);
  h.session.edit(FIX.after);
  h.session.edit(FIX.before);
  await convertTo(h, "el mobile bayez delwa2ty", "ال mobile بايز دلوقتي");
  expect(h.session.message()?.edits).toEqual([]);
});

test("record: clearing the box or emptying the Arabic drops earlier edits", async () => {
  const h = makeHarness();
  await convertTo(h, FIX.franco, FIX.before);
  h.session.edit(FIX.after);
  h.session.setText("");
  expect(h.session.message()).toBeNull();
  await convertTo(h, FIX.franco, FIX.before);
  expect(h.session.message()?.edits).toEqual([]);

  h.session.edit(FIX.after);
  await convertTo(h, "el mobile bayez delwa2ty", "ال mobile بايز دلوقتي");
  h.session.edit("");
  expect(h.session.message()).toBeNull();
  await convertTo(h, "ezayak", "ازيك");
  expect(h.session.message()?.edits).toEqual([]);
});
