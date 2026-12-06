# 연구 동행 묶음(research-pack) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 설치된 오픈리서치 앱에 얹는 스킬 8개와 보조 스크립트·템플릿을 만들어, 연구 전 시뮬레이션부터 논문·리뷰 논문 작성까지 한 흐름으로 돌아가게 한다.

**Architecture:** 포크 최상위에 `research-pack/` 폴더 하나만 추가한다. 각 스킬은 `SKILL.md`(AI가 따르는 규칙)와 `scripts/`(규칙을 기계적으로 검사하는 Python 스크립트)로 이루어지고, `install.sh`가 `orx skills add`로 앱에 넣는다. 스킬끼리는 코드를 공유하지 않고 아래 "파일 형식"으로만 맞물린다.

**Tech Stack:** Python 3.10 이상(표준 라이브러리만), bash, `unittest`, 오픈리서치 앱 v0.2.18. 실행 단계에서만 tectonic, pandoc, uv를 쓴다.

**Spec:** `docs/superpowers/specs/2026-12-07-research-pack-design.md`

## Global Constraints

- `research-pack/` 밖의 기존 파일은 고치지 않는다. `docs/superpowers/`만 예외이다.
- 스킬 이름은 `study-`로 시작하고 소문자·숫자·하이픈만 쓴다. 64자 이하. `orx-` 접두어 금지. 설명은 2048자 이하.
- 스크립트는 표준 라이브러리만 쓴다. 다른 스킬의 스크립트를 import하지 않는다. `python3 <경로>`로 단독 실행된다.
- 스킬 하나는 파일 500개, 20MB 이하이다.
- `SKILL.md` 본문과 스크립트가 사람에게 보여 주는 메시지는 한국어이다.
- CSV는 `utf-8-sig`로 읽고 `utf-8`로 쓴다. 한글 경로와 한글 파일명에서 동작해야 한다.
- 종료 코드: `0` 통과, `1` 점검 실패, `2` 사용법·입력 오류, `3` 설정 없음(도구·인증키), `4` 외부 서비스 오류. 예외 추적 메시지를 그대로 내보내지 않는다.
- 시뮬레이션과 분석은 local 실행만 쓴다. 스크립트는 `--data`, `--out` 인자로 산출물 폴더의 절대 경로를 받는다.
- 웹 화면을 긁어 오지 않는다. 인증키를 출력이나 오류 메시지에 넣지 않는다.
- 커밋은 로컬에만 한다. `git push`는 하지 않는다.
- 설치·다운로드·인증키 발급·AI 사용량이 드는 실행은 Task 11에서 승인을 받은 뒤에만 한다.
- 테스트 실행: `cd research-pack && python3 -B -m unittest discover -s tests -v`

### 파일 형식 (모든 Task가 따른다)

`<study>`는 프로젝트 산출물 폴더 아래 `study/`이다.

| 파일 | 형식 |
|---|---|
| `<study>/STATE.md` | 첫머리에 `<!-- study-state` 줄, `title:`, `stage:`(0~8), `done:`(쉼표 구분 숫자), `updated:`(YYYY-MM-DD), `-->` 줄. 그 아래 `## 다음 할 일`, `## 열린 질문`은 사람이 쓰는 영역이다. |
| `<파일>.meta.json` | 출처 꼬리표. `{"origin": "simulated" 또는 "real", "source": "<실험 id 또는 원본 파일>", "created": "YYYY-MM-DDTHH:MM:SS"}` |
| 폴더 규칙 | `<study>/sim/` 아래는 `simulated`만, `<study>/data/`와 `<study>/results/` 아래는 `real`만 허용한다. 어느 폴더인지는 경로에서 마지막 `study` 조각 바로 다음 조각으로 판별한다. 앱의 데이터 폴더 경로에도 `data`라는 이름이 들어 있기 때문이다. |
| `<study>/20-refs.csv` | 열: `ref_id,source,source_id,title,authors,year,journal,volume,issue,pages,doi,url`. `ref_id`는 `^[A-Za-z0-9_-]+$`. `source`는 `doi`·`pmid`·`openalex`·`arxiv`·`kci`·`pdf` 중 하나. `authors`는 `;`로 구분하고 각 항목은 `성, 이름` 또는 한글 이름 그대로이다. |
| `<study>/20-evidence.csv` | 열: `ref_id,claim,quote,quote_location` |
| `<study>/refs/raw/<ref_id>.*` | 조회 명령의 출력을 고치지 않고 저장한 파일(JSON·XML·텍스트) |
| `<study>/pdfs/<ref_id>.txt` | 사용자가 넣은 PDF에서 뽑은 본문 |
| `<study>/paper/results-manifest.json` | `{"items": [{"id": "table1", "section": "results" 또는 "methods", "source": "<study 기준 상대 경로>"}]}` |
| `<study>/review/counts.json` | `identified`(DB별 건수 객체), `duplicates_removed`, `screened`, `excluded_title_abstract`, `fulltext_sought`, `fulltext_not_retrieved`, `fulltext_assessed`, `fulltext_excluded`(사유별 건수 객체), `included` |

## Review Focus

설계 문서가 직접 말하지 않지만 실제로 쓰다 보면 부딪힐 입력이다. 각 줄의 테스트는 괄호 안 Task에 넣었다.

1. 엑셀에서 저장한 CSV(UTF-8 BOM 또는 CP949)와 한글 열 이름. 깨지지 않고 읽혀야 한다. (Task 7)
2. 검사할 대상이 비어 있는 경우: 인용이 하나도 없는 원고, 목록 파일이 없는 논문. "통과"가 아니라 실패로 나와야 한다. (Task 5, Task 8)
3. 인증키 없음, 네트워크 끊김, API 오류 응답. 추적 메시지 대신 무엇을 하면 되는지 알려 줘야 하고 인증키가 화면에 나오면 안 된다. (Task 4)
4. 새 세션에서 원고를 꺼낼 때 작업 폴더에 다른 내용의 원고가 이미 있는 경우. 말없이 덮어쓰면 안 된다. (Task 8)
5. 실제 데이터에 섞인 "측정불가", "-", 빈칸 같은 값. 멈추지 않고 열별 건수로 보고해야 한다. (Task 7)

