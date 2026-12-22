# Manual evidence

Automated verification comes from exact Node test reporter events collected by
`node tools/run-tests.mjs` in `.test-results.jsonl` (ignored by Git). Manual
criteria require a reviewed JSON record in this directory. A criterion with
method `both` needs both a passing bound test and a fresh manual record.

Store one record per `*.json` file:

```json
{
  "requirement": "IOS-01",
  "criterion": "IOS-01.install",
  "revision": "0123456789abcdef0123456789abcdef01234567",
  "procedure": "Install the demo from Safari, relaunch from the Home Screen and check the standalone shell.",
  "environment": "iPhone Safari on a fictional demo network",
  "outcome": "pass",
  "date": "2026-12-22",
  "evidence": "Non-sensitive reference, for example the PR note recording the observation",
  "digest": "<output of node tools/evidence.mjs digest IOS-01 IOS-01.install>"
}
```

- `outcome` must be `pass` or `fail`; only `pass` counts toward verification.
- `revision` is the full 40-character commit hash that was tested.
- `digest` covers the requirement text, the criterion definition, the content of
  the item's declared `inputs` and `implementation` paths and the inputs and
  criteria of its dependencies. Changing any of those makes the record stale.
  Repeat the procedure and replace the record; never rewrite only the digest.
- Run `node tools/evidence.mjs digest <ID> <criterion-key>` to compute a digest
  and `node tools/evidence.mjs validate` to validate records.
- Two records for the same requirement and criterion are rejected as ambiguous.
- Do not commit private screenshots, credentials, personal records or member
  content. Use fictional data only and reference non-sensitive evidence.

No manual evidence records exist in this checkout yet. Pending review items stay
unverified until a person performs the procedure and records a result.
