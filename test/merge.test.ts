import { expect, test } from "bun:test";
import { containsWords, mergeEdit, wordChanges } from "../src/merge";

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
  ["added question mark, message goes on", "انت فين", "انت فين؟", "انت فين دلوقتي؟", "انت فين دلوقتي؟"],
  ["added question mark, message still ends there", "انت فين", "انت فين؟", "يا عم انت فين", "يا عم انت فين؟"],
  ["added question mark, next line follows", "انت فين", "انت فين؟", "انت فين\nانا هنا", "انت فين؟\nانا هنا"],
  ["added full stop, message goes on", "تمام", "تمام.", "تمام، ماشي", "تمام، ماشي"],
  ["fixed word with a full stop, message goes on", "رحت القلعة", "رحت الصيدلية.", "رحت القلعة، وبعدين نمت", "رحت الصيدلية، وبعدين نمت"],
  ["added words with a full stop, message goes on", "خد بالك", "خد بالك يا حبيبي.", "خد بالك من نفسك", "خد بالك يا حبيبي من نفسك"],
  ["added comma stays", "تمام", "تمام،", "تمام ماشي", "تمام، ماشي"],
  ["added emoji stays", "تمام", "تمام 😂", "تمام ماشي", "تمام 😂 ماشي"],
  ["same word earlier in the new text", "هو جاي", "هي جاي", "هو قال هو جاي", "هو قال هي جاي"],
  ["removed word also appears earlier", "مش رايح", "رايح", "مش عارف بس مش رايح", "مش عارف بس رايح"],
  ["old word used on purpose later", "انا بحب القيد", "انا بحب الصيد", "انا بحب الصيد مش القيد", "انا بحب الصيد مش القيد"],
  ["old word used on purpose later, same neighbour", "انا بحب القيد", "انا بحب الصيد", "انا بحب الصيد و بحب القيد", "انا بحب الصيد و بحب القيد"],
  ["one-word message, both words wanted", "القيد", "الصيد", "الصيد مش القيد", "الصيد مش القيد"],
  ["old word somewhere unrelated", "رحت البيت", "رحت الشغل", "مش في البيت، رحت النادي", "مش في البيت، رحت النادي"],
  ["can't tell which one", "تمام", "تمام يا عم", "تمام تمام", "تمام تمام"],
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

const contained: [name: string, text: string, part: string, want: boolean][] = [
  ["text added after", "el9eed fel maya ya 3am", "el9eed fel maya", true],
  ["text added before", "ya 3am el9eed", "el9eed", true],
  ["punctuation added right after", "5od balak, ana hena", "5od balak", true],
  ["end mark moved along", "enta fein delwa2ty?", "enta fein?", true],
  ["a word respelled", "el2eed", "el9eed", false],
  ["a word put in between", "el9eed fe el maya", "el9eed el maya", false],
  ["only part of a word", "el9eedeya", "el9eed", false],
  ["a different message", "ana ray7 el shoghl", "ana ray7 el beit", false],
];
for (const [name, text, part, want] of contained) {
  test(`containsWords: ${name}`, () => expect(containsWords(text, part)).toBe(want));
}

test("wordChanges lists replaced, added and removed words", () => {
  expect(wordChanges("ال mobile بايز", "ال mobile بايظ")).toMatchObject([{ before: "بايز", after: "بايظ" }]);
  expect(wordChanges("أنا رايح", "أنا مش رايح")).toMatchObject([{ before: "", after: "مش" }]);
  expect(wordChanges("أنا مش رايح", "أنا رايح")).toMatchObject([{ before: "مش", after: "" }]);
  expect(wordChanges("ازيك", "ازيك")).toEqual([]);
});

test("wordChanges pairs neighbouring words by their letters, not their position", () => {
  expect(wordChanges("انا بايز اوي", "انا بايظ قوي")).toMatchObject([
    { before: "بايز", after: "بايظ" },
    { before: "اوي", after: "قوي" },
  ]);
  expect(wordChanges("هات لون الـ 50؟", "هات اللون بتاع الـطويله؟")).toMatchObject([
    { before: "لون", after: "اللون" },
    { before: "", after: "بتاع" },
    { before: "الـ 50", after: "الـطويله" },
  ]);
  expect(wordChanges("شفت نادر سعيد هناك", "شفت ناجي سعد هناك")).toMatchObject([
    { before: "نادر", after: "ناجي" },
    { before: "سعيد", after: "سعد" },
  ]);
});

test("wordChanges keeps an added word apart from the word fixed beside it", () => {
  const fix = { before: "القيد", after: "الصيد" };
  expect(wordChanges("شوف القيد ده", "شوف الصيد الحلو ده")).toMatchObject([fix, { before: "", after: "الحلو" }]);
  expect(wordChanges("شوف القيد ده", "شوف يا الصيد ده")).toMatchObject([{ before: "", after: "يا" }, fix]);
});

test("wordChanges sees a word that was split or joined", () => {
  expect(wordChanges("انا مبحبش ده", "انا مب حبش ده")).toMatchObject([{ before: "مبحبش", after: "مب حبش" }]);
  expect(wordChanges("انا مب حبش ده", "انا مبحبش ده")).toMatchObject([{ before: "مب حبش", after: "مبحبش" }]);
});
