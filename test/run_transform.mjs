// Runs src/transform.js against saved Pollentoppen files: node test/run_transform.mjs <dir> [date]
// The optional date replays that day: it sets measuredThrough in the saved history and
// is used as today's date when reading the forecast.
import { readFileSync } from "node:fs";
import vm from "node:vm";
const [dir, date] = process.argv.slice(2);
const read = f => JSON.parse(readFileSync(`${dir}/${f}`, "utf8"));
const ctx = {};
vm.runInNewContext(readFileSync(new URL("../src/transform.js", import.meta.url), "utf8"), ctx);
const out = ctx.transform({
  IDX_0: read("meta.json"),
  IDX_1: { ...read("history_stockholm_current.json"), ...(date ? { measuredThrough: date } : {}) },
  IDX_2: read("forecast_stockholm.json"),
  trmnl: { plugin_settings: { custom_fields_values: {} } },
}, ...(date ? [date] : []));
const s = JSON.stringify(out);
console.log(`bytes=${s.length}`);
console.log(JSON.stringify({ ...out, forecast_text: out.forecast_text.slice(0, 60), types: out.types.map(t => ({ ...t, recentLevels: t.recentLevels.join(",") })) }, null, 1));
