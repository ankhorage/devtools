---
'@ankhorage/devtools': patch
---

Update Devtools-owned dependencies: `fallow`, `knip`.

Run duplicate-code validation with the Fallow 4 CLI (`fallow config show` and
`fallow duplication --fail-on-findings`). Repositories with their own Fallow configuration must
rename `duplicates` to `duplication`; `fallow migrate v4` previews the change.
