// Builds the demo workbook ("dados de exemplo") under Pyodide, the engine's own runtime: the synthetic
// workbook of tests/fixture_workbook.py (fictitious people Ana and Bruno), always in the current template
// version, with no CPython and no data/ on the build machine (#253). The engine build calls it.
//   node make_demo.mjs <out.xlsx>     (needs `npm ci && ./fetch_wheels.sh` here first)
import { loadPyodide } from "pyodide";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const backend = path.resolve(here, "..");
const wheels = path.join(here, "wheels");
const out = process.argv[2];
if (!out) {
  console.error("Usage: node make_demo.mjs <out.xlsx>");
  process.exit(2);
}
// the engine's own pure wheels; pydantic comes from the Pyodide distribution
const present = fs.existsSync(wheels) ? fs.readdirSync(wheels) : [];
const needed = ["openpyxl-", "et_xmlfile-"].map((p) => present.find((f) => f.startsWith(p) && f.endsWith(".whl")));
if (needed.includes(undefined)) {
  console.error("Missing engine wheels: run `cd backend/pyodide && npm ci && ./fetch_wheels.sh` first.");
  process.exit(2);
}

const py = await loadPyodide({ stdout: () => {}, stderr: (s) => console.error(s) });
await py.loadPackage(["pydantic"], { messageCallback: () => {} });
for (const w of needed) {
  py.FS.writeFile(`/tmp/${w}`, fs.readFileSync(path.join(wheels, w)));
  py.runPython(`import zipfile, site; zipfile.ZipFile('/tmp/${w}').extractall(site.getsitepackages()[0])`);
}
py.FS.mkdir("/backend");
py.FS.mount(py.FS.filesystems.NODEFS, { root: backend }, "/backend");
py.runPython(`
import sys
sys.dont_write_bytecode = True
sys.path.insert(0, "/backend")
from pathlib import Path
from tests.fixture_workbook import build
build(Path("/tmp/demo.xlsx"))
`);
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, py.FS.readFile("/tmp/demo.xlsx"));
console.log(`demo workbook: ${out} (${Math.round(fs.statSync(out).size / 1024)} kB)`);
