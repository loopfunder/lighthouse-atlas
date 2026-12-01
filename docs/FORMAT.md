# Lighthouse entry format

Pick an item from `desk/items/`. It names one tower, its country, an approximate reference
position and a starting source. Add just the item's `slot_path`, a UTF-8 JSON file under
`lights/`. Open the pull request with the item id as its title.

Read the [research quality floor](QUALITY.md) for the topic, corroboration and distance requirements of your slot.

**Your name beside a lighthouse on the chart**

The atlas shows your public handle beside the accepted lighthouse entry where visitors find its history and sources. The credit stays with that entry and appears on your contributor page.

## Fields

| Field | What to write |
| --- | --- |
| `id` | The assigned id, `l001` through `l033`, exactly matching the filename stem. |
| `name` | The item's exact spelling, in Unicode NFC. Names start with a letter or number. They can contain letters, combining marks, numbers, spaces and `.,'’()&-`, up to 90 Unicode characters, with no leading or trailing whitespace. |
| `country` | The item's uppercase two-letter country code. The launch codes are `AU`, `CA`, `GB`, `IE`, `NZ` and `US`. |
| `latitude` | A JSON number in decimal WGS 84 degrees, from −90 to 90. North is positive. |
| `longitude` | A JSON number in decimal WGS 84 degrees, from −180 to 180. East is positive. |
| `first_lit` | Whole year from 1500 through 2026 when the named standing tower first showed an operational light. Find its first lighting even if a light occupied the site earlier. |
| `height_m` | Tower height in metres, 1 through 150 inclusive. Measure the structure above its base through the top of the lantern when present. If the authority reports a structural tower height, use its measurement and cite it. For feet, multiply by 0.3048 and round to the source's useful precision. |
| `active` | JSON boolean. Use `true` if this tower is still in service as an aid to navigation, including a modern beacon in the tower. Use `false` if it has been withdrawn or replaced by a beacon on a different structure. Temporary outages and visitor access are separate facts. |
| `sources` | Array of 2–6 direct HTTPS links from distinct publishers. The assigned item can require at least 3. At least one link must use an exact trusted host from `desk/geography.json`. |
| `notes` | Array of field notes. Give each a distinct topic, the 1-based numbers of its supporting sources, and an original observation. Follow the delimiters in the example and the limits in [QUALITY.md](QUALITY.md). |

New submissions require all ten fields. Publication recognizes the exact historical records listed in the trusted base checkout’s [legacy register](../desk/legacy.json). The checker rejects an empty file, a UTF-8 byte
order mark, malformed UTF-8, NUL, anything over 4,096 bytes, invalid JSON, objects or arrays beyond
depth 2, duplicate keys even when escaped, reserved keys `__proto__`, `constructor` and
`prototype`, and numbers that cannot be represented as finite JSON numbers. JSON field order and
normal JSON whitespace are immaterial. Numeric tests use JavaScript binary64 values.

## Example

This teaching edition of Point Reyes separates the retired light from the working station and ties each observation to its source.

```json
{
  "id": "l001",
  "name": "Point Reyes Lighthouse",
  "country": "US",
  "latitude": 37.9956,
  "longitude": -123.0232,
  "first_lit": 1870,
  "height_m": 11.3,
  "active": false,
  "sources": [
    "https://www.nps.gov/places/point-reyes-lighthouse.htm",
    "https://www.history.uscg.mil/Browse-by-Topic/Assets/Land/Lighthouses-Light-Stations/Article/1976532/point-reyes-lighthouse/"
  ],
  "notes": [
    "service | 1,2 | The iron tower went dark in 1975 after serving ships rounding Point Reyes for 105 years.",
    "fabric | 2 | Sixteen iron faces enclose the lantern tower, whose frame is bolted directly to the rock.",
    "position | 1 | Ships sailing north from San Francisco Bay must round a headland that reaches ten miles out to sea."
  ]
}
```

## Location

- Use the **tower position**. Visitor centres, parking lots, range-light partners, predecessors
  and modern replacements elsewhere can have their own coordinates.
- The point must fall in a generous rectangle for the country. Each rectangle in
  `desk/geography.json` is `[west, south, east, north]`, with inclusive endpoints. These
  rectangles are geographic plausibility checks. Some include parts of neighbouring countries
  and offshore water.
- The point must be within the item's `spec.max_anchor_m` of its `spec.anchor`, a
  `[longitude, latitude]` pair on the base branch. The reference can be approximate. Use the
  best supported tower coordinate in your file.
- The nearest point anywhere along a bundled coastline segment must be within 5 km. Distances
  are measured on a sphere of radius 6,371,008.8 m, along minor great-circle arcs. A tolerance
  of one micrometre at each distance threshold absorbs floating-point round-off.
- A location at or within 200 m of any merged tower is a copy, regardless of field order, name,
  height, dates, sources, country, coordinate precision or formatting. The two representations
  of the antimeridian and all longitudes at the same pole identify the same point. Geographic
  rotations and mirror positions refer to other places. Each launch slot identifies a different
  tower, and its location must also pass the anchor test.
- Natural Earth’s ocean shoreline is a generalized outline. Small offshore structures, lakes,
  rivers and some islands are outside its coverage. Ask the creator about a location discrepancy
  instead of moving the pin onto the charted line. [Dataset notes](GEOGRAPHY.md)

## Citation links

Use direct pages or documents in plain ASCII URL form, up to 512 characters each. Encode ordinary
spaces and non-ASCII path characters using standard percent escapes as necessary. Use lowercase
`https://`, a dotted public DNS hostname of at most 253 characters and a non-root path. The check rejects credentials,
explicit ports, IP literals, trailing hostname dots, whitespace, backslashes, reserved private or placeholder domain suffixes, malformed percent
escapes and percent escapes for ASCII control characters, slash or backslash. Fragments such as
`#page=13` are allowed. The numeric selectors `?id=` on Parks Canada’s designated heritage
buildings record route and `?page_id=` on the California State Parks home route are supported.
Both take 1–10 digits. An omitted slash on the California home route is equivalent to `/`. Other query strings are rejected. A path made entirely of slashes is a root path.

