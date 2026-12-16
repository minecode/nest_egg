import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useContext, useEffect, useRef, useState } from 'react'
import { api, type ColorKind } from './api'
import { ColorsContext } from './colorsContext'
import { qk } from './queryKeys'

/** '#rrggbb' for a CSS colour or `var(--x)` (the colour input only takes hex). */
function toHex(c: string): string {
  let v = c
  if (/^var\(--[\w-]+\)$/.test(c)) {
    // Tokens are light-dark() chains of var(): only a used colour resolves them to rgb() for the
    // current theme, so paint a hidden probe and read it back (reading the custom property itself
    // returns the unresolved light-dark() text).
    const probe = document.createElement('i')
    probe.hidden = true
    probe.style.color = c
    document.body.append(probe)
    v = getComputedStyle(probe).color
    probe.remove()
  }
  if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase()
  if (/^#[0-9a-f]{3}$/i.test(v)) return '#' + [...v.slice(1)].map((x) => x + x).join('').toLowerCase()
  const rgb = /rgba?\((\d+)\D+(\d+)\D+(\d+)/.exec(v)
  return rgb ? '#' + rgb.slice(1, 4).map((x) => Number(x).toString(16).padStart(2, '0')).join('') : '#888888'
}

/** Swatch that opens the native colour picker; saved per workspace (not in the xlsx). */
export function ColorPick({ ws, kind, name, fallback }: { ws: string; kind: ColorKind; name: string; fallback: string }) {
  const custom = useContext(ColorsContext).map[kind]?.[name]
  const current = custom ?? fallback
  const [draft, setDraft] = useState<string | null>(null)
  const qc = useQueryClient()
  const save = useMutation({
    mutationFn: (color: string | null) => api.setColor(ws, { kind, name, color }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: qk.meta(ws) }); setDraft(null) },
  })
  const timer = useRef<number>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const onPick = (v: string) => {
    setDraft(v)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => save.mutate(v), 450)  // the picker fires while dragging
  }
  return (
    <span className="color-pick">
      <label title={`Cor de “${name}”${custom ? '' : ' (por omissão)'} — clica para mudar`}>
        <i className="swatch" style={{ background: draft ?? current }} />
        <input type="color" value={draft ?? toHex(current)} onChange={(e) => onPick(e.target.value)} aria-label={`Cor de ${name}`} />
      </label>
      {custom && <button type="button" className="link reset" title="Voltar à cor por omissão" onClick={() => save.mutate(null)}>↺</button>}
    </span>
  )
}
