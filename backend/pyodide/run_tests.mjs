// Runs the engine's pytest suite inside Pyodide (CPython compiled to WebAssembly), the runtime
// the browser app will use (roadmap ADR-002). Usage: ./fetch_wheels.sh && npm test [-- pytest args]
// FastAPI does not ship to the browser: tests/test_api.py runs through app/router.py only.
import { loadPyodide } from "pyodide";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const backend = path.resolve(here, "..");
const wheels = path.join(here, "wheels");
if (!fs.existsSync(wheels)) {
  console.error("Missing ./wheels: run ./fetch_wheels.sh first.");
  process.exit(2);
}

const t0 = performance.now();
const py = await loadPyodide();
// From the Pyodide distribution (./fetch_wheels.sh). cryptography: pdfminer imports it (runtime).
// pillow + fonttools: fpdf2, which only the tests use to build sample bank statements.
await py.loadPackage(["pydantic", "cryptography", "pillow", "fonttools"], { messageCallback: () => {} });
for (const w of fs.readdirSync(wheels).filter((f) => f.endsWith(".whl"))) {
  py.FS.writeFile(`/tmp/${w}`, fs.readFileSync(path.join(wheels, w)));
  py.runPython(`import zipfile, site; zipfile.ZipFile('/tmp/${w}').extractall(site.getsitepackages()[0])`);
}
py.FS.mkdir("/backend");
py.FS.mount(py.FS.filesystems.NODEFS, { root: backend }, "/backend");
// the setup wizard's copy of the engine's rules, checked against the engine (tests/test_blank_workbook.py)
py.FS.mkdirTree("/frontend/src/setup");
py.FS.mount(py.FS.filesystems.NODEFS, { root: path.resolve(backend, "../frontend/src/setup") }, "/frontend/src/setup");
console.log(`Pyodide ${py.version} ready in ${Math.round(performance.now() - t0)} ms`);

py.globals.set("ARGS", py.toPy(process.argv.slice(2)));
const code = py.runPython(`
import os, sys
sys.dont_write_bytecode = True
os.chdir("/backend")
sys.path.insert(0, "/backend")
import pytest
int(pytest.main(["-q", "-rs", "-p", "no:cacheprovider", "--ignore=pyodide", *ARGS]))
`);
process.exit(code);
