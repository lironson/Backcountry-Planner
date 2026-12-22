# backcountry.

Ski tour planner. Enter a trip, load the live Avalanche Canada forecast and weather, and get a cautious verdict with reasons, a timeline, a slope check, a field card that works offline, and a trip plan for your contact.

**Planning aid, not a safety guarantee.** It does not replace training, a guide, field observations or your group's judgement. The verdict rules are this site's own, not Avalanche Canada's.

## Run
Plain HTML, CSS and JavaScript. No build step.

```bash
npm start
```

```bash
npm test
```

`npm start` serves the page at http://localhost:8000.

## Publish
Settings > Pages > Deploy from a branch > `main`, `/ (root)`.

## Files
- `js/verdict.js`: danger, terrain and party rules. Pure functions, tested.
- `js/timeline.js`: timing, turnaround, sunrise and sunset. Pure functions, tested.
- `js/forecast.js`, `js/weather.js`: API parsing, tested on saved responses in `tests/fixtures`.
- `js/charts.js`, `js/app.js`: charts and page.
- `css/brand.css`: copy of the brand file from lironson.github.io, with fonts bundled.
- `sw.js`: offline copy of the page. New files must be added to its list.
- `SPEC.md`: rules and sources.

## Privacy
Trips, logs and contact details stay in the browser. Only the coordinates (and elevation, for weather) are sent, to Avalanche Canada and Open-Meteo.

## Credit
Forecasts by [Avalanche Canada](https://avalanche.ca) and partner agencies. Weather by [Open-Meteo](https://open-meteo.com/), CC BY 4.0. Fonts under the SIL Open Font License, see `fonts/`.
