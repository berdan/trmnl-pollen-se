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

// Today in Sweden as YYYY-MM-DD; forecast days are Swedish calendar dates. Built from
// parts because TRMNL's serverless Node lacks sv-SE locale data and formats in en-US.
function swedishToday() {
  const parts = {};
  new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Stockholm", year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(new Date()).forEach(p => { parts[p.type] = p.value; });
  return `${parts.year}-${parts.month}-${parts.day}`;
}

// calendarDate overrides today's date for replays.
function transform(input, calendarDate = swedishToday()) {
  const meta = input.IDX_0 || {};
  const hist = input.IDX_1 || {};
  const fc = input.IDX_2 || {};
  const fields = (input.trmnl && input.trmnl.plugin_settings &&
    input.trmnl.plugin_settings.custom_fields_values) || {};

  if (!hist.series) return input;
  // Early in the year measuredThrough is null and series is empty until the station's
  // first measurement, while the forecast may already have started.
  const asOf = hist.measuredThrough;
  const measured = !!asOf;
  const showSpores = String(fields.include_spores) === "true";
  const levelNames = (meta.levelNames && meta.levelNames.sv) || [];
  const bucketNames = (meta.bucketNames && meta.bucketNames.sv) || [];
  const today = measured ? dayIndex(asOf) : null;
  const from = measured ? Math.max(0, today - WINDOW + 1) : null;

  // The file is the latest forecast in full, so past days stay in it (all of them, if
  // a season ends without an end-of-season message). Start at today's date; if it is
  // missing, the forecast is stale and none of it is shown.
  const days = fc.days || [];
  const todayIdx = days.findIndex(d => d.date === calendarDate);
  const fcCurrent = todayIdx === -1 ? [] : days.slice(todayIdx);

  const types = [];
  for (const p of meta.pollenTypes || []) {
    const isSpore = SPORES.indexOf(p.slugEn) !== -1;
    if (isSpore && !showSpores) continue;
    const series = hist.series[p.id] || [];
    const base = (hist.baseline && hist.baseline[p.id]) || [];
    const recent = measured ? series.slice(from, today + 1) : [];
    const latest = !measured || series[today] === undefined ? null : series[today];
    const level = bucket(latest, p.thresholds);
    // A type missing from a day's levels has no forecast that day, which is not level 0.
    const fcDays = fcCurrent
      .filter(d => d.levels && d.levels[p.id] !== undefined && d.levels[p.id] !== null)
      .map(d => ({ date: d.date, level: d.levels[p.id] }));
    // Forecast levels use their own 0-7 scale, so compare forecast days with each other only.
    const forecastRising = fcDays.length > 1 && fcDays.slice(1).some(d => d.level > fcDays[0].level);
    const active = recent.some(v => v > 0) || fcDays.some(d => d.level > 0);
    if (!active) continue;
    const forecastToday = fcDays.length > 0 && fcDays[0].date === calendarDate ? fcDays[0].level : null;
    let label;
    if (latest !== null) label = bucketNames[level] + (forecastRising ? " · prognos: stigande" : "");
    else if (forecastToday !== null) label = "Prognos: " + levelNames[forecastToday] + (forecastRising ? ", stigande" : "");
    else label = "Ingen mätning" + (forecastRising ? " · prognos: stigande" : "");
    types.push({
      name: p.sv,
      unit: isSpore ? "sporer/m³" : "korn/m³",
      latest,
      level,
      alert: level !== null && level >= 3,
      label,
      normal: measured ? round(base[today]) : null,
      recentLevels: recent.map(v => bucket(v, p.thresholds)),
      forecastRising,
      forecast: fcDays,
      forecastToday,
    });
  }
  // Readings are 0 for "none" and null for "not measured". When every type's latest
  // reading is 0 and no forecast day is above 0, nothing is in the air: show the
  // no-pollen screen rather than types left in by a stray grain earlier in the window.
  if (types.every(t => t.latest === 0 && t.forecast.every(d => d.level === 0))) types.length = 0;
  types.sort((a, b) => (lv(b.level, -1) - lv(a.level, -1)) || (b.forecastRising - a.forecastRising) || (lv(b.latest, 0) - lv(a.latest, 0)) ||
    (lv(b.forecastToday, -1) - lv(a.forecastToday, -1)));

  return {
    station: hist.region,
    // The screen is dated today so that it visibly updates; stale flags measurements
    // older than yesterday.
    today: calendarDate,
    stale: measured && Date.parse(calendarDate) - Date.parse(asOf) > 86400000,
    window_start: measured ? indexToDate(hist.year, from) : null,
    measured_through: hist.measuredThrough,
    has_measurements: measured,
    types,
    any_alert: types.some(t => t.alert || t.forecastRising),
    // Off-season days is empty and text is Pollenrapporten's status message. Otherwise
    // the text speaks of "idag" and "imorgon", so it is shown only on the day it was
    // issued (no forecasts are issued at weekends).
    forecast_text: days.length === 0 || fc.issued === calendarDate ? fc.text || "" : "",
    forecast_issued: fc.issued || null,
    end_of_season: !!fc.isEndOfSeason,
    bucket_names: bucketNames,
    level_names: levelNames,
  };
}

// Serverless runtimes (TRMNL's and trmnlp's) call run(input); TRMNL's local runtime
// calls transform(input).
function run(input) {
  return transform(input);
}
