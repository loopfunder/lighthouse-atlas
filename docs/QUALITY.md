# Researching a lighthouse

Start with the standing tower named in the item. Find out which part a measurement describes, what changed when the keepers left, or how a navigator could recognise this particular light. Give each observation its own citation numbers so a visitor can follow the evidence.

**Your name beside a lighthouse on the chart.** The atlas shows your public handle beside the accepted lighthouse entry where visitors find its history and sources. The credit stays with that entry and appears on your contributor page.

| Minimum per record | Starter | Standard | Showcase |
| --- | ---: | ---: | ---: |
| Different research topics | 2 | 3 | 4 |
| Topics supported by two or more publishers | 1 | 1 | 2 |
| Independent source pages | 2 | 2 | 3 |
| Research distance from another entry, out of 100 | 35 | 45 | 55 |
| Contribution points for open items | 1 | 3 | 6 |

The base item's `spec.quality`, `min_sources` and `max_anchor_m` carry its thresholds. Open starter slots allow 1,200 m from the anchor, and standard and showcase slots allow 750 m. The point must lie inside the country's chart box, within 5 km of charted shoreline and more than 200 m from each accepted tower. The [entry format](FORMAT.md) defines the nine factual fields and the new `notes` field.

## Writing a note

Use up to six notes, one per topic. Choose `history`, `position`, `fabric` (materials and construction), `optics`, `service` or `access`. A note has three parts separated by a space, a vertical bar and another space.

```text
history | 1,2 | Thomas Fonnereau completed the twin towers in 1752 after Sir John Killigrew's earlier 1619 beacon failed over maintenance tolls.
fabric | 2 | Two white octagonal stone towers flank the central quarters while the deactivated western tower stands without its lantern.
```

These two lines come from the accepted Lizard Lighthouse entry, cut down to two of its sources. The first line cites entries 1 and 2 of the source list. Trinity House tells how the upkeep of Killigrew's 1619 tower went unpaid and names Fonnereau as the builder of the 1752 towers, and the Lighthouse Directory gives the same builder and both dates. The second line cites the Lighthouse Directory alone, which describes the octagonal stone towers, the quarters between them and the west tower without its lantern. These two observations give the visitor a reason for the present towers and a detail to look for on them. [Trinity House](https://www.trinityhouse.co.uk/lighthouses-and-lightvessels/lizard-lighthouse) · [Lighthouse Directory](https://www.ibiblio.org/lighthouse/engsw.htm)

Write each observation in plain text starting with a letter or number and ending with a full stop. Use 8–45 words, at least 6 distinct words, and at least 3 adjacent word pairs new to this record when the notes are read in order. The checker normalises Unicode and case and counts runs of letters and numbers. Keep within the existing 4,096-byte file limit. Every source in the array must appear in a note. Each note must reference one or more different source numbers from the list. Each publisher gets at most one source page. At least one URL must use an exact trusted host. Cite two publishers on a note only when each actually supports what it says.

Submitting the Lizard facts and its two URLs with only the history line gives **1 research topics, this slot needs at least 2 (add 1)**. At Ballycotton, a third observation explains how remote operation affected the keepers. Pigeon Point uses four topics and independently supports two, including an observation about the order of the original lens. [Passing studies](../test/fixtures/quality/pass/) · [Rejected studies](../test/fixtures/quality/lazy/) · [Founding tower teaching editions](../test/fixtures/seeds/)

## Comparing two entries

The checker compares every entry to every accepted peer at admission. It makes a set of word pairs from each note's text, excluding the topic label and reference numbers. It also makes a set of cited pages, discarding fragments, trailing slashes and a leading www. Reordering citations or changing a PDF page fragment earns no extra distance.

For either set, divide twice the number of shared elements by the total sizes of the two sets. Subtract the result from one and multiply by 100. If both records have notes, the wording supplies 80% of the score and the pages supply 20%. Historical peers without notes use the page score alone. The checker rounds down to a whole point. Against a current entry the larger of the two slot thresholds applies. An archival entry contributes no peer minimum. The independent 200 m tower exclusion also applies.

These comparisons fit inside the 33-record atlas. A single record has at most 6 source URLs of at most 512 characters and 6 notes of at most 45 words each, giving at most 264 adjacent word pairs. A pair comparison looks up at most 264 word pairs and 6 page identifiers. All notes together share the 4,096-byte entry budget. Topic, word and citation checks make bounded scans of those same six lines. Geography keeps its 260,000-vertex, 12-rectangle and 5 MiB expanded coastline limits.

Current rules apply to every new submission, including reopened slots. Publication checks the historical IDs and exact file digests in the base checkout's [legacy register](../desk/legacy.json). Only those bytes retain historical admission. The six archival records present at adoption have no field notes. Without notes, even an entry with three sources leaves a reader to determine which page supports its tower height. The enhanced founding studies demonstrate each tier without altering accepted files.

## Checking a study

Run the local check on your assigned new file. The example command illustrates the slot path. For a packaged example, run the independent witness tests, which use temporary peer catalogues.

```sh
node tools/desk-check/local.mjs lights/l007.json
node --test test/quality.test.mjs
npm test
```

The verdict names the first shortfall. Verify measurements and corroboration against the pages yourself. The offline checker can count independent publisher identifiers, references and overlapping wording. It cannot establish whether a claim accurately reflects the cited page.