---

### Task 1: 뼈대, 설치기, 구조 검사

**Files:**
- Create: `research-pack/README.md`, `research-pack/install.sh`, `research-pack/skills/.gitkeep`, `research-pack/templates/.gitkeep`
- Test: `research-pack/tests/_load.py`, `research-pack/tests/test_pack_structure.py`, `research-pack/tests/test_install.py`

**Interfaces:**
- Produces: `tests/_load.py`의 `ROOT: Path`(research-pack 폴더), `script_path(skill: str, script: str) -> Path`, `load(skill: str, script: str) -> module`, `run(skill: str, script: str, *args: str, env: dict | None = None) -> subprocess.CompletedProcess`(`text=True`, `capture_output=True`), `frontmatter(path: Path) -> tuple[str, str]`(name, description).
- Produces: `install.sh [--dry-run]`. 환경 변수 `ORX_BIN`(기본 `orx`), `PACK_ROOT`(기본 스크립트 위치).

- [ ] **Step 1: 실패하는 테스트 작성**

```python
# tests/test_install.py — 임시 폴더에 skills/study-demo/{SKILL.md,scripts/a.py,scripts/__pycache__/a.pyc}와
# templates/study-demo-tex/study-demo-tex.tex를 만들고 PACK_ROOT로 가리킨다.
def test_dry_run_prints_one_absolute_path_command_per_item(self):
    r = sh("--dry-run", ORX_BIN="/bin/echo")
    self.assertEqual(r.returncode, 0)
    self.assertRegex(r.stdout, r"skills add /.+/study-demo\.zip")
    self.assertRegex(r.stdout, r"templates add /.+/study-demo-tex\.tex")
def test_zip_has_single_top_folder_and_no_pycache(self):
    # ORX_BIN은 받은 zip을 임시 폴더로 복사하는 가짜 스크립트
    names = zipfile.ZipFile(copied).namelist()
    self.assertIn("study-demo/SKILL.md", names)
    self.assertTrue(all(n.startswith("study-demo/") for n in names))
    self.assertFalse(any("__pycache__" in n for n in names))
def test_missing_orx_exits_3_and_names_ORX_BIN(self):
    r = sh(ORX_BIN="/nonexistent/orx")
    self.assertEqual(r.returncode, 3); self.assertIn("ORX_BIN", r.stderr)

# tests/test_pack_structure.py — 실제 skills/ 폴더를 돈다(지금은 비어 있어 통과한다).
def test_each_skill_has_valid_frontmatter(self):   # name == 폴더명, ^study-[a-z0-9]+(-[a-z0-9]+)*$, 64자 이하, 설명 1~2048자
def test_scripts_import_stdlib_only(self):         # ast로 최상위 import를 모아 sys.stdlib_module_names와 비교
def test_each_skill_within_upload_limits(self):    # 파일 500개 이하, 20MB 이하
def test_required_phrases_present(self):           # REQUIRED_PHRASES[skill]의 문구가 SKILL.md에 모두 있다
```

`REQUIRED_PHRASES: dict[str, list[str]]`는 빈 사전으로 시작하고 각 Task가 자기 항목을 더한다.

- [ ] **Step 2: 실패 확인** — Run: 테스트 명령. Expected: `test_install`이 `install.sh` 없음으로 FAIL.
- [ ] **Step 3: `install.sh`와 `_load.py` 구현** — `skills/*/`마다 `(cd skills && zip -r -q <임시>/<이름>.zip <이름> -x '*/__pycache__/*' -x '*.pyc' -x '*/.DS_Store')` 후 `"$ORX_BIN" skills add <절대경로>`. `templates/*/*.tex`마다 `"$ORX_BIN" templates add <절대경로>`. `ORX_BIN`을 실행할 수 없으면 종료 코드 3.
- [ ] **Step 4: 통과 확인** — Run: 테스트 명령. Expected: 전부 PASS.
- [ ] **Step 5: README 작성** — 묶음의 목적, 폴더 구조, 설치 명령(`ORX_BIN=<…>/openresearch-setup/OpenResearch.command ./install.sh`), 테스트 명령, 되돌리는 방법(앱의 Customize 화면에서 `study-*` 삭제).
- [ ] **Step 6: Commit** — `git add research-pack && git commit -m "feat(research-pack): scaffold, installer, structure tests"`

### Task 2: study-flow (길잡이, 단계 기록, 출처 꼬리표)

**Files:**
- Create: `research-pack/skills/study-flow/SKILL.md`, `.../study-flow/scripts/study_state.py`, `.../study-flow/scripts/origin_tag.py`
- Test: `research-pack/tests/test_study_state.py`, `research-pack/tests/test_origin_tag.py`

**Interfaces:**
- Produces: `study_state.py init <study> --title <제목>` / `show <study>` / `advance <study> --done <n> --stage <m>`. `show`는 `{"title", "stage", "done", "updated"}` JSON을 출력한다.
- Produces: `origin_tag.py tag <파일> --origin simulated|real --source <글>` / `origin_tag.py read <파일>`.

- [ ] **Step 1: 실패하는 테스트 작성**

```python
def test_init_creates_state_and_folders(self):
    run("study-flow", "study_state", "init", s, "--title", "예시 연구")
    for d in ["sim", "data/raw", "results", "refs/raw", "pdfs", "paper", "review"]:
        self.assertTrue((Path(s) / d).is_dir())
    self.assertEqual(json.loads(run(..., "show", s).stdout)["stage"], 0)
def test_init_refuses_existing_state(self):            # 종료 코드 2, 기존 파일 그대로
def test_advance_keeps_human_sections(self):           # "## 열린 질문" 아래 글이 남고 done == [0], stage == 1
def test_stage_out_of_range_exits_2(self):             # --stage 9
def test_show_without_state_exits_2_with_korean_hint(self):  # stderr에 "STATE.md"
def test_tag_writes_sidecar(self):                     # <파일>.meta.json의 origin, source, created
def test_tag_refuses_real_under_sim(self):             # <study>/sim/x.csv에 --origin real → 종료 코드 1
def test_tag_refuses_simulated_under_results_or_data(self):
def test_tag_ignores_data_in_parent_path(self):        # /tmp/x/data/files/p/study/sim/a.csv에 simulated → 종료 코드 0
def test_tag_works_with_korean_path(self):             # "결과 표.csv"
```

