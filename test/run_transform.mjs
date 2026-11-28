// Runs src/transform.js against saved Pollentoppen files: node test/run_transform.mjs <dir> [demo_date]
import { readFileSync } from "node:fs";
import vm from "node:vm";
const [dir, demo] = process.argv.slice(2);
const read = f => JSON.parse(readFileSync(`${dir}/${f}`, "utf8"));
const ctx = {};
vm.runInNewContext(readFileSync(new URL("../src/transform.js", import.meta.url), "utf8"), ctx);
const out = ctx.transform({
  IDX_0: read("meta.json"), IDX_1: read("history_stockholm_current.json"), IDX_2: read("forecast_stockholm.json"),
  trmnl: { plugin_settings: { custom_fields_values: demo ? { demo_date: demo } : {} } },
});
const s = JSON.stringify(out);
console.log(`bytes=${s.length}`);
console.log(JSON.stringify({ ...out, forecast_text: out.forecast_text.slice(0, 60), types: out.types.map(t => ({ ...t, recent: t.recent.join(","), recentNormal: t.recentNormal.join(",") })) }, null, 1));
