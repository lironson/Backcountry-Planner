# Site spec, version 1

A phone-friendly static page: enter a trip, pull the live forecast, get a cautious verdict, a timeline and a field card.

## 1. Forecast
`GET https://api.avalanche.ca/forecasts/en/products/point?lat={lat}&long={long}` (note `long`, not `lon`).

Tested Dec 21, 2026 from a github.io page: status 200, cross-origin allowed, no key. Fields used, all under `report`:
- `title`, `dateIssued`, `validUntil`, `timezone`, `highlights`, `confidence`
- `dangerRatings[]`: `date.value`, `date.display`, `ratings.alp|tln|btl.rating.value`
- `problems[]`: `type.display`, `comment`, `data.aspectElevations`, `data.likelihood.value`, `data.expectedSize.min|max`
- `summaries[]`: avalanche, snowpack and weather text

Rules:
- Save a real response as a test fixture before writing the parser.
- Read aspects **per elevation** from `aspectElevations` (`n_tln`, `s_alp`). `aspects` merges all bands and overstates or blurs the problem.
- `highlights`, `comment` and `summaries` contain HTML. Sanitise before display.
- Match ratings to the trip date in the forecast's own timezone.
- Always show issue and expiry times. Expired forecast, failed request, trip date not covered, or a rating value you don't recognise (off-season, no rating): no verdict better than NO-GO until the user enters a rating by hand, labelled as such.
- Keep the last forecast for offline use, clearly marked with its age.
- Follow the data sharing policy: credit Avalanche Canada, link to avalanche.ca, and credit any other issuing agency. https://avalanche.ca/data-sharing-policy
- Not yet read: the API terms at https://avalanche.ca/developers/terms (needs a browser). Read them before the site goes public.

- Checked Dec 21, 2026: `&date={ISO time}` returns the forecast live at that time. The page uses it for the day-before rating, since a forecast starts at the trip day. Unknown points return 200 with blank fields. Values seen beyond the five ratings: `earlyseason`, `norating`, `offseason`.
- The API terms page needs an Avalanche Canada login, so they are still unread.

## 2. Trip inputs
Name, lat/long, date, start time; elevation bands touched and ATES class for each; distance, gain, pace, breaks, maximum hours; party size, lowest AST level, least experience; transceiver, probe and shovel for every person; comms; field-check answers. Presets for usual zones, starting with Red Heather (49.785, -123.07). ATES comes from the user or an official map, never guessed by the page.

## 3. Trip Planner check
Read from the Avaluator Trip Planner v3.0 card (2025), which is a colour gradient. Cells on a colour boundary are rounded to the more cautious band. Checked against the card image Dec 21, 2026, all 20 cells: https://avysavvy.avalanche.ca/en-ca/the-avaluator-trip-planner

| Danger | Simple | Challenging | Complex | Extreme terrain |
|---|---|---|---|---|
| Low | Normal | Normal | Extra | Extra |
| Moderate | Normal | Extra (boundary) | Extra | Not recommended (boundary) |
| Considerable | Normal | Extra | Not recommended | Not recommended |
| High | Extra | Not recommended | Not recommended | Not recommended |
| Extreme | Not recommended | Not recommended | Not recommended | Not recommended |

Evaluate every segment; the worst one sets the result. The Avaluator name, card art and logos belong to Avalanche Canada: link to the card, don't copy it.

## 4. Verdict
House rules, confirmed Dec 21, 2026. They are not Avalanche Canada's.
- **NO-GO:** any segment Not recommended; anyone missing transceiver, probe or shovel in avalanche terrain; forecast unusable; required input blank.
- **GO WITH MODIFICATIONS:** any segment Extra caution; any persistent or deep persistent slab in a band the trip touches; danger rising on the trip day; party of two; lowest AST below 1 (Simple terrain only).
- **GO:** none of the above. Never shown without "planning aid, not a safety guarantee".
- Gaps filled, always the cautious way. NO-GO: party of one; no AST above Simple terrain; any field sign (avalanches, instability, recent loading, critical warming); forecast loaded for another location; last forecast request failed. At best GO WITH MODIFICATIONS: hand-entered rating; day-before rating unknown, so danger is treated as rising.
- A hand-entered rating counts only for its date, and can raise a live forecast rating but not lower it.
- Always list the reasons and what would have to change.

## 5. Field check
Avalanches seen today or yesterday, whumpfing or cracking, recent loading, critical warming, persistent slab, danger Considerable or higher, slope angle, terrain traps, convex shape, open slope. Any instability sign means retreat to the simpler plan. Scoring is from the Slope Evaluator card v3.0 (2025), read Dec 21, 2026. It has no convex-shape item, so that is a reminder only. Blanks count as yes. Original instruction: take scoring from the current Avalanche Canada slope evaluation card, not from memory. If it can't be found, show an unscored checklist.

## 6. Timeline
From distance, gain, pace, breaks and maximum hours: arrival at each decision point, hard turnaround, return time, call-out time. Compute sunset from lat/long. Warn if the plan exceeds the limit or returns within 2 hours of dark.

## 7. Output
- One-screen field card that works offline, with copy and print.
- Trip plan for an emergency contact, generated on the phone and never uploaded.
- Trip log with outcomes in browser storage, with export and import, since clearing browser data deletes it.

## Test cases
- Dec 20, 2026 example: Alpine Considerable, Treeline Moderate, Below treeline Low, wind and persistent slab; treeline Challenging, party of two: GO WITH MODIFICATIONS.
- Same trip with High at treeline: NO-GO.
- Expired forecast, API down, unknown rating, blank ATES, missing probe: each NO-GO.

## Weather
Open-Meteo, no key, free for non-commercial use. Context only: it never changes the verdict.

## Not in version 1
AI analysis, road status, conditions-report search. These need a server to hold an API key. Do them in Claude Code chat.

## Build order
Fixture and parser with tests; verdict functions with tests; page; field card and offline; publish.