- [ ] **Step 2: 실패 확인** — Expected: 스크립트 없음으로 FAIL.
- [ ] **Step 3: 두 스크립트 구현** — 폴더 판별은 Global Constraints의 폴더 규칙을 따른다. `study` 조각이 없는 경로는 폴더 규칙 없이 꼬리표만 단다.
- [ ] **Step 4: `SKILL.md` 작성**
  - description: `연구 프로젝트의 길잡이. 연구 주제를 전달받거나, 연구 진행 상황을 묻거나, 시뮬레이션·문헌 조사·연구계획·진행 점검·논문·리뷰 논문 작업을 시작하기 전에 항상 먼저 읽는다. study/STATE.md로 현재 단계를 판별하고 다음 단계의 study-* 스킬로 안내한다.`
  - 담을 규칙: 설계 문서 5.2의 단계표 전체. 시작할 때 `study_state.py show`를 돌리고 없으면 `init`. 단계가 끝나면 `advance`. 단계는 건너뛸 수 있고 건너뛴 사유를 `## 열린 질문`에 적는다. 6단계(최종 분석)는 분석 예행연습 코드를 `--data <study>/data/…`, `--out <study>/results/<이름>/`으로 실험 노드에서 돌리고, 결과 파일마다 `origin_tag.py tag … --origin real`을 단다. 사용자와의 대화는 한국어. 산출물 폴더 경로는 세션 안내문의 Artifacts directory에서 읽는다. 다른 스킬의 스크립트는 `../<스킬명>/scripts/`로 찾는다.
  - `REQUIRED_PHRASES["study-flow"] = ["study_state.py show", "STATE.md", "건너뛴 사유"]`
- [ ] **Step 5: 통과 확인** — Expected: 전부 PASS.
- [ ] **Step 6: Commit** — `git commit -m "feat(research-pack): study-flow skill with state and origin tags"`

### Task 3: study-simulate (시뮬레이션 기록)

**Files:**
- Create: `research-pack/skills/study-simulate/SKILL.md`, `.../study-simulate/scripts/sim_record.py`
- Test: `research-pack/tests/test_sim_record.py`

**Interfaces:**
- Consumes: 출처 꼬리표 형식, `20-refs.csv`의 `ref_id`.
- Produces: `sim_record.py write --out <폴더> --assumptions <csv> --seed <정수> --summary <json 파일>`. 가정표 열은 `name,value,basis,ref_id,note`이고 `basis`는 `추정` 또는 `문헌`이다. `<out>/assumptions.csv`, `<out>/run.json`(`seed`, `created`, `summary`)을 쓰고 `<out>`의 모든 파일에 `simulated` 꼬리표를 단다.

- [ ] **Step 1: 실패하는 테스트 작성**

```python
def test_write_records_and_tags_everything_simulated(self):
    # out = <tmp>/study/sim/run1, 미리 power.csv를 넣어 둔다
    self.assertEqual(json.load(open(out / "run.json"))["seed"], 42)
    for f in ["assumptions.csv", "run.json", "power.csv"]:
        self.assertEqual(json.load(open(out / (f + ".meta.json")))["origin"], "simulated")
def test_literature_basis_requires_ref_id(self):       # basis=문헌, ref_id 빈칸 → 종료 코드 1, 해당 name을 알려 준다
def test_unknown_basis_exits_1(self):                  # basis=감 → 종료 코드 1
def test_out_must_be_under_sim(self):                  # <tmp>/study/results/x → 종료 코드 2
def test_out_under_sim_with_data_in_parent_path_passes(self):  # <tmp>/data/files/p/study/sim/run1
def test_missing_seed_exits_2(self):
def test_bom_csv_is_read(self):                        # utf-8-sig로 저장한 가정표
```

- [ ] **Step 2: 실패 확인**
- [ ] **Step 3: `sim_record.py` 구현**
- [ ] **Step 4: `SKILL.md` 작성**
  - description: `연구 전 시뮬레이션과 문헌 반영 재시뮬레이션. 표본 수·검정력 계산, 가상 데이터로 분석 예행연습, 가정을 바꾼 민감도 확인을 할 때 쓴다. 가정표와 시드를 기록하고 결과에 시뮬레이션 꼬리표를 붙인다.`
  - 담을 규칙: 설계 문서 5.3의 세 종류. 실험 노드는 `orx-experiment-tree`를 따르고 첫 가정이 기준 노드, 문헌 반영이 자식 노드. 코드는 `--out`, `--seed` 인자를 받고 실행 명령에 `<study>/sim/<노드 이름>/`의 절대 경로를 넣는다. `orx exp run <expId> --backend local`만 쓴다. 실행 끝에 `sim_record.py write`를 부른다. 통계 패키지는 세션 안내문의 Python 규칙을 따른다. 시뮬레이션 그림 제목에 "시뮬레이션"을 넣는다. 분석 예행연습 코드는 6단계에서 `--data`만 바꿔 다시 쓴다. 시뮬레이션 결과를 실제 결과처럼 말하지 않는다.
  - `REQUIRED_PHRASES["study-simulate"] = ["sim_record.py write", "--backend local", "시뮬레이션"]`
- [ ] **Step 5: 통과 확인**
- [ ] **Step 6: Commit** — `git commit -m "feat(research-pack): study-simulate skill"`

### Task 4: study-kr-search (KCI 검색)

**Files:**
- Create: `research-pack/skills/study-kr-search/SKILL.md`, `.../study-kr-search/scripts/kr_search.py`
- Test: `research-pack/tests/test_kr_search.py`, `research-pack/tests/fixtures/kci_article_search.xml`, `research-pack/tests/fixtures/kci_error.xml`

