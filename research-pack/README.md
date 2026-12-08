# research-pack — 연구 동행 묶음

PreLab 앱에 들어 있는 스킬 묶음입니다. 연구 주제를 전달하면 사전 시뮬레이션, 문헌 조사,
재시뮬레이션, 연구계획서, 진행 점검, 논문 작성, 리뷰 논문 작성까지 한 흐름으로 이어집니다.

사용 방법: [GUIDE.md](GUIDE.md) (앱에서 연구를 시작해 논문까지 가는 순서)

순서대로 할 일: [CHECKLIST.md](CHECKLIST.md) (설치부터 연구 종료까지 체크리스트)

설계: `../docs/superpowers/specs/2026-12-07-research-pack-design.md`

## 폴더 구조

```
skills/      study-* 스킬. 각 폴더는 SKILL.md(AI가 따르는 규칙)와 scripts/(검사 스크립트)
templates/   LaTeX 틀 (국문, 영문)
install.sh   (공식 OpenResearch 앱용) 스킬과 틀을 명령으로 넣는다
tests/       스크립트 단위 테스트
```

| 스킬 | 하는 일 |
|---|---|
| study-flow | 길잡이. 현재 단계를 판별하고 기록 규칙을 정한다 |
| study-simulate | 사전 시뮬레이션과 재시뮬레이션 기록 |
| study-kr-search | 국내 학술지 검색(KCI) |
| study-cite-check | 인용 실재·근거 확인 |
| study-plan | 연구계획서 |
| study-checkin | 연구 진행 중 데이터 점검과 개인정보 차단 |
| study-write | 원저 논문 작성(해외 LaTeX, 국내 워드) |
| study-review | 리뷰 논문(서술적·체계적) |

## 설치

PreLab 앱에는 study 스킬 8개와 논문 틀 2개가 들어 있습니다. 따로 설치하지 않습니다.
앱을 빌드할 때 이 폴더의 `skills/`와 `templates/`가 앱 안에 들어가고, 대화를 시작할 때마다
대화 작업 폴더에 새로 써집니다.

스킬을 고친 뒤에는 앱을 다시 빌드합니다(저장소 최상위에서).

```bash
./scripts/build-macos-app.sh
```

결과: `dist/PreLab.app`. 앱을 끈 뒤 이것으로 응용 프로그램 폴더의 PreLab을 바꿉니다.

```bash
rm -rf /Applications/PreLab.app && mv dist/PreLab.app /Applications/
```

`install.sh`는 공식 OpenResearch 앱에 넣을 때만 씁니다.

다른 맥에 설치하려면 `scripts/package-macos-app.sh`로 `dist/PreLab.dmg`를 만듭니다.
순서와 준비물은 [docs/install-prelab-ko.md](../docs/install-prelab-ko.md)에 있습니다.

## 테스트

```bash
python3 -B -m unittest discover -s tests -v
```

pandoc이나 tectonic이 없으면 해당 테스트는 SKIP으로 나옵니다.

## 되돌리기

스킬을 빼려면 `skills/`에서 해당 폴더를 지우고 앱을 다시 빌드합니다.
