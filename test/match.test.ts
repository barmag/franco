import { expect, test } from "bun:test";
import { francoFor, matchWords } from "../src/match";

// The Franco for the Arabic words `part` inside `arabic`.
function find(franco: string, arabic: string, part: string) {
  const start = arabic.indexOf(part);
  return francoFor(matchWords(franco, arabic), start, start + part.length);
}

const dress = "3ayez 7ad yewarrini enn 50 ba3d eldiscount hatb2a nafs ellon beta3 el6aweela";
const dressAr = "عايز حد يوريني إن 50 بعد الـ discount هتبقى نفس اللون بتاع الـطويله؟";

test("finds the Franco word by sound", () => {
  expect(find(dress, dressAr, "الـطويله")).toBe("el6aweela");
  expect(find(dress, dressAr, "اللون")).toBe("ellon");
  expect(find(dress, dressAr, "بتاع")).toBe("beta3");
  expect(find(dress, dressAr, "50")).toBe("50");
});

test("one Franco word can be two Arabic words, and the other way round", () => {
  expect(find(dress, dressAr, "الـ discount")).toBe("eldiscount");
  expect(find("e7na fel balcona", "احنا في البلكونة", "البلكونة")).toContain("balcona");
  expect(find("shoft el code da", "شفت الcode ده", "الcode")).toBe("el code");
});

test("reads apostrophe letters and digraphs", () => {
  const ar = "شفت ناجي مع راجل غريب بياكل طبيخ";
  const fr = "shoft nagy m3a ragel 3'areeb beyakol 6abee5'";
  expect(find(fr, ar, "ناجي")).toBe("nagy");
  expect(find(fr, ar, "غريب")).toBe("3'areeb");
  expect(find(fr, ar, "طبيخ")).toBe("6abee5'");
  expect(find("hanrooh 3al 3'ada badry", "هنروح على الغدا بدري", "الغدا")).toBe("3'ada");
});

test("marks a match that doesn't sound alike", () => {
  expect(find("ezayak ya basha", "ازيك يا معلم", "معلم")).toBe("basha?");
});

test("a word with no Franco has no match", () => {
  expect(find("ana ray7", "أنا مش رايح", "مش")).toBe("");
});
