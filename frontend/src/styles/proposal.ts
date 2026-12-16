/** Reads the token tables of docs/design/redesign/tokens-proposta.md (the designer's source), so the
 *  tests can hold tokens.json to it 1:1 (fundacao-frontend.md §2.5). Pure; test-only.
 *
 *  A token row is a markdown table row with a cell holding only backticked names (`--color-bg`, or
 *  `--icon-cap` / `--icon-join`). The header says what follows the name: "Claro | Escuro" (themed)
 *  or "Valor" (one value). Several names in one cell split a value written "a / b"; "igual" repeats
 *  the previous row's value. Side-by-side tables (`| Token | Valor | | Token | Valor |`) work too. */

export type ProposalToken = { name: string; light?: string; dark?: string; value?: string }

const NAME = /`--([a-z0-9-]+)`/g
const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())
/** `value` (with an optional prose note after it) → value; anything else is kept, minus backticks. */
const unquote = (v: string) => /^`([^`]+)`(\s*\(.*\))?$/.exec(v.trim())?.[1] ?? v.replace(/`/g, '').trim()

export function parseProposal(md: string): Map<string, ProposalToken> {
  const out = new Map<string, ProposalToken>()
  const lines = md.split('\n')
  let header: string[] | null = null
  let previous: string | undefined
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!line.trim().startsWith('|')) { header = null; continue }
    if (/^\|\s*-{3,}/.test(lines[i + 1]?.trim() ?? '')) { header = cells(line); i++; continue }
    if (!header) continue
    const row = cells(line)
    row.forEach((cell, c) => {
      const names = [...cell.matchAll(NAME)].map((m) => m[1])
      if (!names.length || cell.replace(NAME, '').replace(/[\s/]/g, '') !== '') return
      const kind = header![c + 1]
      const split = (raw: string | undefined) => {
        if (raw === undefined) return names.map(() => undefined)
        const parts = raw.split(' / ')
        return names.map((_, k) => (parts.length === names.length ? parts[k] : raw))
      }
      if (kind === 'Claro' && header![c + 2] === 'Escuro') {
        const light = split(row[c + 1])
        const dark = split(row[c + 2])
        names.forEach((name, k) => out.set(name, { name, light: light[k] && unquote(light[k]!), dark: dark[k] && unquote(dark[k]!) }))
      } else {
        let raw: string | undefined = row[c + 1]
        if (raw === 'igual') raw = previous
        previous = raw
        const values = split(raw)
        names.forEach((name, k) => out.set(name, { name, value: values[k] }))
      }
    })
  }
  return out
}

/** The literal part of a one-value cell that can be compared, or undefined when the cell is prose
 *  ("160 × 120 px", "`var(--font-body)` + `tabular-nums`"). "13px / 1.4" → "13px" (size only),
 *  "`cubic-bezier(…)` (mola curta…)" → "cubic-bezier(…)". */
export function comparableValue(cell: string | undefined): string | undefined {
  if (cell === undefined) return undefined
  const s = cell.trim()
  const quoted = /^`([^`]+)`/.exec(s)
  if (quoted) {
    const rest = s.slice(quoted[0].length).trim()
    return rest === '' || rest.startsWith('(') ? quoted[1] : undefined
  }
  const num = /^(-?\d*\.?\d+(?:px|ms)?)(?=$|\s\(|\s\/|,)/.exec(s)
  if (num) return num[1]
  return /^[a-z-]+$/.test(s) ? s : undefined
}
