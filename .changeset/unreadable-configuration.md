---
"@upstreamhq/cli": patch
---

A service keeps running when a refresh cannot read its `upstream.yaml` file or repository. Starts and restarts are refused, with the reason, until a refresh succeeds.