**Interfaces:**
- Produces: `kr_search.py kci "<검색어>" [--field title|keyword|abstract|author] [--limit N] [--page N] [--from YYYYMM] [--to YYYYMM] [--raw-out <파일>]`. 기본 `--field title`, `--limit 10`(최대 100).
- Produces: 출력 JSON `{"source": "kci", "query", "field", "total", "results": [{"id", "title", "authors": [], "year", "journal", "volume", "issue", "abstract", "doi", "url"}]}`.
- Produces: 함수 `build_url(base, key, query, field, limit, page, date_from, date_to) -> str`, `parse_kci(xml_text: str) -> dict`, `load_key(environ: dict, config_path: Path) -> str | None`, 예외 `ApiError`.
- 인증키: 환경 변수 `KCI_API_KEY`, 없으면 `~/.config/research-pack/keys.json`의 `kci`. 요청 주소: 환경 변수 `KCI_API_BASE`, 기본값 `https://open.kci.go.kr/po/openapi/openApiSearch.kci`.

- [ ] **Step 1: 응답 예시 저장** — KCI 문서 `https://www.kci.go.kr/kciportal/po/openapi/openDataView.kci?datasetBean.dtstSeqNo=1`의 "샘플출력결과(XML형식)"를 `fixtures/kci_article_search.xml`로 옮긴다. 문서에 나온 필드는 `total`, `record`, `journalInfo`(`journal-name`, `pub-year`, `volume`, `issue`), `articleInfo`(`title-group/article-title`, `author-group/author`, `abstract`, `doi`, `url`)이다. `kci_error.xml`은 "검색 조건이 없습니다" 응답 모양으로 만든다.
- [ ] **Step 2: 실패하는 테스트 작성**

```python
def test_build_url_encodes_korean_and_sets_api_code(self):
    u = m.build_url(BASE, "K", "근력 운동", "title", 10, 1, None, None)
    self.assertIn("apiCode=articleSearch", u); self.assertIn("displayCount=10", u)
    self.assertIn(urllib.parse.quote("근력 운동"), u)
def test_field_maps_to_same_named_parameter(self):     # --field keyword → "keyword=" 있고 "title=" 없음
def test_parse_fixture(self):
    d = m.parse_kci(read("kci_article_search.xml"))
    r = d["results"][0]
    self.assertTrue(r["title"]); self.assertIsInstance(r["authors"], list)
    self.assertRegex(r["year"], r"^\d{4}$"); self.assertGreaterEqual(d["total"], 1)
def test_parse_prefers_original_language_title(self):  # article-title이 여러 개면 lang="original"
def test_error_xml_raises_api_error_with_message(self):
def test_no_key_exits_3_without_network(self):         # urlopen을 호출하면 실패하도록 바꿔 둔다. stderr에 "KCI_API_KEY"
def test_network_error_exits_4_and_hides_key(self):    # URLError → 종료 코드 4, stderr에 키 문자열 없음
def test_limit_over_100_exits_2(self):
def test_raw_out_saves_unmodified_xml(self):
```

- [ ] **Step 3: 실패 확인**
- [ ] **Step 4: `kr_search.py` 구현** — `urllib.request`와 `xml.etree.ElementTree`를 쓴다. `id`는 `articleInfo`의 `article-id` 속성, 없으면 `url`의 `artiId` 값.
- [ ] **Step 5: `SKILL.md` 작성**
  - description: `국내 학술지 논문 검색(KCI). 한국어 문헌, 국내 선행연구, KCI 등재지 논문을 찾을 때 쓴다. 해외 문헌은 orx-lit-review를 쓴다.`
  - 담을 규칙: 명령 예시. 종료 코드 3이면 검색을 멈추고 인증키 발급 방법(KCI 누리집의 OPEN API 키신청)을 안내한다. 고른 문헌은 `--raw-out <study>/refs/raw/<ref_id>.xml`로 다시 조회해 저장하고 `20-refs.csv`에 `source=kci`로 적는다. 검색 결과에 없는 문헌을 지어내지 않는다. 웹 화면을 긁지 않는다.
  - `REQUIRED_PHRASES["study-kr-search"] = ["kr_search.py kci", "--raw-out", "KCI_API_KEY"]`
- [ ] **Step 6: 통과 확인**
- [ ] **Step 7: Commit** — `git commit -m "feat(research-pack): study-kr-search skill (KCI)"`

### Task 5: study-cite-check (인용 검증)

**Files:**
- Create: `research-pack/skills/study-cite-check/SKILL.md`, `.../study-cite-check/scripts/cite_check.py`
- Test: `research-pack/tests/test_cite_check.py`

**Interfaces:**
- Consumes: `20-refs.csv`, `20-evidence.csv`, `refs/raw/`, `pdfs/`.
- Produces: `cite_check.py <study> <원고> [<원고>...]`. 문제마다 `PROBLEM <코드> <ref_id> <설명>` 한 줄. 코드는 `NO_CITATIONS`, `UNKNOWN_REF`, `DUP_REF`, `NO_RAW`, `MISMATCH`, `NO_EVIDENCE`, `QUOTE_NOT_FOUND`.
- Produces: 함수 `cited_keys(text: str) -> set[str]`, `normalize(s: str) -> str`, `record_text(path: Path) -> str`.

- [ ] **Step 1: 실패하는 테스트 작성**

```python
def test_cited_keys_latex_and_markdown(self):
    self.assertEqual(m.cited_keys(r"\citep{a,b} \citet[p.3]{c} \cite{d} [@e; @f]"), set("abcdef"))
def test_normalize_drops_case_space_punctuation(self):
    self.assertEqual(m.normalize("Effects of  EMS: 근력-운동!"), "effectsofems근력운동")
def test_record_text_flattens_json_escapes(self):      # {"title": "근력"} → "근력" 포함
def test_record_text_unescapes_xml_entities(self):     # "A &amp; B" → "A & B"
def test_clean_study_passes(self):                     # 종료 코드 0
def test_no_citations_fails(self):                     # NO_CITATIONS
def test_unknown_ref(self): def test_duplicate_ref_id(self): def test_no_raw_and_no_pdf(self):
def test_title_year_or_first_author_mismatch(self):    # raw에 없는 제목 → MISMATCH <key> title
def test_korean_author_without_comma_is_matched_whole(self):  # authors="홍길동;김철수"
def test_no_evidence_row(self):
def test_quote_not_in_raw_but_in_pdf_text_passes(self):
def test_invented_quote_fails(self):                   # QUOTE_NOT_FOUND
```

