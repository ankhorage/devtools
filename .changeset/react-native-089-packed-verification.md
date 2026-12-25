---
'@ankhorage/devtools': patch
---

Support React Native 0.89 in the release workflow's packed React Native verification. From 0.89 the temporary consumer installs `@react-native-community/cli` 21 and declares `@react-native/community-cli-plugin` directly, matching the published React Native template; 0.81 through 0.88 are unchanged.
