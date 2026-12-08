import assert from "node:assert/strict";
import test from "node:test";

import {
  classify,
  buildMeta,
  cardFacts,
  detailRows,
  detectDoi,
  findPhrase,
  highlightParts,
  RULES_VERSION,
  tidyPageText,
  expandQuery,
  isMaterial,
  languageOf,
  parseFileName,
  paperCategories,
  pagesToIndex,
  detailCautions,
  needsCheck,
  localDate,
  taxonomyLabel,
} from "../src/library.ts";

test("file names give the year and a readable title", () => {
  assert.deepEqual(
    parseFileName("2010_effects of whole body electromyostimulation on resting metabolic rate.pdf"),
    { year: 2010, title: "effects of whole body electromyostimulation on resting metabolic rate" },
  );
  assert.deepEqual(
    parseFileName("2018_WB-EMS 트레이닝 빈도에 따른 근력 변화 홍길동 박사.pdf"),
    { year: 2018, title: "WB-EMS 트레이닝 빈도에 따른 근력 변화" },
  );
  assert.deepEqual(
    parseFileName("저주파_전기자극이_근력_및_근육두께_변화에_미치는_영향.pdf"),
    { year: null, title: "저주파 전기자극이 근력 및 근육두께 변화에 미치는 영향" },
  );
});

test("manuals and brochures are materials, not papers", () => {
  assert.equal(isMaterial("[미하바디텍 사용설명서].pdf"), true);
  assert.equal(isMaterial("fit by EMS who profits most 바디텍브로셔.pdf"), true);
  assert.equal(isMaterial("ELEXTER_EMS_매뉴얼_v7.pdf"), true);
  assert.equal(isMaterial("2013_Whole-body electromyostimulation as a means to impact muscle mass.pdf"), false);
});

test("DOI comes from the text without trailing punctuation", () => {
  assert.equal(detectDoi("Journal ... https://doi.org/10.3389/fphys.2018.01719. Received"), "10.3389/fphys.2018.01719");
  assert.equal(detectDoi("DOI: 10.1007/s00198-013-2299-z, published"), "10.1007/s00198-013-2299-z");
  assert.equal(detectDoi("no identifier here"), null);
});

test("language is Korean when Hangul makes up much of the letters", () => {
  assert.equal(languageOf("전신 전기근육자극 트레이닝이 중년 여성의 근력에 미치는 영향 WB-EMS"), "ko");
  assert.equal(languageOf("Whole-body electromyostimulation in older women 전신"), "en");
});

test("categories come from words that recur in the title and opening pages", () => {
  const text =
    "Whole-body electromyostimulation (WB-EMS) in postmenopausal women with sarcopenic obesity. " +
    "WB-EMS improved muscle strength and lean body mass; strength rose 8%, body fat fell. Sarcopenia ...";
  const c = classify("WB-EMS to fight sarcopenic obesity", text);
  assert.ok(c.ems_tech.includes("wb_ems"));
  assert.ok(c.subject.includes("sarcopenia"));
  assert.ok(c.subject.includes("obesity"));
  assert.ok(c.subject.includes("menopause"));
  assert.ok(c.outcome.includes("strength"));
  assert.ok(c.outcome.includes("body_composition"));
  assert.ok(!c.subject.includes("athlete"));
});

test("short English terms match whole words only", () => {
  // "back" contains "ck" and "pain" is not "spain"
  const c = classify("Low back stiffness in Spain", "back back Spain Spain");
  assert.ok(!c.outcome.includes("recovery"));
  assert.ok(!c.outcome.includes("pain"));
});

test("Korean papers are classified from Korean words", () => {
  const c = classify(
    "WB-EMS 트레이닝 빈도에 따른 근력 변화",
    "전신 전기근육자극 트레이닝 빈도에 따른 중년여성의 체지방, 골격근량, 근력 변화. 근력은 증가하였다. 체지방은 감소하였다.",
  );
  assert.ok(c.ems_tech.includes("wb_ems"));
  assert.ok(c.outcome.includes("strength"));
  assert.ok(c.outcome.includes("body_composition"));
});

test("a search word expands to its Korean and English synonyms", () => {
  const groups = expandQuery("근력 노인");
  assert.equal(groups.length, 2);
  assert.ok(groups[0].includes("근력"));
  assert.ok(groups[0].includes("muscle strength"));
  assert.ok(groups[1].includes("elderly"));
  assert.ok(groups[1].includes("older adults"));
});

test("a category name expands to its members, but a member stays itself", () => {
  const athletes = expandQuery("선수")[0];
  assert.ok(athletes.includes("soccer"));
  assert.ok(athletes.includes("taekwondo"));
  assert.deepEqual(expandQuery("taekwondo"), [["taekwondo"]]);
});

test("unknown words and quoted phrases are searched as typed", () => {
  assert.deepEqual(expandQuery("taekwondo"), [["taekwondo"]]);
  assert.deepEqual(expandQuery('"muscle fiber type" 초음파'), [["muscle fiber type"], ["초음파"]]);
  assert.deepEqual(expandQuery("   "), []);
});