- [ ] **Step 2: 실패 확인**
- [ ] **Step 3: `cite_check.py` 구현** — `normalize`는 NFKC 정규화, 소문자화 후 `str.isalnum()`인 글자만 남긴다. `record_text`는 JSON으로 읽히면 모든 문자열 값을 이어 붙이고, 아니면 `html.unescape`한 원문을 쓴다. 제목·연도·제1저자 성이 정규화한 조회 원문에 들어 있어야 한다. 인용 구절은 조회 원문이나 `pdfs/<ref_id>.txt`에 들어 있어야 한다.
- [ ] **Step 4: `SKILL.md` 작성**
  - description: `인용 검증. 원고를 완료로 표시하기 전, 또는 참고문헌을 추가한 뒤에 쓴다. 인용한 문헌이 실재하는지와 근거 구절이 원문에 있는지 확인한다.`
  - 담을 규칙: 문헌을 추가할 때마다 `orx paper <id>`나 `kr_search.py … --raw-out`의 출력을 고치지 않고 `refs/raw/<ref_id>.*`에 저장한다. 유료 논문은 사용자가 준 PDF의 본문을 `pdfs/<ref_id>.txt`에 둔다. 근거 구절은 원문에서 그대로 옮기고 다듬지 않는다. `PROBLEM`이 남아 있으면 원고를 완료로 표시하지 않고 목록을 사용자에게 보여 준다. 통과하지 못한 인용을 말없이 빼지 않는다.
  - `REQUIRED_PHRASES["study-cite-check"] = ["cite_check.py", "refs/raw", "말없이 빼지 않는다"]`
- [ ] **Step 5: 통과 확인**
- [ ] **Step 6: Commit** — `git commit -m "feat(research-pack): study-cite-check skill"`

### Task 6: study-plan (연구계획서)

**Files:**
- Create: `research-pack/skills/study-plan/SKILL.md`, `.../study-plan/assets/plan-template.md`, `.../study-plan/scripts/plan_check.py`
- Test: `research-pack/tests/test_plan_check.py`

**Interfaces:**
- Produces: `plan_check.py <plan.md>`. 필수 제목(정확히 이 글자): `## 연구 질문과 가설`, `## 연구 설계`, `## 대상과 선정·제외 기준`, `## 표본 수와 근거`, `## 측정 변수와 도구`, `## 분석 계획`, `## 일정`, `## 윤리 점검표`, `## 위험 요소`.

- [ ] **Step 1: 실패하는 테스트 작성**

```python
def test_template_itself_fails_until_filled(self):     # assets/plan-template.md → 종료 코드 1
def test_filled_plan_passes(self):
def test_missing_heading_is_named(self):               # stdout에 "## 분석 계획"
def test_placeholder_only_section_fails(self):         # 본문이 "(작성 필요)"뿐
def test_sample_size_needs_experiment_or_reason(self): # "실험: exp_abc" 또는 "시뮬레이션 없음: <사유>"가 있어야 통과
```

- [ ] **Step 2: 실패 확인**
- [ ] **Step 3: `plan-template.md`와 `plan_check.py` 구현** — 템플릿의 각 절 본문은 `(작성 필요)` 한 줄이다. 윤리 점검표 절에는 "이 표는 확인할 항목이며 심의 통과를 뜻하지 않는다"를 넣는다.
- [ ] **Step 4: `SKILL.md` 작성**
  - description: `연구계획서 작성. 시뮬레이션과 문헌 조사 결과로 연구 설계, 표본 수와 근거, 측정, 분석 계획, 일정, 윤리 점검표를 문서로 만들 때 쓴다.`
  - 담을 규칙: 템플릿을 `<study>/40-plan.md`로 복사해 채운다. 표본 수 절에 시뮬레이션 실험 id와 가정표 위치를 적는다. 분석 계획은 데이터를 보기 전에 정하고 분석 예행연습 코드를 가리킨다. 중간 분석을 할지 여기서 정한다. `plan_check.py`를 통과한 뒤 워드 파일은 `../study-write/scripts/build_docx.py`로 만든다.
  - `REQUIRED_PHRASES["study-plan"] = ["plan_check.py", "40-plan.md", "심의 통과를 뜻하지 않는다"]`
- [ ] **Step 5: 통과 확인**
- [ ] **Step 6: Commit** — `git commit -m "feat(research-pack): study-plan skill"`

### Task 7: study-checkin (진행 점검, 개인정보 차단)

**Files:**
- Create: `research-pack/skills/study-checkin/SKILL.md`, `.../study-checkin/scripts/data_check.py`
- Test: `research-pack/tests/test_data_check.py`

**Interfaces:**
- Produces: `data_check.py pii <csv>` — 의심 열이 없으면 0, 있으면 1. 열 이름·사유·건수만 출력하고 값은 출력하지 않는다.
- Produces: `data_check.py check <csv> --rules <rules.json>` — 개인정보 검사를 먼저 하고 걸리면 1로 끝낸다(무시하는 옵션 없음).
- 규칙 파일: `{"id_column": "pid", "columns": {"<열>": {"type": "number"|"text"|"category", "required": true, "min": 0, "max": 100, "allowed": []}}}`

- [ ] **Step 1: 실패하는 테스트 작성**

