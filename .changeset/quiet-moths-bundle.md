---
'@ankhorage/devtools': patch
---

Compile all React Native entrypoints of a packed release candidate with one platform host and one Metro run per isolation scope, fail closed when platform setup fails, and verify publication through cache-revalidated exact-version metadata without redundant npm initialization.
