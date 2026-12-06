#!/usr/bin/env python3
"""논문에 싣는 표·그림의 출처 점검. 결과(results) 절에 시뮬레이션 출처가 있으면 실패한다.

  provenance_check.py <study>

<study>/paper/results-manifest.json:
  {"items": [{"id": "table1", "section": "results"|"methods", "source": "<study 기준 상대 경로>"}]}
문제마다 한 줄: PROBLEM <id> <사유>
종료 코드: 0 통과, 1 문제 있음, 2 입력 오류.
"""
import json
import sys
from pathlib import Path, PurePosixPath

FOLDER_RULE = {"sim": "simulated", "data": "real", "results": "real"}
SECTIONS = ("results", "methods")


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    if len(argv) != 1:
        print("사용법: provenance_check.py <study>", file=sys.stderr)
        sys.exit(2)
    study = Path(argv[0])
    if not study.is_dir():
        print(f"study 폴더가 없습니다: {study}", file=sys.stderr)
        sys.exit(2)

    problems = []
    manifest_path = study / "paper" / "results-manifest.json"
    items = None
    if not manifest_path.is_file():
        problems.append(f"PROBLEM - {manifest_path} 가 없습니다. 논문의 표·그림마다 원본 파일을 적어야 합니다")
    else:
        try:
            data = json.loads(manifest_path.read_text(encoding="utf-8-sig"))
            items = data.get("items") if isinstance(data, dict) else None
            if not isinstance(items, list):
                raise ValueError
        except ValueError:
            problems.append("PROBLEM - results-manifest.json 을 읽지 못했습니다 ({\"items\": [...]} 형식이어야 합니다)")
            items = None

    if items is not None:
        if not any(isinstance(i, dict) and i.get("section") == "results" for i in items):
            problems.append("PROBLEM - results-manifest.json 에 section이 results인 항목이 없습니다")
        for item in items:
            if not isinstance(item, dict):
                problems.append("PROBLEM - 항목은 객체여야 합니다")
                continue
            item_id = str(item.get("id") or "-")
            section = item.get("section")
            source = str(item.get("source") or "")
            rel = PurePosixPath(source)
            if section not in SECTIONS:
                problems.append(f"PROBLEM {item_id} section은 results 또는 methods여야 합니다: {section}")
            if not source or rel.is_absolute() or ".." in rel.parts:
                problems.append(f"PROBLEM {item_id} source는 study 폴더 기준 상대 경로여야 합니다: {source}")
                continue
            path = study / rel
            if not path.is_file():
                problems.append(f"PROBLEM {item_id} 원본 파일이 없습니다: {source}")
                continue
            meta_path = path.with_name(path.name + ".meta.json")
            try:
                origin = json.loads(meta_path.read_text(encoding="utf-8")).get("origin")
            except (OSError, ValueError, AttributeError):
                problems.append(f"PROBLEM {item_id} 출처 꼬리표가 없습니다: {source}.meta.json")
                continue
            required = FOLDER_RULE.get(rel.parts[0])
            if required and origin != required:
                problems.append(f"PROBLEM {item_id} '{rel.parts[0]}/' 폴더인데 꼬리표가 {origin} 입니다")
            if section == "results" and origin != "real":
                problems.append(f"PROBLEM {item_id} 결과 절에 실제 데이터가 아닌 출처({origin})가 들어 있습니다")

    for line in problems:
        print(line)
    if problems:
        sys.exit(1)
    print(f"OK 표·그림 {len(items)}건 출처 확인")


if __name__ == "__main__":
    main()