test("paper details come from the file name, then the opening pages", () => {
  const meta = buildMeta("2018_WB-EMS 트레이닝 빈도에 따른 근력 변화 홍길동 박사.pdf", [
    "WB-EMS 트레이닝 빈도에 따른 근력 변화   전신 전기근육자극 트레이닝 빈도에 따른 중년여성의 근력 변화. 근력은 증가하였다. DOI: 10.1234/kjss.2018.01",
    "체지방은 감소하였다. 체지방",
  ]);
  assert.equal(meta.year, 2018);
  assert.equal(meta.title, "WB-EMS 트레이닝 빈도에 따른 근력 변화");
  assert.equal(meta.doi, "10.1234/kjss.2018.01");
  assert.equal(meta.lang, "ko");
  assert.equal(meta.material, false);
  assert.equal(meta.rules, RULES_VERSION);
  assert.ok(meta.categories.ems_tech.includes("wb_ems"));
  assert.ok(meta.categories.outcome.includes("strength"));
  const manual = buildMeta("ELEXTER_EMS_매뉴얼_v7.pdf", ["manual"]);
  assert.equal(manual.material, true);
  assert.equal(manual.year, null);
});

test("page text is tidied before it is stored", () => {
  assert.equal(tidyPageText("  근력은\n\n증가   하였다   strength "), "근력은 증가 하였다 strength");
});

test("snippet text is split so the search words can be highlighted", () => {
  assert.deepEqual(highlightParts("Muscle strength rose; 근력 증가", ["muscle strength", "근력"]), [
    { text: "Muscle strength", hit: true },
    { text: " rose; ", hit: false },
    { text: "근력", hit: true },
    { text: " 증가", hit: false },
  ]);
  assert.deepEqual(highlightParts("Spain pain", ["pain"]), [
    { text: "Spain ", hit: false },
    { text: "pain", hit: true },
  ]);
  assert.deepEqual(highlightParts("nothing", []), [{ text: "nothing", hit: false }]);
});

test("Korean file names in decomposed form (as macOS may store them) read normally", () => {
  const nfd = "2018_빈도 홍길동 박사.pdf".normalize("NFD");
  const meta = buildMeta(nfd, [""]);
  assert.equal(meta.title, "빈도");
  assert.equal(buildMeta("[미하바디텍 사용설명서].pdf".normalize("NFD"), [""]).material, true);
  assert.equal(tidyPageText("근력".normalize("NFD")), "근력");
});

test("study details are listed in a fixed order with their page and sentence", () => {
  const rows = detailRows({
    fields: {
      weeks: { value: 8, page: 3, quote: "8주간 실시하였다" },
      sample_size: { value: 30, page: 2, quote: "중년여성 30명" },
      favourite: { value: "x", page: 1, quote: "xxxxxx" },
      groups: { value: "", page: 2, quote: "빈 값" },
    },
  }, true);
  assert.deepEqual(rows.map((r) => [r.key, r.label, r.value, r.page]), [
    ["sample_size", "대상자 수", "30", 2],
    ["weeks", "기간(주)", "8", 3],
  ]);
  assert.equal(detailRows({ fields: { weeks: { value: 8, page: 3, quote: "q" } } }, false)[0].label, "Duration (weeks)");
  assert.deepEqual(detailRows(null, true), []);
});

test("a short find phrase comes from the start of the sentence", () => {
  assert.equal(findPhrase("연구대상은 40-59세 중년여성 30명으로 주 1회군"), "연구대상은 40-59세 중년여성");
  assert.equal(findPhrase("Thirty women aged 40 to 59 years took part"), "Thirty women aged");
});

test("broken characters from PDF text are dropped so the text can be saved", () => {
  const broken = "근력\uD835 증가 \uDC00끝";
  const tidy = tidyPageText(broken);
  assert.equal(tidy, "근력 증가 끝");
  assert.doesNotThrow(() => JSON.parse(JSON.stringify(tidy)));
  assert.equal(tidyPageText("𝑥 값"), "𝑥 값");
});

test("a paper card shows the study's size, schedule, EMS settings and conclusion at a glance", () => {
  const f = (value) => ({ value, page: 1, quote: "q" });
  const facts = cardFacts({
    fields: {
      sample_size: f(75),
      weeks: f(26),
      sessions_per_week: f("주 한 번"),
      frequency_hz: f(85),
      pulse_width_us: f(350),
      on_off: f("4초 자극, 4초 휴식"),
      session_min: f(20),
      conclusion: f("근육량이 늘었다"),
    },
  }, true);
  assert.equal(facts.sampleSize, "75");
  assert.deepEqual(facts.schedule, ["26주", "주 한 번", "1회 20분"]);
  assert.deepEqual(facts.protocol, ["85Hz", "350µs", "4초 자극, 4초 휴식"]);
  assert.equal(facts.finding, "근육량이 늘었다");
  assert.deepEqual(cardFacts({ fields: { weeks: f(8) } }, false).schedule, ["8 wk"]);
  assert.equal(cardFacts({ fields: { sample_size: f("30 (운동군 15명, 통제군 15명)") } }, true).sampleSize, "30");
  assert.equal(cardFacts({ fields: { sample_size: f("약 마흔 명") } }, true).sampleSize, undefined);
  assert.deepEqual(cardFacts(undefined, true), { sampleSize: undefined, schedule: [], protocol: [], finding: undefined });
});

