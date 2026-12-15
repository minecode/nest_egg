// Writes src/styles/tokens.css and tokens.ts from src/styles/tokens.json.
//   npm run tokens          regenerate
//   npm run tokens:check    fail if the generated files are out of date (also covered by npm test)
import { readFileSync, writeFileSync } from 'node:fs'
import { generate } from './lib.mjs'

const dir = new URL('../../src/styles/', import.meta.url)
const out = generate(JSON.parse(readFileSync(new URL('tokens.json', dir), 'utf8')))
const check = process.argv.includes('--check')

for (const [file, content] of [['tokens.css', out.css], ['tokens.ts', out.ts]]) {
  const url = new URL(file, dir)
  if (!check) {
    writeFileSync(url, content)
    console.log(`wrote src/styles/${file}`)
    continue
  }
  let current = ''
  try { current = readFileSync(url, 'utf8') } catch { /* missing counts as out of date */ }
  if (current !== content) {
    console.error(`src/styles/${file} is out of date: run npm run tokens`)
    process.exitCode = 1
  }
}
