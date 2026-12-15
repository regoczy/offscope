---
name: view
description: Open the out-of-scope findings log (TODO.yaml) as an HTML page in the browser.
disable-model-invocation: true
---

Run `node "${CLAUDE_PLUGIN_ROOT}/dist/offscope.mjs" view` and give the user the path of the page it
printed. The page opens in the default browser; if the command says it could not open one, ask the
user to open that file. If it fails because there is no `TODO.yaml`, say that `/offscope:init`
sets one up.