test("categories set by hand in the study details are added to the ones the rules found", () => {
  const paper = {
    meta: { categories: { subject: ["athlete"], ems_tech: [], exercise_mode: [], outcome: ["strength"] } },
    details: { categories: { ems_tech: ["local_ems", "low_frequency"], outcome: ["strength"] } },
  };
  const c = paperCategories(paper);
  assert.deepEqual(c.ems_tech, ["local_ems", "low_frequency"]);
  assert.deepEqual(c.outcome, ["strength"]);
  assert.deepEqual(c.subject, ["athlete"]);
  assert.deepEqual(paperCategories({ meta: paper.meta }).ems_tech, []);
});

test("hand-set categories that the library doesn't know are left out", () => {
  const paper = {
    meta: { categories: { subject: [], ems_tech: [], exercise_mode: [], outcome: [] } },
    details: { categories: { ems_tech: ["wb_ems", "made_up"], colour: ["blue"] } },
  };
  const c = paperCategories(paper);
  assert.deepEqual(c.ems_tech, ["wb_ems"]);
  assert.equal("colour" in c, false);
});

test("Russian current, TENS/microcurrent and general electrotherapy are EMS types", () => {
  assert.equal(taxonomyLabel("ems_tech", "medium_freq", true), "중주파·러시안 전류");
  assert.equal(taxonomyLabel("ems_tech", "tens_micro", true), "TENS·미세전류");
  assert.equal(taxonomyLabel("ems_tech", "general_es", true), "전기자극 일반");
  assert.ok(classify("러시안전류의 적용이 넙다리네갈래근의 토크와 피로에 미치는 영향", "").ems_tech.includes("medium_freq"));
  assert.ok(classify("지연성 근육통에 대한 경피신경 전기자극과 미세전류 신경근 자극", "").ems_tech.includes("tens_micro"));
});

test("re-classifying a paper reuses its stored text (OCR included) instead of re-reading the PDF", async () => {
  const calls = [];
  const stored = async () => { calls.push("stored"); return ["OCR 글자 1쪽", "OCR 글자 2쪽"]; };
  const pdf = async () => { calls.push("pdf"); return ["pdf.js 글자"]; };
  assert.deepEqual(await pagesToIndex({ indexed: true }, stored, pdf), ["OCR 글자 1쪽", "OCR 글자 2쪽"]);
  assert.deepEqual(calls, ["stored"]);
});

test("a paper is read from its PDF when it has no stored text worth keeping", async () => {
  const pdf = async () => ["pdf.js 글자"];
  assert.deepEqual(await pagesToIndex({ indexed: false }, async () => ["old"], pdf), ["pdf.js 글자"]);
  assert.deepEqual(await pagesToIndex({ indexed: true }, async () => null, pdf), ["pdf.js 글자"]);
  assert.deepEqual(await pagesToIndex({ indexed: true }, async () => ["", " "], pdf), ["pdf.js 글자"]);
  const failing = async () => { throw new Error("offline"); };
  assert.deepEqual(await pagesToIndex({ indexed: true }, failing, pdf), ["pdf.js 글자"]);
});

test("only study details no person has checked yet still need a check", () => {
  assert.equal(needsCheck({ details: { checked_by_person: false } }), true);
  assert.equal(needsCheck({ details: {} }), true);
  assert.equal(needsCheck({ details: { checked_by_person: true } }), false);
  assert.equal(needsCheck({ details: null }), false);
  assert.equal(needsCheck({}), false);
});

test("the check date is the person's own calendar day", () => {
  assert.equal(localDate(new Date(2026, 11, 8, 23, 59)), "2026-12-08");
  assert.equal(localDate(new Date(2026, 0, 5, 0, 1)), "2026-01-05");
});

test("caution notes keep only a note with at least one quoted page", () => {
  const evidence = [{ page: 3, quote: "not randomly assigned" }];
  assert.deepEqual(
    detailCautions({
      cautions: [
        { note: "ES group was not randomized", evidence },
        { note: "  ", evidence },
        { note: "no quote", evidence: [] },
        { note: "bad quote", evidence: [{ page: 0, quote: "x" }] },
      ],
    }),
    [{ note: "ES group was not randomized", evidence }],
  );
  assert.deepEqual(detailCautions({}), []);
  assert.deepEqual(detailCautions(null), []);
});
