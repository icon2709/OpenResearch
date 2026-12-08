# 윈도우 PC에 PreLab 설치하기

윈도우 10·11(64비트) PC에서 PreLab을 쓰는 방법입니다. 맥은 [install-prelab-ko.md](install-prelab-ko.md)를 봅니다.

## 무엇이 바로 되고, 무엇이 준비가 필요한가

| 기능 | 그 PC에서 필요한 것 |
|---|---|
| 연구 시뮬레이터 (필요 인원·검정력 계산, `study/sim/` 기록) | 바로 됨. 인터넷·AI·Python 없이 앱 안에서 계산합니다. |
| 프로젝트 만들기, 파일·실험 기록 보기 | Git for Windows (처음 화면에서 **Git 설치**를 누르면 앱이 받아 줍니다) |
| 논문 서재 | 바로 됨. 빈 서재로 시작하고 본인 PDF를 넣어 씁니다. |
| 앱 안 AI 대화 (study 스킬로 연구 진행) | 본인 Claude 계정으로 Claude Code 설치·로그인. 사용량은 그 계정에서 나갑니다. |
| study 스킬의 검사 스크립트 | Python (아래 3번) |
| 워드 원고 | `pandoc` (필요할 때만) |
| 국내 논문 검색 (KCI) | 본인이 신청한 KCI 키 (아래 4번). 키는 신청한 인터넷(IP)에서만 됩니다. |

## 1. 설치 파일 받기 (PreLab을 만든 사람이 할 일)

설치 파일은 GitHub의 자동 검사(CI)가 main에 합쳐질 때마다 만듭니다.

1. GitHub의 PreLab 저장소에서 **Actions → CI**를 엽니다.
2. main 브랜치의 가장 최근 성공한 실행을 엽니다.
3. 아래쪽 **Artifacts**에서 `prelab-windows-installer`를 받습니다(압축 파일).
4. 압축을 풀면 나오는 `PreLab-Setup.exe`를 전달합니다.

받은 파일은 90일 동안 보관됩니다. 그 뒤에는 새 실행에서 다시 받습니다.

## 2. 설치하고 처음 열기

1. `PreLab-Setup.exe`를 실행합니다.
   - "Windows의 PC 보호" 창이 뜨면 **추가 정보 → 실행**을 누릅니다. 서명하지 않은 프로그램이라 나오는 경고입니다.
   - 관리자 권한 없이 본인 계정에만 설치됩니다(`%LOCALAPPDATA%\Programs\PreLab`).
   - 화면을 그리는 Microsoft Edge WebView2가 없으면 설치 중에 함께 받습니다.
2. 시작 메뉴의 **PreLab**을 엽니다.
3. 처음 화면 1단계 "코딩 에이전트 선택"에서 "계속하려면 Git을 설치하세요"가 나오면 **Git 설치**를 누릅니다.
   관리자 권한 없이 본인 계정에 설치되고, 끝나면 **계속**을 누를 수 있습니다.
   Claude Code가 아직 없어도 **계속**을 눌러도 됩니다. 시뮬레이터는 AI 없이 됩니다.
   - 주의: AI 도구가 하나도 없는 PC에서 처음 화면을 열면, PreLab이 무료 AI 도구 **OpenCode**를 자동으로
     받아 설치하고 기본 AI로 정합니다(약 180MB). OpenCode의 무료 모델은 대화를 OpenCode 회사 서버로 보냅니다.
     연구 데이터나 개인정보를 넣지 마세요. 이것을 피하려면 PreLab을 처음 열기 **전에** 3번의 Claude Code를
     설치·로그인해 둡니다. 이미 설치됐다면 설정의 에이전트 환경에서 Claude Code로 바꿉니다.
4. 2단계에서 분야를 하나 이상 고르고 **시작하기**를 누릅니다.
5. 왼쪽 메뉴의 **연구 시뮬레이터**로 계산이 되는지 확인합니다.
   예: 두 집단 사전-사후, 평균 차이 8, 표준편차 25, 사전-사후 상관 0.85 → 가상 실험 집단당 45명 안팎.

## 3. AI 대화와 스크립트 준비 (필요할 때만)

PowerShell을 열고 실행합니다. 설치 뒤에는 PowerShell과 PreLab을 닫았다가 다시 엽니다.

```powershell
winget install --id Git.Git -e
winget install --id OpenJS.NodeJS.LTS -e
winget install --id Python.Python.3.12 -e
```

```powershell
npm install -g @anthropic-ai/claude-code
```

```powershell
claude
```

- 마지막 명령으로 Claude Code를 처음 실행해 로그인합니다. 그 뒤 PreLab 처음 화면이나 설정에서 **다시 확인**을 누릅니다.
- Python을 python.org에서 받을 때는 설치 첫 화면의 **Add python.exe to PATH**를 켭니다.
- 워드 원고가 필요하면 `winget install --id JohnMacFarlane.Pandoc -e`.
- study 스킬은 윈도우에서 `python3` 대신 `python`을 쓰도록 되어 있고, 한글이 깨지지 않게 UTF-8로 실행됩니다.

## 4. KCI 키 저장 (국내 논문 검색을 쓸 때만)

PowerShell에서 실행하고, `KCI 키`가 나오면 키를 붙여 넣고 엔터를 누릅니다. 입력한 키는 화면에 보이지 않습니다.

```powershell
$k = Read-Host "KCI 키" -AsSecureString; $p = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($k)); New-Item -ItemType Directory -Force "$HOME\.config\research-pack" | Out-Null; Set-Content -Path "$HOME\.config\research-pack\keys.json" -Value (@{kci=$p.Trim()} | ConvertTo-Json -Compress) -Encoding ascii; "저장했습니다"
```

키를 AI 대화창에 붙여 넣지 마세요. 대화 기록에 남습니다. 다른 사람의 키를 받아 쓰지 마세요.

## 5. 데이터가 남는 곳

| 위치 | 들어 있는 것 |
|---|---|
| `C:\Users\<이름>\.local\share\prelab\` | 프로젝트 목록, 연구 파일, 논문 서재, 대화 기록 |
| `C:\Users\<이름>\.config\prelab\` | 앱 설정 |
| `C:\Users\<이름>\.config\research-pack\keys.json` | KCI 키 |

맥의 데이터를 윈도우로 옮기는 것은 지원하지 않습니다. 윈도우에서는 새로 시작합니다.

## 6. 문제가 생기면

| 증상 | 할 일 |
|---|---|
| "Windows의 PC 보호" 창 | **추가 정보 → 실행** |
| 처음 화면에서 Git이 없다고 나옴 | **Git 설치**를 누르거나 3번의 `winget install --id Git.Git -e` 후 **다시 확인** |
| AI가 "python3를 찾을 수 없음"이라고 함 | 3번대로 Python을 설치하고 PreLab을 다시 엽니다. |
| Microsoft Store 창이 열림 | 설정 → 앱 → 고급 앱 설정 → **앱 실행 별칭**에서 python.exe, python3.exe를 끕니다. |
| 국내 논문 검색이 거절됨 | KCI 키를 신청한 인터넷(IP)이 아닙니다. 그 IP에서 쓰거나 키를 새로 신청합니다. |
