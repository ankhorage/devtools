---
'@ankhorage/devtools': patch
---

Stop the managed release from refreshing dependency resolutions while versioning, and refuse to commit or publish a release candidate whose managed skills do not match the installed Devtools version. `package sync` accepts `--skip-dependencies` for this.