```python
def test_pii_header_names_are_flagged(self):           # 열 "이름", "연락처", "email" → 종료 코드 1, 열 이름 출력
def test_pii_values_are_flagged_but_never_printed(self):
    # 열 "메모"에 "010-1234-5678", "900101-1234567" → 종료 코드 1, stdout에 그 값이 없다
def test_clean_file_passes_pii(self):                  # 열 "pid", "근력_전", "근력_후"
def test_check_stops_on_pii(self):                     # check가 범위 검사 전에 1로 끝난다
def test_missing_markers_counted(self):                # "", " ", "NA", "N/A", "-", ".", "측정불가", "결측" → 누락 8건
def test_non_numeric_in_number_column_reported_not_crash(self):  # "12kg" → 형식 오류 1건, 종료 코드 1
def test_out_of_range_lists_row_ids(self):             # max 100에 250 → 해당 pid 출력
def test_duplicate_ids_and_missing_columns_reported(self):
def test_bom_and_cp949_files_are_read(self):           # 두 인코딩 모두 읽고, 쓴 인코딩을 한 줄로 알린다
def test_original_file_is_not_modified(self):          # 검사 전후 sha256 같음
```

- [ ] **Step 2: 실패 확인**
- [ ] **Step 3: `data_check.py` 구현** — 열 이름 검사 낱말: `이름, 성명, 성함, name, 전화, 연락처, 휴대, phone, mobile, 주민, rrn, ssn, 이메일, email, e-mail, 주소, address, 생년월일, birth`. 값 검사: 휴대전화 `01[016789][- ]?\d{3,4}[- ]?\d{4}`, 주민번호 `\d{6}[- ]?[1-4]\d{6}`, 이메일 `[^@\s]+@[^@\s]+\.[A-Za-z]{2,}`. 인코딩은 `utf-8-sig`를 먼저, 실패하면 `cp949`. 행 id는 20개까지만 출력한다.
- [ ] **Step 4: `SKILL.md` 작성**
  - description: `연구 진행 중 점검. 사용자가 중간 데이터나 진행 메모를 가져왔을 때, 데이터 파일을 열기 전에 먼저 읽는다. 개인정보 열을 먼저 검사하고 누락·범위·계획 이탈을 확인한다.`
  - 담을 규칙: 데이터 파일을 읽기 전에 `data_check.py pii`를 먼저 돌린다. 걸리면 파일을 열지 않고 익명 코드로 바꿔 달라고 안내한다. 원본은 `<study>/data/raw/`에 두고 고치지 않는다. 규칙 파일은 `40-plan.md`의 측정 변수로 만든다. 계획과 달라진 점은 `50-log.md`에 날짜와 함께 적는다. 중간 분석은 계획서에 정해 둔 경우에만 한다. 넣은 데이터에는 `origin_tag.py tag … --origin real`을 단다.
  - `REQUIRED_PHRASES["study-checkin"] = ["data_check.py pii", "읽기 전에", "50-log.md", "--origin real"]`
- [ ] **Step 5: 통과 확인**
- [ ] **Step 6: Commit** — `git commit -m "feat(research-pack): study-checkin skill with PII guard"`

### Task 8: study-write 가 (출처 점검, 원고 보관)

**Files:**
- Create: `research-pack/skills/study-write/SKILL.md`, `.../study-write/scripts/provenance_check.py`, `.../study-write/scripts/paper_sync.py`
- Test: `research-pack/tests/test_provenance_check.py`, `research-pack/tests/test_paper_sync.py`

**Interfaces:**
- Consumes: 출처 꼬리표, `results-manifest.json`.
- Produces: `provenance_check.py <study>` — 문제마다 `PROBLEM <id> <사유>`.
- Produces: `paper_sync.py save <작업 폴더> <study> --files <경로>...` / `paper_sync.py restore <작업 폴더> <study> [--force]`. 보관 위치 `<study>/paper/src/`, 목록 `<study>/paper/src/.sync.json`(`saved_at`, `files: [{path, sha256}]`), 이전 보관본 `<study>/paper/history/<YYYYMMDD-HHMMSS>/`.

- [ ] **Step 1: 실패하는 테스트 작성**

```python
def test_results_item_from_simulated_source_fails(self):   # section=results, source=sim/power.csv
def test_methods_item_from_simulated_source_passes(self):
def test_missing_manifest_fails(self):                     # 종료 코드 1, "results-manifest.json"
def test_manifest_without_results_items_fails(self):
def test_source_without_tag_fails(self): def test_missing_source_file_fails(self):
def test_tag_contradicting_folder_fails(self):             # results/x.csv인데 꼬리표가 simulated

def test_save_then_restore_round_trip(self):               # paper.tex, figs/a.pdf가 같은 내용으로 돌아온다
def test_save_moves_previous_snapshot_to_history(self):
def test_restore_refuses_to_overwrite_different_file(self):
    # 작업 폴더의 paper.tex가 보관본과 다르면 종료 코드 1, 파일 이름 출력, 내용 그대로
def test_restore_force_overwrites(self):
def test_restore_without_snapshot_exits_2(self):
def test_korean_filenames(self):                           # "원고.md"
```

- [ ] **Step 2: 실패 확인**
- [ ] **Step 3: 두 스크립트 구현**
- [ ] **Step 4: `SKILL.md` 작성**
  - description: `원저 논문 원고 작성. 실제 연구 결과로 학술지 양식에 맞춘 논문을 쓸 때 쓴다. 해외 학술지는 LaTeX→PDF, 국내 학술지는 워드 파일로 만든다. 출처 점검과 인용 검증을 통과해야 완료다.`
  - 담을 규칙: 시작할 때 대상(해외 LaTeX 또는 국내 워드)을 하나 고른다. 시작할 때 `paper_sync.py restore`, 끝낼 때 `paper_sync.py save`. LaTeX 원고는 `orx-paper`의 규칙을 그대로 따른다. 결과의 모든 숫자는 `<study>/results/`의 파일에서 읽고 표·그림마다 `results-manifest.json`에 적는다. 시뮬레이션은 방법의 표본 수 근거로만 쓰고 시뮬레이션이라고 밝힌다. 측정하지 않은 값을 채우지 않는다. `provenance_check.py`와 `../study-cite-check/scripts/cite_check.py`가 둘 다 0으로 끝나야 완료로 표시한다. AI 사용 고지 문단 초안을 넣는다.
  - `REQUIRED_PHRASES["study-write"] = ["provenance_check.py", "cite_check.py", "paper_sync.py restore", "AI 사용 고지"]`
