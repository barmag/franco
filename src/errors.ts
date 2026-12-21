export type ErrorKind =
  | "not-running"
  | "loading"
  | "too-long"
  | "cut-off"
  | "timeout"
  | "failed";

export class ConvertError extends Error {
  kind: ErrorKind;

  constructor(kind: ErrorKind, message: string) {
    super(message);
    this.name = "ConvertError";
    this.kind = kind;
  }
}
