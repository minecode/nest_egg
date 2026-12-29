import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fmt } from '../api'
import { setMotionPref } from '../motion'
import { mockMediaQueries } from '../test/mediaQuery'
import { ThemeSwitch } from '../theme'
import type { ThemePref } from '../themePref'
import { MAX_COUNT_UPS } from '../useCountUp'
import { AmountInput } from './AmountInput'
import { Button } from './Button'
import { IconButton } from './IconButton'
import { Badge, EmptyState, Notice, Skeleton } from './Feedback'
import { ErrorText, Field, Input } from './Field'
import { MoneyDisplay } from './MoneyDisplay'
import { NumberField, type NumberFieldState } from './NumberField'
import { Tooltip } from './Popover'
import { Segmented } from './Segmented'
import { Tabs } from './Tabs'

describe('Button', () => {
  it('is type=button by default (never submits a form by accident)', () => {
    const submit = vi.fn((e: Event) => e.preventDefault())
    render(<form onSubmit={(e) => submit(e.nativeEvent)}><Button>Cancelar</Button></form>)
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.getByRole('button').getAttribute('type')).toBe('button')
    expect(submit).not.toHaveBeenCalled()
  })

  it('loading: aria-busy, keeps its label, ignores clicks', async () => {
    const onClick = vi.fn()
    render(<Button variant="primary" loading onClick={onClick}>A guardar…</Button>)
    const b = screen.getByRole('button', { name: 'A guardar…' })
    expect(b.getAttribute('aria-busy')).toBe('true')
    await userEvent.click(b)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('aria-disabled stays focusable but ignores clicks', async () => {
    const onClick = vi.fn()
    render(<Button aria-disabled onClick={onClick}>Guardar</Button>)
    await userEvent.tab()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Guardar' }))
    await userEvent.keyboard('{Enter}')
    expect(onClick).not.toHaveBeenCalled()
  })

  it('variants map to classes', () => {
    render(<><Button variant="danger">Apagar</Button><Button size="sm">Ver</Button></>)
    expect(screen.getByRole('button', { name: 'Apagar' }).className).toContain('ui-button--danger')
    expect(screen.getByRole('button', { name: 'Ver' }).className).toMatch(/ui-button--secondary.*ui-button--sm/)
  })
})

describe('IconButton and Tooltip', () => {
  it('IconButton is named by its label; the tooltip repeats it for sighted users only', async () => {
    render(<IconButton icon="undo" label="Desfazer" />)
    const b = screen.getByRole('button', { name: 'Desfazer' })
    expect(b.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true')
    await userEvent.tab()
    const tip = document.querySelector('.ui-tooltip')!
    expect(tip.textContent).toBe('Desfazer')
    expect(tip.getAttribute('aria-hidden')).toBe('true')
    expect(b.getAttribute('aria-describedby')).toBeNull()  // not read twice
  })

  it('a description tooltip is linked with aria-describedby and shows on focus; Esc hides it (WCAG 1.4.13)', async () => {
    render(<Tooltip content="Volta a ler o ficheiro."><button>Ler outra vez</button></Tooltip>)
    const b = screen.getByRole('button', { name: 'Ler outra vez' })
    expect(screen.getByRole('tooltip', { hidden: true }).textContent).toBe('Volta a ler o ficheiro.')
    expect(b.getAttribute('aria-describedby')).toBe(screen.getByRole('tooltip', { hidden: true }).id)
    await userEvent.tab()
    expect(screen.getByRole('tooltip', { hidden: true }).hasAttribute('data-open')).toBe(true)
    await userEvent.keyboard('{Escape}')
    expect(screen.getByRole('tooltip', { hidden: true }).hasAttribute('data-open')).toBe(false)
  })
})

describe('Field', () => {
  it('links hint and error with aria-describedby and marks the control invalid', () => {
    render(<Field label="Nota" hint="Opcional." error="Escreve uma nota mais curta."><Input /></Field>)
    const input = screen.getByRole('textbox', { name: 'Nota' })  // the hint and error are not in the name
    expect(input.getAttribute('aria-invalid')).toBe('true')
    const described = input.getAttribute('aria-describedby')!.split(' ').map((id) => document.getElementById(id)!.textContent)
    expect(described).toEqual(['Escreve uma nota mais curta.', 'Opcional.'])
  })

  it('without an error the control is not marked invalid', () => {
    render(<Field label="Nome"><Input /></Field>)
    expect(screen.getByRole('textbox', { name: 'Nome' }).hasAttribute('aria-invalid')).toBe(false)
  })

  it('names a Segmented group instead of wrapping it in a label (QA-D3)', () => {
    render(<Field label="Período" hint="Afeta os totais."><Segmented value="a" onChange={() => {}} options={[['a', 'Mês'], ['b', 'Ano']]} /></Field>)
    const group = screen.getByRole('radiogroup', { name: 'Período' })
    expect(document.getElementById(group.getAttribute('aria-describedby')!)!.textContent).toBe('Afeta os totais.')
    expect(group.closest('label')).toBeNull()
  })

  it('ErrorText shows the message with an icon, never colour alone', () => {
    render(<ErrorText error={new Error('Não foi possível guardar.')} />)
    expect(screen.getByText('Não foi possível guardar.').parentElement!.querySelector('svg')).not.toBeNull()
  })
})

describe('AmountInput (#328)', () => {
  function Controlled({ initial = '', ...rest }) {
    const [text, setText] = useState(initial)
    return <Field label="Saldo inicial" hint="Pode ser negativo."><AmountInput value={text} onTextChange={setText} {...rest} /></Field>
  }

  it('the label is the name of the field alone, with the hint as its description; the button says which field it is of', async () => {
    render(<Controlled initial="12,5" />)
    const input = screen.getByRole('textbox', { name: 'Saldo inicial' }) as HTMLInputElement
    expect(document.getElementById(input.getAttribute('aria-describedby')!)!.textContent).toBe('Pode ser negativo.')
    await userEvent.click(screen.getByText('Saldo inicial'))
    expect(document.activeElement).toBe(input)
    await userEvent.click(screen.getByRole('button', { name: 'Trocar o sinal: Saldo inicial' }))
    expect(input.value).toBe('-12,5')
    expect(document.activeElement).toBe(input)
    await userEvent.type(input, '0')
    expect(input.value).toBe('-12,50')
  })

  it('outside a Field, its own aria-label names both; the button never sends the form', async () => {
    const submit = vi.fn((e: React.FormEvent) => e.preventDefault())
    const Form = () => { const [t, setT] = useState(''); return <form onSubmit={submit}><AmountInput aria-label="Valor" value={t} onTextChange={setT} /></form> }
    render(<Form />)
    await userEvent.click(screen.getByRole('button', { name: 'Trocar o sinal: Valor' }))
    expect((screen.getByRole('textbox', { name: 'Valor' }) as HTMLInputElement).value).toBe('-')
    expect(submit).not.toHaveBeenCalled()
  })
})

describe('NumberField', () => {
  function Controlled({ initial = null as number | null, onValue = (() => {}) as (n: number | null, st?: NumberFieldState) => void, ...rest }) {
    const [v, setV] = useState<number | null>(initial)
    return <>
      <Field label="Valor (€)"><NumberField value={v} onValueChange={(n, st) => { setV(n); onValue(n, st) }} {...rest} /></Field>
      <output aria-label="lido">{v === null ? 'vazio' : String(v)}</output>
    </>
  }

  it('shows the value pt-PT formatted, keeps the typed text while editing, and tidies it on blur', async () => {
    const onValue = vi.fn()
    render(<Controlled initial={1234.5} onValue={onValue} />)
    const input = screen.getByRole('textbox', { name: 'Valor (€)' }) as HTMLInputElement
    expect(input.value).toBe('1 234,50')
    expect(input.getAttribute('inputmode')).toBe('decimal')
    await userEvent.clear(input)
    await userEvent.type(input, '2500,5')
    expect(input.value).toBe('2500,5')
    expect(onValue).toHaveBeenLastCalledWith(2500.5, { invalid: false })
    await userEvent.tab()
    expect(input.value).toBe('2 500,50')
  })

  it('invalid text: aria-invalid, a message linked to the input, and no value sent', async () => {
    const onValue = vi.fn()
    render(<Controlled initial={10} onValue={onValue} />)
    const input = screen.getByRole('textbox', { name: 'Valor (€)' })
    await userEvent.clear(input)
    onValue.mockClear()
    await userEvent.type(input, '12,345')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    const ids = input.getAttribute('aria-describedby')!.split(' ')
    expect(ids.map((id) => document.getElementById(id)?.textContent)).toContain('Usa no máximo 2 casas decimais.')
    expect(onValue).not.toHaveBeenCalledWith(12.345)
    await userEvent.tab()
    expect((input as HTMLInputElement).value).toBe('12,345')  // kept, so it can be fixed
    expect(screen.getByRole('textbox', { name: 'Valor (€)' }).getAttribute('aria-invalid')).toBe('true')
  })

  it('empty is null; negatives can be refused', async () => {
    const onValue = vi.fn()
    render(<Controlled initial={5} onValue={onValue} allowNegative={false} />)
    const input = screen.getByRole('textbox', { name: 'Valor (€)' })
    await userEvent.clear(input)
    expect(onValue).toHaveBeenLastCalledWith(null, { invalid: false })
    await userEvent.type(input, '-3')
    expect(document.getElementById(input.getAttribute('aria-describedby')!)!.textContent).toBe('O valor não pode ser negativo.')
  })

  describe('the button for the sign (#328)', () => {
    const sign = () => screen.getByRole('button', { name: 'Trocar o sinal: Valor (€)' })

    it('changes the amount and leaves the focus in the field, to go on typing', async () => {
      const onValue = vi.fn()
      render(<Controlled initial={1234.5} onValue={onValue} />)
      const input = screen.getByRole('textbox', { name: 'Valor (€)' }) as HTMLInputElement
      await userEvent.click(sign())
      expect(onValue).toHaveBeenLastCalledWith(-1234.5, { invalid: false })
      expect(input.value).toMatch(/^-1\s234,50$/)
      expect(document.activeElement).toBe(input)
      await userEvent.click(sign())
      expect(onValue).toHaveBeenLastCalledWith(1234.5, { invalid: false })
    })

    it('empty: the sign first and then the amount, with no error in between', async () => {
      const onValue = vi.fn()
      render(<Controlled initial={null} onValue={onValue} />)
      const input = screen.getByRole('textbox', { name: 'Valor (€)' }) as HTMLInputElement
      await userEvent.click(sign())
      expect(input.value).toBe('-')
      expect(input.getAttribute('aria-invalid')).toBeNull()
      expect(onValue).toHaveBeenLastCalledWith(null, { invalid: true, text: '-' })  // nothing to save yet
      await userEvent.keyboard('20')
      expect(input.value).toBe('-20')
      expect(onValue).toHaveBeenLastCalledWith(-20, { invalid: false })
    })

    it('a sign left alone is a mistake once the field loses the focus', async () => {
      render(<Controlled initial={null} />)
      await userEvent.click(sign())
      await userEvent.tab()
      expect(screen.getByRole('textbox', { name: 'Valor (€)' }).getAttribute('aria-invalid')).toBe('true')
    })

    it('is not there for an amount that cannot be negative, nor when the parent leaves it out', () => {
      const { unmount } = render(<Controlled initial={5} allowNegative={false} />)
      expect(screen.queryByRole('button')).toBeNull()
      unmount()
      render(<Controlled initial={5} signButton={false} />)
      expect(screen.queryByRole('button')).toBeNull()
    })
  })

  it('regression: invalid text tells the parent (null, invalid), never a stale valid prefix', async () => {
    const onValue = vi.fn()
    render(<Controlled initial={10} onValue={onValue} />)
    const input = screen.getByRole('textbox', { name: 'Valor (€)' })
    await userEvent.clear(input)
    await userEvent.type(input, '12,345')
    // before the fix the parent kept 12.34 (the last valid prefix) while the screen said 12,345
    expect(onValue).toHaveBeenLastCalledWith(null, { invalid: true, text: '12,345' })
    expect(screen.getByRole('status', { name: 'lido' }).textContent).toBe('vazio')
    await userEvent.type(input, '{Backspace}')
    expect(onValue).toHaveBeenLastCalledWith(12.34, { invalid: false })
    expect(screen.getByRole('status', { name: 'lido' }).textContent).toBe('12.34')
  })

  it('messages per rule (mensagens.md and the M2 copy review)', async () => {
    const message = () => {
      const input = screen.getByRole('textbox', { name: 'Valor (€)' })
      return input.getAttribute('aria-describedby')!.split(' ').map((id) => document.getElementById(id)?.textContent).join('|')
    }
    const { unmount } = render(<Controlled initial={null} decimals={0} />)
    await userEvent.type(screen.getByRole('textbox', { name: 'Valor (€)' }), '1,5')
    expect(message()).toContain('Escreve um número sem casas decimais.')
    unmount()
    const second = render(<Controlled initial={null} decimals={1} />)
    await userEvent.type(screen.getByRole('textbox', { name: 'Valor (€)' }), '1,55')
    expect(message()).toContain('Usa no máximo 1 casa decimal.')
    second.unmount()
    render(<Controlled initial={null} />)
    await userEvent.type(screen.getByRole('textbox', { name: 'Valor (€)' }), 'doze')
    expect(message()).toContain('Escreve um número, por exemplo 12,50.')
  })

  it('the error message is not part of the input name', async () => {
    render(<Controlled initial={null} />)
    await userEvent.type(screen.getByRole('textbox', { name: 'Valor (€)' }), 'abc')
    expect(screen.getByRole('textbox', { name: 'Valor (€)' })).toBeTruthy()
  })
})

describe('Segmented and ThemeSwitch', () => {
  // Regression: ThemeSwitch was a radiogroup without arrow keys (fundacao-frontend.md §4.1), every option
  // a tab stop. It now is a Segmented: one tab stop and arrows that select.
  it('ThemeSwitch: one tab stop, arrows move and select, names stay readable with icons only', async () => {
    function Host() {
      const [p, setP] = useState<ThemePref>('light')
      return <ThemeSwitch pref={p} onChange={setP} />
    }
    render(<Host />)
    const group = screen.getByRole('radiogroup', { name: 'Tema' })
    const radios = screen.getAllByRole('radio')
    expect(radios.map((r) => r.getAttribute('tabindex'))).toEqual(['0', '-1', '-1'])
    expect(screen.getByRole('radio', { name: 'Escuro' })).toBeTruthy()
    // the tooltip says what the icon is about; the name stays the visible label
    expect(radios.map((r) => r.getAttribute('title'))).toEqual(['Tema claro', 'Tema escuro', 'Tema do sistema'])
    radios[0].focus()
    await userEvent.keyboard('{ArrowRight}')
    expect(screen.getByRole('radio', { name: 'Escuro' }).getAttribute('aria-checked')).toBe('true')
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Escuro' }))
    await userEvent.keyboard('{End}')
    expect(screen.getByRole('radio', { name: 'Sistema' }).getAttribute('aria-checked')).toBe('true')
    await userEvent.keyboard('{ArrowRight}')  // wraps
    expect(screen.getByRole('radio', { name: 'Claro' }).getAttribute('aria-checked')).toBe('true')
    expect(group.className).toContain('ui-seg')
  })
})

describe('Tabs', () => {
  it('follows the APG tabs pattern: one tab stop, arrows select, panels labelled by their tab', async () => {
    render(<Tabs label="Resumo" items={[{ id: 'a', label: 'Despesas', content: 'painel A' }, { id: 'b', label: 'Receitas', content: 'painel B' }]} />)
    expect(screen.getByRole('tablist', { name: 'Resumo' })).toBeTruthy()
    expect(screen.getByRole('tabpanel', { name: 'Despesas' }).textContent).toBe('painel A')
    await userEvent.tab()
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Despesas' }))
    await userEvent.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: 'Receitas' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('tabpanel', { name: 'Receitas' }).textContent).toBe('painel B')
    expect(screen.queryByRole('tabpanel', { name: 'Despesas' })).toBeNull()
    await userEvent.keyboard('{Home}')
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Despesas' }))
  })
})

describe('Badge, Notice, Skeleton, EmptyState', () => {
  it('tones carry an icon (never colour alone); neutral has none', () => {
    render(<><Badge tone="warning">por explicar</Badge><Badge>oficial</Badge></>)
    expect(screen.getByText('por explicar').closest('.ui-badge')!.querySelector('svg')).not.toBeNull()
    expect(screen.getByText('oficial').closest('.ui-badge')!.querySelector('svg')).toBeNull()
  })

  it('Notice: role only when asked, icon always', () => {
    render(<><Notice tone="negative" role="alert" title="Não foi possível guardar.">As tuas alterações continuam aqui.</Notice><Notice>Só informação.</Notice></>)
    expect(screen.getByRole('alert').textContent).toContain('As tuas alterações continuam aqui.')
    expect(screen.getByText('Só informação.').closest('.ui-notice')!.getAttribute('role')).toBeNull()
    expect(screen.getByText('Só informação.').closest('.ui-notice')!.querySelector('svg')).not.toBeNull()
  })

  it('Skeleton speaks once and hides its bars', () => {
    render(<Skeleton variant="row" lines={2} label="A ler as cópias de segurança…" />)
    expect(screen.getByRole('status').textContent).toBe('A ler as cópias de segurança…')
  })

  it('EmptyState has a heading and the next step', () => {
    render(<EmptyState title="Ainda não há alterações" action={<Button>Adicionar despesa</Button>}>Cada alteração aparece aqui.</EmptyState>)
    expect(screen.getByRole('heading', { level: 3, name: 'Ainda não há alterações' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Adicionar despesa' })).toBeTruthy()
  })
})

describe('MoneyDisplay', () => {
  let media: ReturnType<typeof mockMediaQueries>
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
    media = mockMediaQueries()
    localStorage.clear()
    setMotionPref('full')
  })
  afterEach(() => {
    vi.useRealTimers()
    media.restore()
  })

  it('static: exactly fmt.eur, with tabular digits', () => {
    render(<MoneyDisplay value={1234.5} />)
    const el = document.querySelector('.ui-money')!
    expect(el.textContent).toBe(fmt.eur(1234.5))
  })

  it('sign and tone: + and − carry the meaning, colour only repeats it', () => {
    render(<><MoneyDisplay value={86.1} tone="auto" signed /><MoneyDisplay value={-42.3} tone="auto" /></>)
    const [gain, loss] = document.querySelectorAll('.ui-money')
    expect([gain.textContent, gain.className]).toEqual([`+${fmt.eur(86.1)}`, expect.stringContaining('ui-money--positive')])
    expect([loss.textContent, loss.className]).toEqual([fmt.eur(-42.3), expect.stringContaining('ui-money--negative')])
  })

  it('animate: counts from 0, hidden from screen readers, which get the final value', () => {
    render(<MoneyDisplay value={1000} animate />)
    const count = document.querySelector('.ui-money__count')!
    expect(count.getAttribute('aria-hidden')).toBe('true')
    expect(count.textContent).toBe(fmt.eur(0))
    expect(document.querySelector('.ui-money .sr-only')!.textContent).toBe(fmt.eur(1000))
    act(() => { vi.advanceTimersByTime(2000) })
    expect(count.textContent).toBe(fmt.eur(1000))
  })

  it('reduced motion («Animações: Reduzidas»): the final value at once', () => {
    setMotionPref('reduced')
    render(<MoneyDisplay value={1000} animate />)
    expect(document.querySelector('.ui-money__count')!.textContent).toBe(fmt.eur(1000))
  })

  it(`at most ${MAX_COUNT_UPS} count-ups per page: the next ones show the final value at once`, () => {
    render(<>{Array.from({ length: MAX_COUNT_UPS + 2 }, (_, i) => <MoneyDisplay key={i} value={100 + i} animate />)}</>)
    const shown = [...document.querySelectorAll('.ui-money__count')].map((e) => e.textContent)
    expect(shown.slice(0, MAX_COUNT_UPS)).toEqual(Array(MAX_COUNT_UPS).fill(fmt.eur(0)))
    expect(shown.slice(MAX_COUNT_UPS)).toEqual([fmt.eur(100 + MAX_COUNT_UPS), fmt.eur(101 + MAX_COUNT_UPS)])
  })
})
