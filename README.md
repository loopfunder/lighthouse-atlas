# Lighthouse Atlas

Explore working and historic lighthouses on a world chart. Every entry documents one tower with
its earliest lighting, structural height, status, coordinates and citations. Each station has a chart plate and a shareable field record. Open assignments show their research question, tier, estimated effort and illustrated brief.

The atlas is for exploration. Use official charts for navigation.

## Contributor credit

**Your name beside a lighthouse on the chart**

The atlas shows your public handle beside the accepted lighthouse entry where visitors find its history and sources. The credit stays with that entry and appears on your contributor page.

## Add a lighthouse

1. Open the [Help Build desk](https://loopfunder.com/help-build/lighthouse-atlas) and pick an
   available assignment. Read its file under `desk/items/`.
2. Research the named tower and fill in exactly one JSON file according to
   [the format](docs/FORMAT.md) and [the research quality floor](docs/QUALITY.md). Write a sourced observation for each required topic. Use the path in the item's `slot_path`.
3. Run `node tools/desk-check/local.mjs lights/l007.json`, substituting your slot. Once the last
   line begins with `ACCEPTED:`, open a pull request titled with the slot id. Follow
   [contribution rules](CONTRIBUTING.md) for the public lease reference.
4. The GitHub check reads the added file as data and compares it against rules and existing
   entries from the base checkout. Every item uses `check_kind: "auto"`: an entry that passes
   the check is merged automatically. Nobody approves an entry by hand.

## What the check does not prove

A program checks every entry: its format, coordinates (near the item's reference point, near
the charted coast and inside the named country), value ranges, citation form, coverage across field notes, and similarity to merged records. **It does not check whether each fact is true.** It never opens
the cited pages. Every entry cites public sources, so anyone can check the facts against them.
Before you submit, check each of the following yourself.

- The sources open, resolve to the named publishers, and contain relevant evidence about the
  same tower. Check publisher independence, especially when a report is mirrored, hosted by
  multiple domains or linked through a redirect.
- The spelling, country and decimal coordinates identify the tower itself. Check latitude
  and longitude signs and distinguish it from predecessors, visitor centres, relocated sites
  and nearby beacons. Confirm it is an eligible coastal lighthouse and a distinct entry.
- The year is the first operational lighting of that tower. Check the source for commissioning,
  first exhibition and construction dates when they differ.
- The height is the structure above its base, based on the cited measurement with any
  feet-to-metres conversion checked. Verify it against the source's definition and precision.
- The active flag matches the current role of the same tower as an aid to navigation.
  Independently confirm station transfers, retirement, modern equipment and temporary outages.
- You researched and cited reusable facts. Leave out unattributed copied material,
  incompatible bulk data, secrets, personal data and irrelevant or unsafe links.

If you find a wrong fact in a merged entry, report it with the source that contradicts it.

## Open the site locally

Node 22 for the tools. The site is static and needs no dependency install or asset build.

```sh
node tools/registry/build-lights-index.mjs --no-history
python3 -m http.server 8080
```

Open `http://localhost:8080/` and choose a marker or a directory link, or go to `#l002`.
The `--no-history` preview gives the seed entries their known creator credit. When deployed,
the registry indexes all merged entries and credits the author of each most recent addition
through the repository history, including the desk's builder attribution. The workflow generates
`lights/index.json` and the plates in `thumbs/` at publish time. The site can display the available seed files if the
index is missing, and identifies this state in the directory.

## Watch the chart

Choose a numbered marker with a pointer or keyboard. A built station opens its field record.
An open survey shows the chart plate, research tier, estimated minutes and a link to reserve that exact
assignment on the board. Shared links such as `#l007` open the same card.

Visible live views read the public activity feed and the published station index every 15 seconds.
A flag marks a claimed survey. An outlined marker pulses while its submission is being checked.
“Happening now” lists the builder, state and relative time. An accepted survey waits for its
published station record. If the desk is unreachable, the chart keeps checking the local index.
A temporary index failure preserves the last complete register. On a first visit without an index,
the viewer can still display the three published teaching files that load successfully.

Open **Replay** or add `?replay=1`. Pause, scrub or choose a speed to inspect arrivals and withdrawals.
Undated teaching stations appear first. Historical stations with no surviving record appear as
outlines. **Return to live** restores the current register and resumes polling.
Reduced motion starts replay paused, disables highlights and starts with visitor sharing off.
**Show visitors** and **Hide visitors** control anonymous presence on the chart.

The Pages artifact already includes `src/`, `lights/`, `thumbs/` and `shots/`. The viewer uses
`src/survey-sites.json` for the location of each assignment and the small card needed if a
withdrawal precedes an index update. Its consistency test compares all 33 sites against the
assignment briefs. The published viewer reads only public site assets and the optional desk services.

### Capture a replay

With a generated `lights/index.json`, an existing Playwright installation, headless Chromium
and `ffmpeg` with VP9 support, run this command.

```sh
node tools/make-replay.mjs
```

The tool captures the chart under its Pages path. It writes [the atlas history](shots/atlas-history.webm) and [its final frame](shots/atlas-history.jpg).
The [project recap](shots/replay.webm) and [recap poster](shots/replay.jpg) show the original atlas. Use `--out DIR` for a fresh output directory when captures already exist.
For a reproducible capture of the recorded arrivals, add `--timeline test/fixtures/live/desk.json`.
By default the tool requests the public timeline once. It blocks other external requests.
Use `--playwright PATH` for an existing module outside local resolution, `--browser PATH` for
an existing headless executable and `--single-process` where the host requires it.

Run `node --test test/live-world.test.mjs` for the state and contract tests. With the existing
Python Playwright package, `python test/live_viewer.py` exercises 375 px and 1440 px layouts
using an isolated copy of the Pages assets. The browser test accepts `--browser PATH` and
`--single-process` too. It uses local activity, timeline and presence responses.

## Verify and launch

```sh
npm test
node tools/desk-check/make-items.mjs --check
```

`npm test` runs the standalone gate, geography, verdict, workflow and site tests without
invoking Git. After the repository is initialized, the optional scratch repository integration
tests can also be enabled with `DESK_REAL_GIT_TESTS=1 npm test`.

- Set GitHub Pages to deploy from Actions and give the check a read-only workflow credentials.
- Require the `desk-check` status for the default branch. Block force pushes and deletion.
  Require the check on the current base for merges. Give the desk app its configured branch and
  merge access. The app performs merges. The repository workflows use read-only content
  permissions.
- Import `desk/words.json` and the assignments under `desk/items/` into the desk.
  Mark occupied slots as filled and confirm `check_kind: "auto"` at import.
- Once enabled, pushes to `main` generate the registry and assemble the static Pages deploy.
  The workflow skips Pages while the repository is private.

Code and documentation are Apache-2.0. Individual lighthouse records are CC BY 4.0.
The bundled coastline is Natural Earth public-domain data. See [NOTICE](NOTICE) and
[coastline provenance](docs/GEOGRAPHY.md).
