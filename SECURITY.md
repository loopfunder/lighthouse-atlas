# Security

The check treats pull request names, titles, paths, file modes and bytes as untrusted.
GitHub Actions reads the proposed merge as data using a read-only token for the fetch.
Checker code, project settings, geographic inputs, assignments and the existing atlas
come from the base commit. The workflow never checks out or executes pull request code.
The gate restricts the diff to a single slot file. The record checker parses bounded JSON
and makes no network requests. A final stage requires an accepted verdict from the checker.

## Removals

The creator can request removal through the desk. The desk app opens a pull request from
a `desk/remove-<item>` branch in this repository. The gate checks the app's user id from
`desk/project.json`, the head repository and branch from the event, and that the diff deletes
exactly one valid slot. That route has no submitted content.

## Reporting a problem

Report bypasses privately via this repository’s GitHub security reporting or to the creator,
`@msanchezgrice`. Include the affected path, the minimum details needed to reproduce the issue
and the behaviour you observed. Keep reproduction material out of public issues and pull requests.

The checker covers the submission mechanics, record structure and geographic plausibility. It does not verify the facts. Send
a factual or licensing discrepancy in a merged entry to the creator.
