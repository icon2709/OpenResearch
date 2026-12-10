# PreLab: the operator's paper library for members

## Why

The operator (the user) built a paper library of about 185 papers with study
details, OCR text and categories. The member (송박사) runs PreLab on Windows
and needs the same library. The user asked for it to come with the installer
or through the server. The fork on GitHub is public and its CI builds the
Windows installer, so bundling papers there would publish them. It goes
through the members gate instead.

## What moves

From the operator's `<data dir>/library/`:

- `library.json` (the catalog)
- `papers/<id>.pdf`
- `details/<id>.json` (study details)
- `text/<id>.json` (page text, including OCR)

Backups (`text_before_ocr/`, `details_before_*`, …) and notes stay on the
operator's Mac. Only these four kinds of path are accepted by the gate.

## Gate

- Files are stored by content (sha256) in 3 MB parts under
  `library/blobs/<sha256>/<n>` in the private S3 bucket. A Lambda function URL
  request is at most 6 MB, and a binary body arrives base64-encoded (×4/3).
- `library/manifest.json` lists `{path, sha, size}` for the published library,
  with a version id and time.
- The operator (operator key): `GET /admin/library` (summary),
  `GET /admin/library/parts` (parts already stored), `PUT
  /admin/library/parts/<sha>/<n>`, `POST /admin/library {files}` (publish:
  every part must be stored with the right size; parts no longer listed are
  deleted).
- Members (approved only, no AI cap): `GET /library` (the manifest) and `GET
  /library/parts/<sha>/<n>` (only parts of the published library).

## PreLab

- Operator: 논문 서재 shows **회원에게 서재 보내기**. It hashes the four kinds
  of file, uploads only the missing parts, then publishes. A repeat press after
  adding papers sends only the new files.
- Member: opening 논문 서재 checks the gate. When the published version is not
  the one last received, PreLab downloads it in the background (progress shown
  on the page). Each file is checked against its sha256 before it is written.
  Files already the same are not downloaded again.
- Merge: the operator's papers replace entries with the same id; papers the
  member imported themself stay. Nothing on the member's side is deleted.
- Jobs run in the PreLab server process, so leaving the page does not stop
  them.

## Cost

About 0.23 GB in S3 (well under a cent a month) and about 0.23 GB of transfer
per full download (a few cents). Lambda calls are small.

## Not in v1

- Papers the operator removes stay on the member's side.
- Members cannot send papers back to the operator's library.
