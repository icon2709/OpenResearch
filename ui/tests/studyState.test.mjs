import assert from "node:assert/strict";
import test from "node:test";

import {
  STUDY_STATE_PATH,
  documentTitle,
  splitItemTag,
  parseStudyState,
  studyDocuments,
} from "../src/studyState.ts";

const STATE = `<!-- study-state
title: 전신 EMS 8주 훈련이 중년 여성의 하지 근력에 미치는 영향
stage: 5
done: 0,1,2,3,4
updated: 2026-12-07
-->
# 연구 진행 상태

## 다음 할 일

- 5단계: 의사에게 자문을 받는다.
- 6단계 준비 완료: report.py를 시험함
  (결과: study/sim/test-run/results/).

## 결정 기록

- 2026-12-07 표본 수: 총 142명.

## 열린 질문
`;

test("reads title, stage and finished stages from the state header", () => {
  const s = parseStudyState(STATE);
  assert.equal(s.title, "전신 EMS 8주 훈련이 중년 여성의 하지 근력에 미치는 영향");
  assert.equal(s.stage, 5);
  assert.deepEqual(s.done, [0, 1, 2, 3, 4]);
  assert.equal(s.updated, "2026-12-07");
  assert.equal(parseStudyState("<!-- study-state\nstage: 1\n-->\n").updated, null);
});

test("keeps each section in file order and joins wrapped bullet lines", () => {
  const s = parseStudyState(STATE);
  assert.deepEqual(
    s.sections.map((x) => x.heading),
    ["다음 할 일", "결정 기록", "열린 질문"],
  );
  assert.deepEqual(s.sections[0].items, [
    "5단계: 의사에게 자문을 받는다.",
    "6단계 준비 완료: report.py를 시험함 (결과: study/sim/test-run/results/).",
  ]);
  assert.deepEqual(s.sections[2].items, []);
});

test("a file without the state header is not a study", () => {
  assert.equal(parseStudyState("# notes\n\n- a\n"), null);
});

const file = (path) => ({ name: path.split("/").pop(), path, isDir: false, size: 1, modifiedAt: 0 });
const dir = (path, children) => ({ name: path.split("/").pop(), path, isDir: true, size: 0, modifiedAt: 0, children });

const ENTRIES = [
  dir("study", [
    file("study/STATE.md"),
    file("study/40-plan.md"),
    file("study/40-plan.docx"),
    file("study/40-plan.pdf"),
    file("study/43-consent.md"),
    file("study/50-log.md"),
    dir("study/refs", [file("study/refs/notes.md")]),
    dir("study/sim", [
      dir("study/sim/test-run", [
        dir("study/sim/test-run/results", [file("study/sim/test-run/results/results.md"), file("study/sim/test-run/results/results.docx"), file("study/sim/test-run/results/results.pdf")]),
        dir("study/sim/test-run/paper", [file("study/sim/test-run/paper/paper.md"), file("study/sim/test-run/paper/paper.docx")]),
      ]),
    ]),
    dir("study/review", [
      file("study/review/paper.md"),
      file("study/review/protocol.md"),
      file("study/review/review.docx"),
      file("study/review/review.pdf"),
      dir("study/review/search", [file("study/review/search/x.md")]),
    ]),
  ]),
];

test("lists study documents by stage with their Word file and PDF", () => {
  const docs = studyDocuments(ENTRIES);
  assert.deepEqual(
    docs.map((d) => [d.stage, d.path, d.docx, d.pdf, d.simulated]),
    [
      [4, "study/40-plan.md", "study/40-plan.docx", "study/40-plan.pdf", false],
      [4, "study/43-consent.md", null, null, false],
      [5, "study/50-log.md", null, null, false],
      [6, "study/sim/test-run/results/results.md", "study/sim/test-run/results/results.docx", "study/sim/test-run/results/results.pdf", true],
      [7, "study/sim/test-run/paper/paper.md", "study/sim/test-run/paper/paper.docx", null, true],
      [8, "study/review/paper.md", "study/review/review.docx", "study/review/review.pdf", false],
      [8, "study/review/protocol.md", null, null, false],
    ],
  );
});

test("the state file path is the study folder's STATE.md", () => {
  assert.equal(STUDY_STATE_PATH, "study/STATE.md");
});

test("document title comes from the YAML title or the first heading", () => {
  assert.equal(documentTitle('---\ntitle: "[테스트 원고] 주 1회"\n---\n\n# 서론\n', "paper.md"), "[테스트 원고] 주 1회");
  assert.equal(documentTitle("> note\n\n# 연구계획서: 전신 EMS\n", "40-plan.md"), "연구계획서: 전신 EMS");
  assert.equal(documentTitle("<!-- memo\n# not this\n-->\n\n# 모집 안내\n", "44.md"), "모집 안내");
  assert.equal(documentTitle("no heading", "50-log.md"), "50-log.md");
});

test("a bullet's leading date or short stage label becomes its tag", () => {
  assert.deepEqual(splitItemTag("2026-12-07 표본 수: 총 142명."), ["2026-12-07", "표본 수: 총 142명."]);
  assert.deepEqual(splitItemTag("2026-12-07 대조군: 대기자 대조."), ["2026-12-07", "대조군: 대기자 대조."]);
  assert.deepEqual(splitItemTag("5단계: 의사에게 자문을 받는다."), ["5단계", "의사에게 자문을 받는다."]);
  assert.deepEqual(splitItemTag("6단계 준비 완료: report.py를 시험함"), ["6단계 준비 완료", "report.py를 시험함"]);
  assert.deepEqual(splitItemTag("(선택) 사전 근력 평균: 문헌 값으로 바꾼다"), [null, "(선택) 사전 근력 평균: 문헌 값으로 바꾼다"]);
  assert.deepEqual(splitItemTag("결과: study/sim/test-run/"), ["결과", "study/sim/test-run/"]);
});
