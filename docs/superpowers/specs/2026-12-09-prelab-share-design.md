# PreLab: share a study with the operator

## Why

The operator (the user) and one member (송박사) run research together, but
each PreLab keeps its projects on its own computer. The operator needs to read
the member's research plan and simulator results without asking for files by
hand. The user chose a button the member presses ("운영자와 공유"), not
automatic sync of everything.

## What gets shared

When the member presses **운영자와 공유** on a project, PreLab sends a snapshot
of that project's `study/` folder (the research pack's record of the study) to
the members gate. A later press replaces the snapshot. The member can stop
sharing, which deletes it from the gate.

Included: everything under `study/`, for example `STATE.md`, `00-brief.md`,
`20-refs.csv`, `20-evidence.csv`, `40-plan.md` and its Word/PDF files, `sim/`,
`results/`, `paper/` and `review/`.

Left out, and listed to the member as not shared:

- `study/data/`: raw participant data may hold personal information the
  consent or IRB approval does not cover.
- `study/refs/raw/`: downloaded search results and papers (licence terms).
- Hidden files and folders (names starting with `.`).
- Files over 4 MB (a Lambda function URL request is at most 6 MB).
- More than 300 files or 50 MB in one share: refused.

AI chats are not shared in v1.

## Gate

Files are stored in a private S3 bucket under
`shares/<memberId>/<projectKey>/<version>/<path>`; a share record in the
table points at the current version.

Members (approved only, sharing does not touch the AI cap):

- `POST /shares/<projectKey>` `{title, files: [{path, size}], skipped: [{path, reason}]}`
  starts an upload and returns a version id.
- `PUT /shares/<projectKey>/<version>/file?path=<path>`: one file's bytes;
  the path and size must match the list.
- `POST /shares/<projectKey>/<version>/done`: checks every listed file
  arrived with its size, makes this version current and deletes the
  previous one.
- `GET /shares`: the member's own shares. `DELETE /shares/<projectKey>`: stop
  sharing.

Operator (operator key):

- `GET /admin/shares`: every share, newest first, with the member's name.
- `GET /admin/shares/<memberId>/<projectKey>`: one share's file list.
- `GET /admin/shares/<memberId>/<projectKey>/file?path=<path>`: one file,
  as an attachment unless it is plain text, Markdown, CSV, JSON or an image.

The gate checks paths itself too (relative, no `..`, not under `data/` or
`refs/raw/`), so the rules hold even for a modified client.

## App

- Member side: the project's study page gets a 운영자와 공유 panel showing
  when it was last shared, what was left out, a share button and a stop
  button. Routes `POST/GET/DELETE /api/projects/<id>/share`.
- Operator side: Settings → 운영자 gets 공유받은 연구: a list by member and
  project, and a file viewer (Markdown and text shown inline, others opened
  with the system viewer after download). Routes under `/api/operator/shares`.

## Approaches considered

1. Files sent by hand (KakaoTalk, email): nothing to build, but manual.
2. A shared cloud folder: no code, but setup on the member's computer and
   edit conflicts.
3. A share button through the existing gate (chosen by the user): one press,
   only what the member chooses, no new account.
