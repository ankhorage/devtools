---
'@ankhorage/devtools': minor
---

Migrate the managed ZORA Designer screenshot analysis from the retired `@ankhorage/utility/image` API to the published `@ankhorage/image` recognition primitives. Image now owns contour consolidation, the visual graph, OCR evidence and regional OCR recovery, while the skill keeps the ZORA component matching and ScreenSpec mapping. The skill resolves `@ankhorage/image` through Devtools, so target repositories no longer install separate Sharp/OpenCV engines, and the obsolete Utility `<0.6.0` Renovate restriction is removed. The analyzer's input contract is preserved: `ocr.langPath` stays required whenever OCR is enabled and trained data is never retrieved remotely, OCR reads the normalized encoded screen bytes directly in memory, and regional crops use single-line segmentation while the whole screen uses automatic segmentation.
