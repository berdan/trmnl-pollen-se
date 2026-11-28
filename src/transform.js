// Reduces Pollentoppen's files (IDX_0 meta, IDX_1 current year, IDX_2 forecast)
// to what the screen shows. Deployed with trmnlp, it runs in TRMNL's serverless Node
// runtime, which calls run(input); transform(input) is the same logic.
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const WINDOW = 14;
// Mould spores: measured in spores/m³, no forecasts. Shown only when the user opts in.
const SPORES = ["alternaria", "cladosporium", "epicoccum"];

// Pollentoppen index: 0 = 1 Jan, 29 Feb is not counted (folded onto 28 Feb).
function dayIndex(isoDate) {
  const [, m, d] = isoDate.split("-").map(Number);
  let idx = 0;
  for (let i = 0; i < m - 1; i++) idx += MONTH_DAYS[i];
  return idx + Math.min(d, MONTH_DAYS[m - 1]) - 1;
}

function indexToDate(year, idx) {
  let m = 0;
  while (idx >= MONTH_DAYS[m]) { idx -= MONTH_DAYS[m]; m++; }
  return `${year}-${String(m + 1).padStart(2, "0")}-${String(idx + 1).padStart(2, "0")}`;
}

// 0 none, 1 low, 2 moderate, 3 high, 4 very high (Pollentoppen's bucketNames).
function bucket(value, t) {
  if (value === null || value === undefined) return null;
  if (value <= 0) return 0;
  if (value <= t.low) return 1;
  if (value <= t.medium) return 2;
  if (value <= t.high) return 3;
  return 4;
}

function lv(v, fallback) {
  return v === null || v === undefined ? fallback : v;
}

function round(v) {
  return v === null || v === undefined ? null : Math.round(v);
}

function transform(input) {
  const meta = input.IDX_0 || {};
  const hist = input.IDX_1 || {};
  const fc = input.IDX_2 || {};
  const fields = (input.trmnl && input.trmnl.plugin_settings &&
    input.trmnl.plugin_settings.custom_fields_values) || {};

  const asOf = fields.demo_date || hist.measuredThrough;
  if (!asOf || !hist.series) return input;
  const showSpores = String(fields.include_spores) === "true";
  const today = dayIndex(asOf);
  const from = Math.max(0, today - WINDOW + 1);

  const forecastByType = {};
  for (const d of fc.days || []) {
    // Shape unknown off-season; assumed to mirror Pollenrapporten's levelSeries.
    if (d && d.pollenId) (forecastByType[d.pollenId] = forecastByType[d.pollenId] || []).push(d);
  }

  const types = [];
  for (const p of meta.pollenTypes || []) {
    const isSpore = SPORES.indexOf(p.slugEn) !== -1;
    if (isSpore && !showSpores) continue;
    const series = hist.series[p.id] || [];
    const base = (hist.baseline && hist.baseline[p.id]) || [];
    const recent = series.slice(from, today + 1);
    const latest = series[today] === undefined ? null : series[today];
    const level = bucket(latest, p.thresholds);
    const fcDays = (forecastByType[p.id] || []).slice().sort((a, b) => String(a.time).localeCompare(String(b.time)));
    // Forecast levels use their own 0-7 scale, so compare forecast days with each other only.
    const forecastRising = fcDays.length > 1 && fcDays.slice(1).some(d => d.level > fcDays[0].level);
    const active = recent.some(v => v > 0) || fcDays.some(d => d.level > 0);
    if (!active) continue;
    types.push({
      name: p.sv,
      unit: isSpore ? "sporer/m³" : "korn/m³",
      latest,
      level,
      alert: level !== null && level >= 3,
      normal: round(base[today]),
      recentLevels: recent.map(v => bucket(v, p.thresholds)),
      forecastRising,
      forecast: fcDays.map(d => ({ date: String(d.time || d.date).slice(0, 10), level: d.level })),
    });
  }
  types.sort((a, b) => (lv(b.level, -1) - lv(a.level, -1)) || (b.forecastRising - a.forecastRising) || (lv(b.latest, 0) - lv(a.latest, 0)));

  return {
    station: hist.region,
    as_of: indexToDate(hist.year, today),
    window_start: indexToDate(hist.year, from),
    measured_through: hist.measuredThrough,
    types,
    any_alert: types.some(t => t.alert || t.forecastRising),
    forecast_text: fc.text || "",
    forecast_issued: fc.issued || null,
    end_of_season: !!fc.isEndOfSeason,
    bucket_names: (meta.bucketNames && meta.bucketNames.sv) || [],
    level_names: (meta.levelNames && meta.levelNames.sv) || [],
  };
}

// Serverless runtimes (TRMNL's and trmnlp's) call run(input); TRMNL's local runtime
// calls transform(input).
function run(input) {
  return transform(input);
}
