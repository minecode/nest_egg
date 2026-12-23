// Self-hosts the Python engine for worker mode (roadmap Phase 2, ADR-002/003): no CDN at runtime.
//   npm run engine    writes public/engine/ (gitignored); Vite serves it in dev and copies it to dist/
//
// What goes in, all same-origin static files:
//   pyodide-<version>/   Pyodide runtime + pydantic wheels and the lock file it checks them against
//                        (from backend/pyodide/node_modules: `cd backend/pyodide && npm ci && ./fetch_wheels.sh`)
//   wheels/              pure-Python wheels the engine needs that Pyodide does not ship (openpyxl, et_xmlfile)
//   engine-<hash>.zip    backend/app (*.py and app/data/*.json only; no tests, no workbooks, no main.py)
//   manifest.json        what the worker loads; fetched with no-cache so a deploy is picked up at once
//   demo.xlsx            the synthetic demo workbook, built here (backend/pyodide/make_demo.mjs)
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateRawSync } from 'node:zlib'

const frontend = fileURLToPath(new URL('../../', import.meta.url))
const repo = join(frontend, '..')
const pyodideSrc = join(repo, 'backend/pyodide/node_modules/pyodide')
const wheelsSrc = join(repo, 'backend/pyodide/wheels')
const appSrc = join(repo, 'backend/app')
const out = join(frontend, 'public/engine')

// Pyodide packages the engine loads with loadPackage (pydantic and its dependencies).
const PYODIDE_PACKAGES = ['pydantic', 'pydantic-core', 'annotated-types', 'typing-extensions', 'typing-inspection']
// Pure wheels from backend/pyodide/wheels the engine imports (pytest & co. are test-only).
const ENGINE_WHEELS = ['openpyxl', 'et_xmlfile']
const PYODIDE_FILES = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip']

function fail(msg) {
  console.error(msg)
  process.exit(1)
}

if (!existsSync(pyodideSrc)) fail('Missing backend/pyodide/node_modules/pyodide: run `cd backend/pyodide && npm ci && ./fetch_wheels.sh`.')
if (!existsSync(wheelsSrc)) fail('Missing backend/pyodide/wheels: run `cd backend/pyodide && ./fetch_wheels.sh`.')

const version = JSON.parse(readFileSync(join(pyodideSrc, 'package.json'), 'utf8')).version
rmSync(out, { recursive: true, force: true })
const pyOut = join(out, `pyodide-${version}`)
mkdirSync(pyOut, { recursive: true })
mkdirSync(join(out, 'wheels'))

for (const f of PYODIDE_FILES) copyFileSync(join(pyodideSrc, f), join(pyOut, f))
const lock = JSON.parse(readFileSync(join(pyodideSrc, 'pyodide-lock.json'), 'utf8'))
for (const name of PYODIDE_PACKAGES) {
  const pkg = lock.packages[name]
  if (!pkg) fail(`pyodide-lock.json has no package ${name}`)
  if (!existsSync(join(pyodideSrc, pkg.file_name))) fail(`Missing ${pkg.file_name} next to Pyodide: run ./fetch_wheels.sh`)
  copyFileSync(join(pyodideSrc, pkg.file_name), join(pyOut, pkg.file_name))
}
// Only the packages we ship (the full lock is 120 kB and names hundreds of files we do not host).
const packages = Object.fromEntries(PYODIDE_PACKAGES.map((name) => [name, lock.packages[name]]))
writeFileSync(join(pyOut, 'pyodide-lock.json'), JSON.stringify({ ...lock, packages }))

const wheels = []
for (const prefix of ENGINE_WHEELS) {
  const file = readdirSync(wheelsSrc).find((f) => f.startsWith(`${prefix}-`) && f.endsWith('.whl'))
  if (!file) fail(`Missing ${prefix} wheel in backend/pyodide/wheels`)
  copyFileSync(join(wheelsSrc, file), join(out, 'wheels', file))
  wheels.push(`wheels/${file}`)
}