The offline DNS screen excludes `localhost`, `local`, `internal`, `invalid`, `example`, `test`, `onion`, `alt`, `home.arpa`, and the documentation domains `example.com`, `example.net` and `example.org`, including their subdomains. The check does not test DNS registration or reachability, and nobody verifies them by hand.

Trusted hosts match the hostname exactly after lowercasing, with only the variants explicitly
listed in `desk/geography.json`. A bare hostname and its `www.` spelling share a publisher even when only one spelling earns trusted-host credit. The check groups listed aliases under their publisher. Other
hosts are grouped by hostname with a leading `www.` removed. Repeating a link, adding a fragment
or using another page on the same publisher cannot supply a second citation. The check never opens these URLs,
and nobody confirms by hand that unlisted domains and subdomains are independent publishers or that
the cited material appears on the final destination. Make sure of both yourself.

Use a current light list or the operating agency for position and status, and a heritage
designation, custodian or archive for history and dimensions. Look for the first exhibition of
the light in the same tower and the structure's height. If sources disagree, cite the source you
followed. Submit independently researched facts. Credit or cite sources
without copying prose, photos or third-party bulk datasets.

## Run the check

With Node 22 and this checkout, run the command using your assigned path.

```sh
node tools/desk-check/local.mjs lights/l007.json
```

The last line should start with `ACCEPTED:` and show country, year, tower height, service
status, distance to the map coastline and the source count. The local check excludes the slot
file being checked from the copy comparison. In pull requests, the gate also checks that exactly
one regular file is newly added at an open slot, is at most 4,096 bytes and that the title, after trimming surrounding whitespace, is the slot id. Only the desk can submit an authenticated one-file removal, from the removal branch for that slot. The gate caps the change list at 4,096 bytes before parsing it. The workflow reads the
item, chart, trusted hosts and merged atlas from the base checkout and checks that the fetched merge has the base and head revisions named by the event.

The checker caps the parsed entry at 4,096 bytes and 2 container levels, URLs at 6 of up to 512
characters, country rectangles per country at 12, coastline vertices at 260,000, and merged
entries at 33. Coastline decompression is capped at 5 MiB. Missing or malformed base data or
exhausted limits cause rejection. If the message points to the base checkout, contact the creator.
A passing verdict merges the file automatically; nobody reviews it by hand. The check does not
prove the facts are true: see the checklist in the
[README](../README.md#what-the-check-does-not-prove).
