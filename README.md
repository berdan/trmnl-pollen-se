# Pollen (Sverige) for TRMNL

A [TRMNL](https://trmnl.com) plugin that shows the pollen situation at a Swedish
measuring station: which pollen types are in the air today, how high the levels
are compared with normal, and how they have moved over the last two weeks.

- **Top three pollen types** at the chosen station, ordered by level. High and
  very high levels are shown inverted.
- **Level chart** for the last 14 days, one line per type on the shared scale
  *Inga – Låga – Måttliga – Höga – Mycket höga*.
- **Today's count and normal**, e.g. `2819 korn/m³ · normalt 327`.
- **Forecast flag** `prognos: stigande` when Pollenrapporten's forecast has a
  later day higher than the first.
- **Off-season screen** with Pollenrapporten's status text when nothing is in
  the air.
- All four TRMNL sizes: full, half horizontal, half vertical and quadrant.

The screens are in Swedish.

## Settings

| Setting | Description |
|---|---|
| Mätstation | One of Pollenrapporten's 23 measuring stations. |
| Visa mögelsporer | Also show the mould spores *Alternaria*, *Cladosporium* and *Epicoccum* (in spores/m³, no forecasts). Off by default. |

## Data and attribution

Pollen measurements and forecasts come from **Naturhistoriska riksmuseet,
[Pollenrapporten](https://pollenrapporten.se)**. They are read through the open
data published by **[Pollentoppen](https://pollentoppen.se/oppna-data/)**, which
also computes the normal curves and season summaries.

> Pollenmätningar från Naturhistoriska riksmuseet, Pollenrapporten.
> Bearbetning och beräknade värden från Pollentoppen (pollentoppen.se), CC BY 4.0.

- Pollentoppen's derived values are licensed under
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- The measurements and forecast texts belong to Naturhistoriska riksmuseet.
  Their API states no licence; see
  [Pollentoppen's notes on reuse](https://pollentoppen.se/om-data/).
- The plugin identifies itself to Pollentoppen with a `User-Agent` naming this
  repository, as they ask.

This repository's code is MIT licensed; the licence does not cover the data.

## How it works

TRMNL polls three of Pollentoppen's files per station:

- `/data/meta.json` for stations, pollen types and thresholds
- `/data/history/{station}/current.json` for this year's daily counts and normals
- `/data/forecast/{station}.json` for the latest forecast

`src/transform.js` runs in TRMNL's serverless Node runtime and reduces the
roughly 40 KB of input to about 2 KB. It works out today's level for each type
from Pollentoppen's thresholds and keeps the last 14 days of levels. It also
flags rising forecasts and sorts the types.

The Liquid views live in `src/`. `shared.liquid` holds the level chart, which
all sizes render with `{% render "level_chart" %}`.

## Development

Run the transform locally against downloaded copies of the three files:

```sh
mkdir -p /tmp/pollen && cd /tmp/pollen
for f in meta.json history/stockholm/current.json forecast/stockholm.json; do
  curl -s -A "TRMNL-Pollen-SE dev" "https://pollentoppen.se/data/$f" -o "$(echo $f | tr / _)"
done
cd - && node test/run_transform.mjs /tmp/pollen 2026-05-24
```

The second argument is an optional date that replays the situation on that day
of the current year.

The project follows [trmnlp](https://github.com/usetrmnl/trmnlp)'s layout.
`bin/trmnlp serve` previews it locally (it needs the `trmnl_preview` gem or
Docker), and `bin/trmnlp lint` checks it.

## Deployment

`.github/workflows/trmnl.yml` runs `trmnlp lint` on every pull request. On
`main` it also runs `trmnlp push --force`, which updates the TRMNL plugin with
the `id` in `src/settings.yml`. The push needs a `TRMNL_API_KEY` repository
secret.

## Known limitations

- The forecast format is unverified. Outside the season Pollentoppen's forecast
  has no days, so `prognos: stigande` and the forecast row assume the days look
  like Pollenrapporten's `levelSeries` (`pollenId`, `level`, `time`).
- Level boundaries follow Pollentoppen's thresholds, treating each threshold as
  the top of its level (for example, hazel 1–10 is low).
- In TRMNL's device render the chart can come out shorter than in the markup
  editor preview.
- `trmnlp push` sets the transform's runtime to serverless Node from the `.js`
  extension. It is not yet confirmed that serverless transforms run for people
  who install the recipe.
