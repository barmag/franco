import { expect, test } from "bun:test";
import { mergeEdit } from "../src/merge";

const cases: [name: string, before: string, after: string, next: string, want: string][] = [
  ["fixed word, text added after", "القيد في الماية", "الصيد في الماية", "القيد في الماية يا عم", "الصيد في الماية يا عم"],
  ["fixed word, text added before", "القيد في الماية", "الصيد في الماية", "يا عم القيد في الماية", "يا عم الصيد في الماية"],
  ["punctuation now touches the fixed word", "رحت القلعة", "رحت الصيدلية", "رحت القلعة، وبعدين نمت", "رحت الصيدلية، وبعدين نمت"],
  ["the model adds a shadda this time", "القيد في الماية", "الصيد في الماية", "القيّد في الماية ده", "الصيد في الماية ده"],
  ["the fixed word is gone", "القيد في الماية", "الصيد في الماية", "السمك في الماية", "السمك في الماية"],
  ["the model already used the fix", "القيد في الماية", "الصيد في الماية", "الصيد في الماية يا عم", "الصيد في الماية يا عم"],
  ["two fixes", "القيد في المية النهارده", "الصيد في الماية النهارده", "القيد في المية النهارده حلو", "الصيد في الماية النهارده حلو"],
  ["one word fixed into two", "شوف القيد ده", "شوف الصيد الحلو ده", "شوف القيد ده بقى", "شوف الصيد الحلو ده بقى"],
  ["words added at the end", "خد بالك من نفسك", "خد بالك من نفسك يا حبيبي", "خد بالك من نفسك وسلملي", "خد بالك من نفسك يا حبيبي وسلملي"],
  ["words added at the start", "خد بالك", "يا حبيبي خد بالك", "خد بالك من نفسك", "يا حبيبي خد بالك من نفسك"],
  ["added words are not doubled", "خد بالك", "خد بالك يا حبيبي", "خد بالك يا حبيبي من نفسك", "خد بالك يا حبيبي من نفسك"],
  ["word removed at the end", "رايح الشغل دلوقتي", "رايح الشغل", "رايح الشغل دلوقتي بالعربية", "رايح الشغل بالعربية"],
  ["word removed at the start", "طيب رايح الشغل", "رايح الشغل", "طيب رايح الشغل بكرة", "رايح الشغل بكرة"],
  ["added مش is dropped when the next word changed", "انا رايح", "انا مش رايح", "انا جاي", "انا جاي"],
  ["removed مش comes back when the next word changed", "انا مش رايح", "انا رايح", "انا مش جاي", "انا مش جاي"],
  ["added line break", "اهلا ازيك", "اهلا\nازيك", "اهلا ازيك النهارده", "اهلا\nازيك النهارده"],
  ["line breaks in the new text survive", "القيد حلو", "الصيد حلو", "القيد حلو\n\nسلام  يا عم", "الصيد حلو\n\nسلام  يا عم"],
  ["English words are left alone", "ابعت ال fil بكرة", "ابعت ال file بكرة", "ابعت ال fil بكرة على Slack", "ابعت ال file بكرة على Slack"],
  ["nothing in common", "القيد حلو", "الصيد حلو", "صباح الخير", "صباح الخير"],
];
for (const [name, before, after, next, want] of cases) {
  test(name, () => expect(mergeEdit(before, after, next)).toBe(want));
}

test("a 900-word message merges quickly", () => {
  const w = Array.from({ length: 900 }, (_, i) => `كلمة${i % 50}`);
  const after = w.with(450, "تصليح");
  const t0 = performance.now();
  expect(mergeEdit(w.join(" "), after.join(" "), [...w, "كمان"].join(" "))).toBe([...after, "كمان"].join(" "));
  expect(performance.now() - t0).toBeLessThan(200);
});
