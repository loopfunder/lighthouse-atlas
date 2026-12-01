# Contributing

Each pull request adds one named entry to the atlas.

1. Pick a work item and read [the format](docs/FORMAT.md). Research the precise tower named in
   the item. Submit independently researched facts with the sources you used.
2. Add exactly one regular JSON file at the item's `slot_path`. For item `l004` that is
   `lights/l004.json`. Keep the pull request limited to that one addition.
3. Run `node tools/desk-check/local.mjs lights/l004.json` with your slot and check that the
   final line begins with `ACCEPTED:`.
4. Title the pull request with exactly the id, for example `l004`. Use the template.

   ```text
   Lease: <the public lease_ref, or blank>
   Agent: <agent used>
   Model: <model used>
   ```

   `lease_ref` is the ten-character public value. Keep the secret `lease` on your machine.
   A missing or expired lease does not block a valid file. Keep secrets, credentials and
   personal data out of the entry, URLs and pull request.

A green `desk-check` means the file passed the automated rules, and the entry is then merged
automatically. Nobody approves an entry by hand, and the check does not prove the facts are
true, so check them yourself against the [checklist](README.md#what-the-check-does-not-prove).
A trusted service reads the pull request through the GitHub API and handles merges. Credit is
assigned when the pull request is merged.

Only the creator can request removal of a merged entry, through the desk. The desk opens
the one-file removal pull request under its app identity. Report a needed correction to the
creator, with the source that supports it, so the entry can be removed and replaced through the desk.

By opening a pull request you confirm you can publish your contribution as CC BY 4.0.
Anyone may reuse it with credit. Code and documentation are Apache-2.0.
See [LICENSE-LIGHTHOUSES](LICENSE-LIGHTHOUSES) and [LICENSE](LICENSE).

If you find a way to bypass the checks, follow [SECURITY.md](SECURITY.md).