// ---- engine zip: deterministic (sorted entries, fixed timestamps) so the same source gives the same hash
function engineFiles(dir) {
  const files = []
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name)
    if (name === '__pycache__' || name.startsWith('.')) continue
    if (statSync(full).isDirectory()) files.push(...engineFiles(full))
    else if (name.endsWith('.py') || (full.includes(`${sep}data${sep}`) && name.endsWith('.json'))) files.push(full)
  }
  return files
}
// main.py is the FastAPI harness: it imports fastapi, which does not ship to the browser.
const sources = engineFiles(appSrc).filter((f) => relative(appSrc, f) !== 'main.py')

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buf) {
  let c = 0xffffffff
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function zip(entries) {
  const DOS_TIME = 0, DOS_DATE = (1 << 5) | 1 // 1980-01-01 00:00
  const locals = [], centrals = []
  let offset = 0
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8')
    const packed = deflateRawSync(data, { level: 9 })
    const crc = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(8, 8); local.writeUInt16LE(DOS_TIME, 10); local.writeUInt16LE(DOS_DATE, 12)
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBuf.length, 26); local.writeUInt16LE(0, 28)
    locals.push(local, nameBuf, packed)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(8, 10); central.writeUInt16LE(DOS_TIME, 12)
    central.writeUInt16LE(DOS_DATE, 14); central.writeUInt32LE(crc, 16); central.writeUInt32LE(packed.length, 20)
    central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBuf.length, 28)
    central.writeUInt32LE(offset, 42)
    centrals.push(central, nameBuf)
    offset += local.length + nameBuf.length + packed.length
  }
  const cd = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cd, end])
}

const engineZip = zip(sources.map((f) => ({ name: `app/${relative(appSrc, f).split(sep).join('/')}`, data: readFileSync(f) })))
const hash = createHash('sha256').update(engineZip).digest('hex').slice(0, 12)
const engine = `engine-${hash}.zip`
writeFileSync(join(out, engine), engineZip)

// PDF stack (bank statements), loaded by the worker only when a PDF arrives. pypdfium2 is left out on
// purpose (page images only). cryptography comes from Pyodide; the rest from backend/pyodide/wheels.
const PDF_PACKAGES = ['cryptography', 'cffi', 'pycparser', 'six']
const PDF_WHEELS = ['pdfplumber', 'pdfminer_six', 'charset_normalizer']
let pdf = null
const missingPdf = [
  ...PDF_PACKAGES.filter((n) => !lock.packages[n] || !existsSync(join(pyodideSrc, lock.packages[n].file_name))),
  ...PDF_WHEELS.filter((n) => !readdirSync(wheelsSrc).some((f) => f.startsWith(`${n}-`) && f.endsWith('.whl'))),
]
if (missingPdf.length) {
  console.warn(`PDF stack not bundled (missing: ${missingPdf.join(', ')}); run backend/pyodide/fetch_wheels.sh. PDF statements will not open in worker mode.`)
} else {
  for (const n of PDF_PACKAGES) {
    copyFileSync(join(pyodideSrc, lock.packages[n].file_name), join(pyOut, lock.packages[n].file_name))
    packages[n] = lock.packages[n]
  }
  writeFileSync(join(pyOut, 'pyodide-lock.json'), JSON.stringify({ ...lock, packages }))
  const pdfWheels = PDF_WHEELS.map((n) => readdirSync(wheelsSrc).find((f) => f.startsWith(`${n}-`) && f.endsWith('.whl')))
  for (const f of pdfWheels) copyFileSync(join(wheelsSrc, f), join(out, 'wheels', f))
  pdf = { packages: ['cryptography'], wheels: pdfWheels.map((f) => `wheels/${f}`) }
}

// The demo workbook ("dados de exemplo"), built now from the synthetic workbook of the tests under Pyodide
// (backend/pyodide/make_demo.mjs), so it is always in the current template version and every build has it,
// the deploy included (#253). Never read from data/, which also holds the owner's real workbook.
const demo = spawnSync(process.execPath, [join(repo, 'backend/pyodide/make_demo.mjs'), join(out, 'demo.xlsx')], { stdio: 'inherit' })
if (demo.status !== 0) fail('Could not build the demo workbook (backend/pyodide/make_demo.mjs).')

const manifest = { pyodide: `pyodide-${version}/`, packages: PYODIDE_PACKAGES, wheels, engine, pdf }
writeFileSync(join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
console.log(`public/engine: Pyodide ${version}, ${PYODIDE_PACKAGES.length} packages, ${wheels.length} wheels, ${engine} (${sources.length} files, ${Math.round(engineZip.length / 1024)} kB)`)