- [ ] **Step 5: 통과 확인**
- [ ] **Step 6: Commit** — `git commit -m "feat(research-pack): study-write provenance gate and paper sync"`

### Task 9: study-write 나 (참고문헌 출력, 워드 파일, LaTeX 틀)

**Files:**
- Create: `research-pack/skills/study-write/scripts/refs_export.py`, `.../study-write/scripts/build_docx.py`, `research-pack/templates/study-kr-article/study-kr-article.tex`, `research-pack/templates/study-en-article/study-en-article.tex`
- Modify: `research-pack/skills/study-write/SKILL.md`(출력 절 추가)
- Test: `research-pack/tests/test_refs_export.py`, `research-pack/tests/test_build_docx.py`, `research-pack/tests/test_templates.py`

**Interfaces:**
- Consumes: `20-refs.csv`.
- Produces: `refs_export.py <study> --format latex|csljson --out <파일>`. latex는 `thebibliography` 블록, csljson은 pandoc이 읽는 CSL-JSON 배열.
- Produces: `build_docx.py <원고.md> --out <파일.docx> [--reference-doc <양식.docx>] [--bibliography <refs.json>] [--csl <파일.csl>]`, 함수 `command(md, out, reference_doc, bibliography, csl) -> list[str]`.

- [ ] **Step 1: 실패하는 테스트 작성**

```python
def test_bibitem_labels(self):
    # 저자 1명 → \bibitem[Kim(2021)]{k1}, 2명 → [Kim and Lee(2021)], 3명 이상 → [Kim et al.(2021)]
def test_korean_single_name_label(self):                   # "홍길동" → \bibitem[홍길동(2020)]{h1}
def test_latex_special_characters_escaped(self):           # 제목의 & % _ # $ → \& \% \_ \# \$
def test_csljson_fields(self):
    it = out[0]; self.assertEqual(it["id"], "k1"); self.assertEqual(it["issued"]["date-parts"], [[2021]])
    self.assertEqual(it["author"][0], {"family": "Kim", "given": "Minsu"})
def test_command_includes_citeproc_only_with_bibliography(self):
def test_pandoc_missing_exits_3_with_install_hint(self):   # PATH를 비워 실행, stderr에 "pandoc"
@unittest.skipUnless(shutil.which("pandoc"), "pandoc 없음")
def test_builds_docx_containing_korean_heading(self):      # zip 안 word/document.xml에 "서론"
def test_kr_template_first_line_selects_xelatex_and_loads_kotex(self):
    self.assertEqual(first_line, "% !TeX program = xelatex"); self.assertIn(r"\usepackage{kotex}", text)
def test_templates_have_document_and_sections(self):       # 국문: 국문초록·서론·연구방법·결과·논의·결론·참고문헌, 영문: Abstract·Introduction·Methods·Results·Discussion
@unittest.skipUnless(shutil.which("tectonic"), "tectonic 없음")
def test_templates_compile(self):
```

- [ ] **Step 2: 실패 확인**
- [ ] **Step 3: 스크립트와 틀 구현** — 국문 틀의 한글 글꼴은 `\setmainhangulfont{AppleMyungjo}`로 두고 다른 운영체제에서는 바꾸라는 주석을 단다. 영문 틀은 `orx-paper`의 기본 머리말을 쓴다.
- [ ] **Step 4: `SKILL.md`에 출력 절 추가** — 해외: `.orx/latex-templates/`에서 틀을 고르고 `refs_export.py --format latex`의 결과를 원고에 넣는다. 국내: 원고는 `paper.md`, 인용은 `[@ref_id]`, `refs_export.py --format csljson` 후 `build_docx.py`. 학술지의 워드 양식을 `--reference-doc`으로 준다. 한글 파일이 필요하면 워드 파일을 한글 프로그램에서 열어 저장하라고 안내한다. `REQUIRED_PHRASES["study-write"]`에 `"refs_export.py"`, `"build_docx.py"`를 더한다.
- [ ] **Step 5: 통과 확인** — pandoc과 tectonic이 없으면 두 테스트가 SKIP으로 나오는 것이 정상이다.
- [ ] **Step 6: Commit** — `git commit -m "feat(research-pack): reference export, docx build, LaTeX templates"`

### Task 10: study-review (리뷰 논문)

**Files:**
- Create: `research-pack/skills/study-review/SKILL.md`, `.../study-review/scripts/dedupe.py`, `.../study-review/scripts/prisma_flow.py`
- Test: `research-pack/tests/test_dedupe.py`, `research-pack/tests/test_prisma_flow.py`

**Interfaces:**
- Produces: `dedupe.py <out.json> <in.json>...` — 입력은 `{"results": [...]}` 또는 목록이고 각 항목은 `source`, `id`, `title`, `year`, `doi`를 가진다. 출력은 `{"records": [...], "removed": N, "by_source": {…}}`이고 합쳐진 항목은 `sources` 목록을 가진다.
- Produces: `prisma_flow.py <counts.json> --out <flow.svg> [--lang ko|en]`.

- [ ] **Step 1: 실패하는 테스트 작성**

```python
def test_same_doi_different_case_and_prefix_is_one(self):  # "10.1/AB"와 "https://doi.org/10.1/ab"
def test_same_title_and_year_without_doi_is_one(self):     # 대소문자·구두점만 다른 제목
def test_same_title_different_year_is_two(self):
def test_removed_count_and_merged_sources(self):
def test_accepts_bare_list_and_results_object(self):

def test_consistent_counts_produce_svg_with_numbers(self): # SVG에 식별·선별·포함 건수가 글자로 있다
def test_arithmetic_mismatch_fails_and_names_step(self):
    # identified 합 160, duplicates 30인데 screened 120 → 종료 코드 1, "screened"
def test_fulltext_excluded_reasons_listed(self):
def test_missing_field_exits_2(self):
def test_english_labels(self):                             # --lang en → "Records screened"
```

