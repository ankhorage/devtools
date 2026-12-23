---
'@ankhorage/devtools': patch
---

Sort Bun built-ins alongside Node built-ins whether ESLint runs under Node or Bun. This keeps `bun:test` before `node:vm` in both environments.
