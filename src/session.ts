import { ConvertError } from "./errors";
import { containsWords, mergeEdit } from "./merge";

export type Edit = { franco: string; before: string; after: string };

// What the message log keeps about one message.
export type MessageRecord = { franco: string; edits: Edit[]; raw: string; shown: string; copied: string };

export type View =
  | { state: "empty" }
  | { state: "pending"; arabic?: string }
  | { state: "ready"; arabic: string }
  | { state: "error"; message: string };

const MODEL_SERVICE = "franco-model";

function errorMessage(err: unknown): string {
  if (err instanceof ConvertError) {
    switch (err.kind) {
      case "loading":
        return "Loading the model…";
      case "not-running":
        return `The model isn't running. Start it with: systemctl --user start ${MODEL_SERVICE}`;
      case "too-long":
      case "cut-off":
        return "Too long to convert";
      case "timeout":
        return "The model didn't answer in time";
      case "failed":
        return `Couldn't convert: ${err.message}`;
    }
  }
  return `Couldn't convert: ${err instanceof Error ? err.message : String(err)}`;
}

export class Session {
  private readonly convert: (
    text: string,
    signal: AbortSignal,
    example?: [string, string],
  ) => Promise<string>;
  private readonly onView: (v: View, enterWaiting: boolean) => void;
  private readonly retryMs: number;

  private initialized = false;
  private closed = false;
  private text = "";
  private view: View = { state: "empty" };
  private enterWaiting = false;
  private lastArabic: string | undefined;
  private readyText: string | undefined;
  private readyBefore: string | undefined;
  private readyRaw: string | undefined;
  private edits: (Edit & { raw: string })[] = [];

  private inFlight: AbortController | undefined;
  private inFlightText: string | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private waiter: ((result: string | null) => void) | undefined;

  constructor(
    convert: (text: string, signal: AbortSignal, example?: [string, string]) => Promise<string>,
    onView: (v: View, enterWaiting: boolean) => void,
    opts?: { retryMs?: number },
  ) {
    this.convert = convert;
    this.onView = onView;
    this.retryMs = opts?.retryMs ?? 1000;
  }

  setText(text: string): void {
    if (this.closed) return;
    if (this.initialized && text === this.text) return;

    if (!text.trim()) {
      this.edits = [];
    } else if (
      this.readyText !== undefined &&
      this.readyBefore !== undefined &&
      this.readyRaw !== undefined &&
      this.lastArabic !== undefined
    ) {
      if (!this.lastArabic.trim()) {
        this.edits = [];
        this.lastArabic = undefined;
      } else if (this.lastArabic !== this.readyBefore) {
        this.edits.push({
          franco: this.readyText,
          before: this.readyBefore,
          after: this.lastArabic,
          raw: this.readyRaw,
        });
      }
    }

    this.initialized = true;
    this.text = text;

    this.abortInFlight();
    this.clearRetry();
    this.readyText = undefined;
    this.readyBefore = undefined;
    this.readyRaw = undefined;
    this.enterWaiting = false;
    this.resolveWaiter(null);

    if (!text.trim()) {
      this.lastArabic = undefined;
      this.view = { state: "empty" };
    } else if (this.edits.at(-1)?.franco === text) {
      const undone = this.edits.pop()!;
      this.readyText = text;
      this.readyBefore = undone.before;
      this.readyRaw = undone.raw;
      this.lastArabic = undone.after;
      this.view = { state: "ready", arabic: undone.after };
    } else {
      this.view =
        this.lastArabic !== undefined
          ? { state: "pending", arabic: this.lastArabic }
          : { state: "pending" };
    }
    this.emit();
  }

  convertNow(): void {
    if (this.closed || !this.text.trim()) return;
    if (this.readyText === this.text) return;
    if (this.inFlightText === this.text) return;
    this.clearRetry();
    this.startConversion(this.text);
  }