- [ ] **Step 2: 실패 확인**
- [ ] **Step 3: 두 스크립트 구현** — 맞아야 하는 식: `identified 합 − duplicates_removed = screened`, `screened − excluded_title_abstract = fulltext_sought`, `fulltext_sought − fulltext_not_retrieved = fulltext_assessed`, `fulltext_assessed − fulltext_excluded 합 = included`. SVG는 문자열로 직접 만든다.
- [ ] **Step 4: `SKILL.md` 작성**
  - description: `리뷰 논문 작성. 선행 논문을 조사해 서술적 리뷰나 체계적 문헌고찰을 쓸 때 쓴다. 검색 기록, 중복 제거, 선별표, 추출표, 흐름도를 남긴다.`
  - 담을 규칙: 설계 문서 5.8의 두 방식과 8단계. 기록 위치는 `<study>/review/`의 `protocol.md`, `search-log.csv`(DB, 검색식, 날짜, 건수), `screening.csv`(문헌, 포함 여부, 사유), `extraction.csv`, `counts.json`, `flow.svg`. 계획은 사용자 승인을 받고, 선별표는 사용자가 일부를 뽑아 확인한다. 구하지 못한 전문은 사유와 함께 적는다. 방법 절에 AI가 혼자 선별했다고 적고, 학술지가 사람 두 명의 독립 선별을 요구하는지 사용자에게 확인을 청한다. 원고는 `study-write`의 규칙과 스크립트를 쓴다. 리뷰 논문에는 자체 결과 데이터가 없으므로 `provenance_check.py` 대신 `prisma_flow.py`가 0으로 끝나야 한다.
  - `REQUIRED_PHRASES["study-review"] = ["dedupe.py", "prisma_flow.py", "search-log.csv", "독립 선별"]`
- [ ] **Step 5: 통과 확인**
- [ ] **Step 6: Commit** — `git commit -m "feat(research-pack): study-review skill"`

### Task 11: 설치와 전 과정 검증 (승인 후 실행)

**Files:**
- Modify: `research-pack/README.md`(검증 결과와 알려진 한계), `research-pack/tests/test_pack_structure.py`
- Create: `research-pack/tests/example-study/`(예시 연구 주제, 심어 둔 오류가 있는 중간 데이터, 규칙 파일)

**Interfaces:**
- Consumes: 앞선 모든 Task.

- [ ] **Step 1: 묶음 완성 검사 추가**

```python
def test_all_eight_skills_present(self):
    self.assertEqual({d.name for d in skill_dirs()}, {"study-flow", "study-simulate", "study-kr-search",
        "study-plan", "study-checkin", "study-write", "study-review", "study-cite-check"})
def test_required_phrases_cover_every_skill(self):
    self.assertEqual(set(REQUIRED_PHRASES), {d.name for d in skill_dirs()})
```

Run: 테스트 명령. Expected: 전부 PASS(도구가 없으면 2건 SKIP).

- [ ] **Step 2: 승인 요청** — 아래를 한 번에 묻고, 승인된 것만 진행한다.

| 할 일 | 명령 또는 대상 | 되돌리는 방법 |
|---|---|---|
| 도구 설치 | `brew install tectonic pandoc uv` | `brew uninstall tectonic pandoc uv` |
| 스킬 설치 | `ORX_BIN=<…>/openresearch-setup/OpenResearch.command research-pack/install.sh` | 앱의 Customize 화면에서 `study-*` 삭제 |
| KCI 인증키 | 사용자가 KCI 누리집에서 신청하고 `~/.config/research-pack/keys.json`(권한 600)에 직접 넣는다 | 파일 삭제 |
| 예시 연구 실행 | 앱에서 예시 연구 1건을 0~7단계까지 진행(AI 사용량이 든다) | 앱에서 프로젝트 삭제 |

- [ ] **Step 3: 도구 설치 후 건너뛰었던 테스트 확인** — Run: 테스트 명령. Expected: SKIP 0건, 전부 PASS.
- [ ] **Step 4: KCI 실제 호출 확인** — Run: `python3 research-pack/skills/study-kr-search/scripts/kr_search.py kci "근력" --limit 3`, 이어서 `--field keyword`로 한 번 더. Expected: 결과 JSON. 주소가 틀려 종료 코드 4가 나오면 KCI 문서의 요청 주소로 기본값을 고치고 테스트를 다시 돌린다. `--field keyword`가 "검색 조건이 없습니다"로 실패하면 README와 `SKILL.md`에 "제목 검색만 된다"고 적는다.
- [ ] **Step 5: 스킬 설치 확인** — Run: 설치 명령. Expected: 스킬 8건과 틀 2건의 JSON 출력, 각 `name`이 폴더 이름과 같다.
- [ ] **Step 6: 예시 연구 전 과정** — 설계 문서 6절의 항목을 하나씩 확인하고 README에 결과를 적는다.
  - 새 세션이 `study-flow`를 불러 `STATE.md`를 만든다.
  - 시뮬레이션 노드에 `assumptions.csv`, `run.json`, 시뮬레이션 꼬리표가 남는다.
  - `20-refs.csv`의 문헌이 `cite_check.py`를 통과한다.
  - `40-plan.md`가 `plan_check.py`를 통과한다.
  - 심어 둔 범위 밖 값과 개인정보 열을 `data_check.py`가 잡는다.
  - 결과에 시뮬레이션 출처를 일부러 넣으면 `provenance_check.py`가 막는다.
  - 해외용 PDF와 국내용 워드 파일이 만들어지고 한글이 깨지지 않는다.
  - 세션을 닫고 새로 열어도 `STATE.md`와 `paper_sync.py restore`로 이어진다.
- [ ] **Step 7: 스킬이 불리지 않은 단계 보완** — 6단계에서 AI가 해당 스킬을 읽지 않고 진행한 단계가 있으면 그 스킬의 description을 고치고 다시 설치해 재확인한다.
- [ ] **Step 8: Commit** — `git commit -m "docs(research-pack): end-to-end verification notes"`
