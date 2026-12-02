// Tests src/transform.js against Stockholm's forecast of 2026-03-25 (Wednesday), as sent
// by Pollentoppen, with small made-up measurements. Run: node --test test/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ctx = {};
vm.runInNewContext(readFileSync(new URL("../src/transform.js", import.meta.url), "utf8"), ctx);
const forecast = JSON.parse(readFileSync(new URL("fixtures/forecast-stockholm-2026-03-25.json", import.meta.url), "utf8"));

const HAZEL = "2a2a2a2a-2a2a-4a2a-aa2a-2a313a323233";
const ALDER = "2a2a2a2a-2a2a-4a2a-aa2a-2a313a323236";
const PINE = "2a2a2a2a-2a2a-4a2a-aa2a-2a313a323239"; // has no levels in the fixture
const thresholds = { low: 10, medium: 100, high: 1000 };
const meta = {
  pollenTypes: [
    { id: HAZEL, sv: "Hassel", slugEn: "hazel", thresholds },
    { id: ALDER, sv: "Al", slugEn: "alder", thresholds },
    { id: PINE, sv: "Tall", slugEn: "pine", thresholds },
  ],
  levelNames: { sv: ["Inga halter", "Låga", "Låga till måttliga", "Måttliga", "Måttliga till höga", "Höga", "Höga till mycket höga", "Mycket höga"] },
  bucketNames: { sv: ["Inga halter", "Låga halter", "Måttliga halter", "Höga halter", "Mycket höga halter"] },
};
// 2026-03-24 is day index 82; measurements run up to it.
const days = n => new Array(n).fill(5);
const measured = {
  region: "Stockholm", year: 2026, measuredThrough: "2026-03-24",
  series: { [HAZEL]: days(83), [ALDER]: days(83), [PINE]: days(83) }, baseline: {},
};
const unmeasured = { region: "Stockholm", year: 2026, measuredThrough: null, series: {}, baseline: {}, summary: {} };
const offSeason = { ...forecast, days: [], isEndOfSeason: true, issued: "2026-11-23", text: "Säsongen är slut." };

function run(hist, fc, today) {
  // JSON round trip: the merge variables are serialised, and it drops the vm realm.
  return JSON.parse(JSON.stringify(ctx.transform({ IDX_0: meta, IDX_1: hist, IDX_2: fc, trmnl: { plugin_settings: { custom_fields_values: {} } } }, today)));
}
const byName = (out, name) => out.types.find(t => t.name === name);

test("on the day of issue the whole forecast and its text are shown", () => {
  const out = run(measured, forecast, "2026-03-25");
  const alder = byName(out, "Al");
  assert.deepEqual(alder.forecast.map(d => d.level), [2, 4, 5, 4]);
  assert.equal(alder.forecastRising, true);
  assert.equal(alder.label, "Låga halter · prognos: stigande");
  assert.match(out.forecast_text, /^Idag väntas/);
});

test("later days start at today's date and hide the outdated text", () => {
  const out = run(measured, forecast, "2026-03-28"); // Saturday
  assert.deepEqual(byName(out, "Al").forecast, [{ date: "2026-03-28", level: 4 }]);
  assert.equal(byName(out, "Al").forecastRising, false);
  assert.equal(out.forecast_text, "");
});

test("a forecast without today's date is stale", () => {
  const out = run(measured, forecast, "2026-03-30");
  assert.ok(out.types.every(t => t.forecast.length === 0 && !t.forecastRising));
  assert.equal(out.forecast_text, "");
});

test("a type missing from levels has no forecast, not level 0", () => {
  const pine = byName(run(measured, forecast, "2026-03-25"), "Tall");
  assert.deepEqual(pine.forecast, []);
  assert.equal(pine.forecastToday, null);
});

test("before the first measurement the forecast alone is shown", () => {
  const out = run(unmeasured, forecast, "2026-03-25");
  assert.equal(out.has_measurements, false);
  assert.equal(out.today, "2026-03-25");
  assert.equal(out.window_start, null);
  assert.deepEqual(out.types.map(t => t.name), ["Al", "Hassel"]);
  const alder = byName(out, "Al");
  assert.equal(alder.latest, null);
  assert.equal(alder.normal, null);
  assert.deepEqual(alder.recentLevels, []);
  assert.equal(alder.label, "Prognos: Låga till måttliga, stigande");
});

test("off-season the status text is shown", () => {
  const out = run(measured, offSeason, "2026-11-29");
  assert.equal(out.forecast_text, "Säsongen är slut.");
});

// 2026-11-26 is day index 329. Readings are 0 for "none" and null for "not measured".
const lateSeries = values => [...new Array(329 - values.length + 1).fill(0), ...values];
const late = (hazel, alder, pine) => ({
  region: "Stockholm", year: 2026, measuredThrough: "2026-11-26",
  series: { [HAZEL]: lateSeries(hazel), [ALDER]: lateSeries(alder), [PINE]: lateSeries(pine) }, baseline: {},
});

test("the screen is dated today and flags measurements older than yesterday", () => {
  const out = run(late([0], [0], [3]), offSeason, "2026-12-02");
  assert.equal(out.today, "2026-12-02");
  assert.equal(out.measured_through, "2026-11-26");
  assert.equal(out.stale, true);
  assert.equal(run(late([0], [0], [3]), offSeason, "2026-11-27").stale, false);
});

test("before the first measurement nothing is stale", () => {
  assert.equal(run(unmeasured, forecast, "2026-03-25").stale, false);
});

test("when every latest reading is zero and no forecast is above zero, nothing is shown", () => {
  // Pine had one low reading in the window, as in Stockholm in late November 2026.
  const out = run(late([0], [0], [3, 0, 0]), offSeason, "2026-12-02");
  assert.deepEqual(out.types, []);
  assert.equal(out.forecast_text, "Säsongen är slut.");
});

test("a non-zero latest reading keeps the types", () => {
  const out = run(late([0], [0], [3]), offSeason, "2026-12-02");
  assert.deepEqual(out.types.map(t => t.name), ["Tall"]);
});

test("a missing latest reading is not the same as zero", () => {
  const out = run(late([0], [0], [3, null]), offSeason, "2026-12-02");
  assert.deepEqual(out.types.map(t => t.name), ["Tall"]);
  assert.equal(byName(out, "Tall").label, "Ingen mätning");
});

test("a forecast above zero keeps the types on a zero day", () => {
  const out = run({ ...measured, series: { [HAZEL]: new Array(83).fill(0), [ALDER]: new Array(83).fill(0), [PINE]: new Array(83).fill(0) } }, forecast, "2026-03-25");
  assert.deepEqual(out.types.map(t => t.name), ["Al", "Hassel"]);
});

test("today's date is ISO even when the runtime lacks Swedish locale data", () => {
  // TRMNL's serverless Node falls back to en-US, where sv-SE formatting gives "12/2/2026".
  const Real = Intl.DateTimeFormat;
  const enOnly = { ...Intl, DateTimeFormat: function (_locale, options) { return new Real("en-US", options); } };
  const isolated = { Intl: enOnly };
  vm.runInNewContext(readFileSync(new URL("../src/transform.js", import.meta.url), "utf8"), isolated);
  assert.match(isolated.swedishToday(), /^\d{4}-\d{2}-\d{2}$/);
});