  edit(arabic: string): void {
    if (this.closed || this.readyText !== this.text || this.lastArabic === undefined) return;
    this.lastArabic = arabic;
    this.view = { state: "ready", arabic };
  }

  message(): MessageRecord | null {
    if (
      this.readyText !== this.text ||
      this.readyRaw === undefined ||
      this.readyBefore === undefined ||
      !this.lastArabic?.trim()
    ) {
      return null;
    }
    return {
      franco: this.text,
      edits: this.edits.map(({ franco, before, after }) => ({ franco, before, after })),
      raw: this.readyRaw,
      shown: this.readyBefore,
      copied: this.lastArabic,
    };
  }

  take(): Promise<string | null> {
    if (this.closed || !this.text.trim()) {
      return Promise.resolve(null);
    }
    if (this.readyText === this.text && this.lastArabic !== undefined) {
      return Promise.resolve(this.lastArabic.trim() ? this.lastArabic : null);
    }

    this.resolveWaiter(null);
    return new Promise<string | null>((resolve) => {
      this.waiter = resolve;
      this.enterWaiting = true;
      this.emit();
      if (this.inFlightText !== this.text && !this.retryTimer) {
        this.startConversion(this.text);
      }
    });
  }

  escape(): boolean {
    if (this.enterWaiting) {
      this.enterWaiting = false;
      this.resolveWaiter(null);
      this.emit();
      return false;
    }
    return true;
  }

  close(): void {
    this.closed = true;
    this.abortInFlight();
    this.clearRetry();
    this.enterWaiting = false;
    this.resolveWaiter(null);
  }

  private startConversion(target: string): void {
    const controller = new AbortController();
    this.inFlight = controller;
    this.inFlightText = target;

    const latest = this.edits.at(-1);
    const example: [string, string] | undefined = latest ? [latest.franco, latest.after] : undefined;

    this.convert(target, controller.signal, example).then(
      (raw) => {
        if (this.closed || controller.signal.aborted || this.inFlight !== controller || this.text !== target) {
          return;
        }
        let arabic = raw;
        for (const edit of this.edits) {
          if (containsWords(target, edit.franco)) {
            arabic = mergeEdit(edit.before, edit.after, arabic);
          }
        }
        this.inFlight = undefined;
        this.inFlightText = undefined;
        this.readyText = target;
        this.readyBefore = arabic;
        this.readyRaw = raw;
        this.lastArabic = arabic;
        this.view = { state: "ready", arabic };
        this.enterWaiting = false;
        this.emit();
        this.resolveWaiter(arabic);
      },
      (err) => {
        if (this.closed || controller.signal.aborted || this.inFlight !== controller || this.text !== target) {
          return;
        }
        this.inFlight = undefined;
        this.inFlightText = undefined;

        if (err instanceof ConvertError && err.kind === "loading") {
          this.view = { state: "error", message: errorMessage(err) };
          this.emit();
          this.retryTimer = setTimeout(() => {
            this.retryTimer = undefined;
            if (!this.closed && this.text === target) {
              this.convertNow();
            }
          }, this.retryMs);
          return;
        }

        this.view = { state: "error", message: errorMessage(err) };
        this.enterWaiting = false;
        this.emit();
        this.resolveWaiter(null);
      },
    );
  }

  private emit(): void {
    this.onView(this.view, this.enterWaiting);
  }

  private abortInFlight(): void {
    if (this.inFlight) {
      const controller = this.inFlight;
      this.inFlight = undefined;
      this.inFlightText = undefined;
      controller.abort();
    }
  }

  private clearRetry(): void {
    if (this.retryTimer !== undefined) {
      clearTimeout(this.retryTimer);
      this.retryTimer = undefined;
    }
  }

  private resolveWaiter(result: string | null): void {
    if (this.waiter) {
      const resolve = this.waiter;
      this.waiter = undefined;
      resolve(result);
    }
  }
}
