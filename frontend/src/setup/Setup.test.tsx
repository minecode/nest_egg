import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { EngineClient } from '../engine/client'
import { FolderGate } from '../storage/FolderGate'
import { FolderStore, type FolderState } from '../storage/folderStore'
import { ToastProvider } from '../Toast'
import { loadEntryScreens } from '../test/entryScreens'
import { fakeDirectory } from '../test/fakeFolder'
import { EngineError } from '../transport'

/** A store in an empty folder (invented name) whose create is a mock; an engine that is ready. */
function renderGate(state: FolderState, create = vi.fn(), load: Record<string, unknown> = { state: 'ready' }) {
  const store = {
    getState: () => state, subscribe: () => () => {}, setOpenedListener: vi.fn(), recheck: vi.fn(), markLeaving: vi.fn(),
    choose: vi.fn(), create, download: vi.fn(), regrant: vi.fn(), reopen: vi.fn(),
  } as unknown as FolderStore
  const engine = { subscribeLoad: () => () => {}, getLoad: () => load } as unknown as EngineClient
  render(<ToastProvider><FolderGate store={store} engine={engine}><p>app</p></FolderGate></ToastProvider>)
  return { create }
}
// each step is a history entry: start every test from a clean one
beforeAll(loadEntryScreens)
afterEach(() => { cleanup(); history.replaceState(null, '') })

const empty = (backups = 0): FolderState => ({ status: 'empty', name: 'Casa Teste', otherFiles: false, backups })
const h1 = () => screen.getByRole('heading', { level: 1 }).textContent
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))

describe('3a: an empty folder (assistente.md §3)', () => {
  it('says how many copies of a previous file there are (Q3), singular and plural', () => {
    renderGate(empty(1))
    expect(h1()).toBe('Pasta pronta para começar')
    expect(screen.getByText(/1 cópia de segurança de um ficheiro anterior/).textContent).toContain('fica guardada à parte')
  })

  it('no warning without copies', () => {
    renderGate(empty(0))
    expect(screen.queryByText(/cópia de segurança de um ficheiro anterior/)).toBeNull()
  })

  it('«Recomeçar» clears without asking and «Desfazer» brings the answers back (Q6)', async () => {
    renderGate(empty())
    click('Começar do zero')
    expect(await screen.findByRole('heading', { level: 1, name: 'A tua casa' })).toBeTruthy()
    fireEvent.change(screen.getByRole('textbox', { name: 'Nome da pessoa 1' }), { target: { value: 'Ana' } })
    click('Voltar')  // history.back(): the entry screen comes with the popstate
    await waitFor(() => expect(h1()).toBe('Pasta pronta para começar'))
    click('Recomeçar')
    expect(screen.getAllByText('Respostas apagadas.')).toHaveLength(2)  // the line, and its announcement
    expect(screen.getByRole('button', { name: 'Começar do zero' })).toBeTruthy()
    click('Desfazer')
    expect(screen.getByText('Respostas repostas.')).toBeTruthy()
    click('Continuar onde ficaste')
    expect((await screen.findByRole('textbox', { name: 'Nome da pessoa 1' }) as HTMLInputElement).value).toBe('Ana')
  })
})

describe('the wizard', () => {
  it('the household follows the folder name; a missing person name stops «Continuar» with the field\'s text', async () => {
    renderGate(empty())
    click('Começar do zero')
    await screen.findByRole('heading', { level: 1, name: 'A tua casa' })
    expect((screen.getByRole('textbox', { name: /Nome da casa/ }) as HTMLInputElement).value).toBe('Casa Teste')
    click('Continuar')
    expect(h1()).toBe('A tua casa')
    expect(screen.getByText('Escreve o nome da pessoa.')).toBeTruthy()
  })

  it('after Enter adds a person (the focus goes to the new field), the next step still focuses its title', async () => {
    renderGate(empty())
    click('Começar do zero')
    await screen.findByRole('heading', { level: 1, name: 'A tua casa' })
    const first = screen.getByRole('textbox', { name: 'Nome da pessoa 1' })
    fireEvent.change(first, { target: { value: 'Ana' } })
    fireEvent.keyDown(first, { key: 'Enter' })
    const second = screen.getByRole('textbox', { name: 'Nome da pessoa 2' })
    expect(document.activeElement).toBe(second)
    fireEvent.change(second, { target: { value: 'Bruno' } })
    click('Continuar')
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Em que mês começas?' }))
  })

  it('the optional steps are named once in the step list', async () => {
    renderGate(empty())
    click('Começar do zero')
    await screen.findByRole('heading', { level: 1, name: 'A tua casa' })
    expect(screen.getByRole('navigation', { name: 'Passos para começar' }).textContent).toContain('Vencimentos')
    expect(screen.getByText('Vencimentos', { exact: false, selector: '.setup-steps__name' }).closest('span')).toBeTruthy()
    expect(screen.getAllByText('(opcional)', { exact: false })).toHaveLength(2)
  })

  it('with the engine still loading, steps 1 to 5 work and «Criar» says how far it is (§13.7)', async () => {
    const create = vi.fn()
    renderGate(empty(), create, { state: 'loading', done: 3, total: 5 })
    click('Começar do zero')
    await screen.findByRole('heading', { level: 1, name: 'A tua casa' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Nome da pessoa 1' }), { target: { value: 'Ana' } })
    click('Continuar')
    click('Continuar')
    click('Continuar')
    click('Continuar sem vencimentos')
    click('Continuar sem preencher')
    expect(h1()).toBe('Confirma antes de criar')
    const button = screen.getByRole('button', { name: 'A preparar a app… 60%' })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(button)
    expect(create).not.toHaveBeenCalled()
  })

  it('an answer the engine refuses leads to its step and field, with the app\'s text and the detail only in the support details (P3)', async () => {
    const create = vi.fn().mockRejectedValue(new EngineError('validation', 'detalhe técnico', { status: 400, params: { field: 'groups.0.categories.1', rule: 'reserved' } }))
    renderGate(empty(), create)
    click('Começar do zero')
    await screen.findByRole('heading', { level: 1, name: 'A tua casa' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Nome da pessoa 1' }), { target: { value: 'Ana' } })
    click('Continuar')
    expect(h1()).toBe('Em que mês começas?')
    click('Continuar')
    expect(h1()).toBe('As despesas da casa')
    click('Continuar')
    click('Continuar sem vencimentos')
    click('Continuar sem preencher')
    expect(h1()).toBe('Confirma antes de criar')
    await act(async () => { click('Criar ficheiro de dados') })
    expect(create).toHaveBeenCalledTimes(1)
    const body = create.mock.calls[0][0]
    expect(body).toMatchObject({ household: 'Casa Teste', people: [{ name: 'Ana', net: null }], accounts: [] })
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('Supermercado: A app já usa «Supermercado» para outra coisa. Escolhe outro nome.')
    expect(within(alert).getByText('Detalhes para o suporte')).toBeTruthy()
    fireEvent.click(within(alert).getByRole('button', { name: 'Ir para Despesas' }))
    expect(h1()).toBe('As despesas da casa')
    expect((document.activeElement as HTMLInputElement).value).toBe('Supermercado')
    expect(screen.getByText('A app já usa «Supermercado» para outra coisa. Escolhe outro nome.')).toBeTruthy()
  })

  /** The fewest answers, up to «Rever». */
  const toReview = async () => {
    click('Começar do zero')
    await screen.findByRole('heading', { level: 1, name: 'A tua casa' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Nome da pessoa 1' }), { target: { value: 'Ana' } })
    for (const name of ['Continuar', 'Continuar', 'Continuar', 'Continuar sem vencimentos', 'Continuar sem preencher']) click(name)
    expect(h1()).toBe('Confirma antes de criar')
  }

  it.each([
    ['permission_lost', { reason: 'permission' }, 'Sem acesso à pasta «Casa Teste»', ['Dar acesso outra vez', 'Escolher outra pasta']],
    ['write_failed', { reason: 'disk_full' }, 'O disco está cheio. As tuas respostas continuam aqui.', ['Tentar outra vez']],
    ['engine_crash', undefined, 'Não ficou nada na pasta. As tuas respostas continuam aqui.', ['Tentar outra vez']],
  ] as const)('%s when creating: says so, offers the way out and keeps the answers (§4.8)', async (code, params, text, actions) => {
    const create = vi.fn().mockRejectedValue(new EngineError(code, 'detalhe técnico', { status: 500, params }))
    renderGate(empty(), create)
    await toReview()
    await act(async () => { click('Criar ficheiro de dados') })
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain(text)
    expect(alert.textContent).not.toContain('detalhe técnico')
    for (const name of actions) expect(within(alert).getByRole('button', { name })).toBeTruthy()
    expect(h1()).toBe('Confirma antes de criar')
    expect(screen.getByText(/Ana/)).toBeTruthy()
  })

  it('a data file that appeared meanwhile: its own screen, nothing changed, with the ways out (§4.8)', async () => {
    renderGate(empty(), vi.fn().mockRejectedValue(new EngineError('conflict', 'detalhe técnico', { status: 409 })))
    await toReview()
    await act(async () => { click('Criar ficheiro de dados') })
    expect(h1()).toBe('Esta pasta já tem um ficheiro de dados')
    expect(screen.getByRole('button', { name: 'Abrir o ficheiro desta pasta' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Escolher outra pasta' })).toBeTruthy()
  })
})

// ---------------------------------------------------------------- regressions of the #276 review
const type = (name: string | RegExp, value: string, i = -1) => fireEvent.change(screen.getAllByRole('textbox', { name }).at(i)!, { target: { value } })
/** From the entry screen to a step (1 to 6), with the fewest answers. */
const toStep = async (n: number) => {
  click('Começar do zero')
  await screen.findByRole('heading', { level: 1, name: 'A tua casa' })
  type('Nome da pessoa 1', 'Ana')
  for (let i = 1; i < n; i++) click(/^Continuar/)
}
const undoButton = () => screen.getByRole('button', { name: 'Desfazer' })

describe('the undo line takes the focus once, when something is removed, and never again', () => {
  it('a person: remove the last, add another', async () => {
    renderGate(empty())
    await toStep(1)
    click('Adicionar pessoa')
    type('Nome da pessoa 2', 'Bruno')
    click('Remover Bruno')
    expect(document.activeElement).toBe(undoButton())
    click('Adicionar pessoa')
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Nome da pessoa 2' }))
    expect(undoButton()).toBeTruthy()  // still there to use
  })

  it('a category: remove one, then Enter on another above it', async () => {
    renderGate(empty())
    await toStep(3)
    click('Remover Internet e telemóvel')
    expect(document.activeElement).toBe(undoButton())
    const casa = () => screen.getAllByRole('textbox', { name: 'Categoria em Casa' }) as HTMLInputElement[]
    fireEvent.keyDown(casa()[0], { key: 'Enter' })
    expect(casa()[1].value).toBe('')
    expect(document.activeElement).toBe(casa()[1])
    click(/^Remover Supermercado/)  // a second removal: the line changes and has the focus again
    expect(document.activeElement).toBe(undoButton())
  })

  it('a group: remove the last one, add another', async () => {
    renderGate(empty())
    await toStep(3)
    const names = () => screen.getAllByRole('textbox', { name: /^Nome do grupo/ }) as HTMLInputElement[]
    const last = names().at(-1)!.value
    click(`Mais ações para o grupo ${last}`)
    fireEvent.click(screen.getByRole('menuitem', { name: /^Remover grupo/ }))
    expect(document.activeElement).toBe(undoButton())
    click('Adicionar grupo')
    expect(document.activeElement).toBe(names().at(-1))
  })

  it('an account: remove the only one, add another', async () => {
    renderGate(empty())
    await toStep(5)
    click('Adicionar conta')
    type('Nome da conta', 'Um')
    click('Remover a conta Um')
    expect(document.activeElement).toBe(undoButton())
    click('Adicionar conta')
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Nome da conta' }))
  })
})

it('Desfazer never goes over the limit: it waits, and says why, until there is room', async () => {
  renderGate(empty())
  await toStep(1)
  for (let i = 2; i <= 6; i++) { click('Adicionar pessoa'); type(/^Nome da pessoa/, `P${i}`) }
  click('Remover P6')
  click('Adicionar pessoa')
  type(/^Nome da pessoa/, 'P7')
  const people = () => screen.getAllByRole('textbox', { name: /^Nome da pessoa/ })
  expect(people()).toHaveLength(6)
  expect(undoButton().getAttribute('aria-disabled')).toBe('true')
  expect(document.getElementById(undoButton().getAttribute('aria-describedby')!)!.textContent).toBe('Podes ter até 6 pessoas.')
  click('Desfazer')
  expect(people()).toHaveLength(6)
  // P7 goes too: the line is now about P7, and it can come back
  click('Remover P7')
  expect(undoButton().getAttribute('aria-disabled')).toBeNull()
  click('Desfazer')
  expect(people()).toHaveLength(6)
})

it.each([
  ['a salary', 4, /^Vencimento líquido de Ana/, () => {}],
  ['the main account\'s balance', 5, /^Saldo da conta principal/, () => {}],
  ['a balance', 5, /^Saldo no início de/, () => { click('Adicionar conta'); type('Nome da conta', 'Um') }],
] as const)('%s that is not a number is still there, with its message, after leaving the step and coming back', async (_what, step, name, prepare) => {
  renderGate(empty())
  await toStep(step)
  prepare()
  const field = () => screen.getByRole('textbox', { name }) as HTMLInputElement
  fireEvent.focus(field())
  fireEvent.change(field(), { target: { value: 'abc' } })
  fireEvent.blur(field())
  const title = h1()
  click('Voltar')
  await waitFor(() => expect(h1()).not.toBe(title))
  click(/^Continuar/)
  expect(h1()).toBe(title)
  expect(field().value).toBe('abc')
  expect(field().getAttribute('aria-invalid')).toBe('true')
  expect(screen.getByText('Escreve um número, por exemplo 12,50.')).toBeTruthy()
  // fixed: the amount counts and the step lets go
  fireEvent.focus(field())
  fireEvent.change(field(), { target: { value: '12' } })
  fireEvent.blur(field())
  expect(field().value).toBe('12,00')
  click(/^Continuar/)
  expect(h1()).not.toBe(title)
})

describe('the main account\'s balance (#298)', () => {
  const summary = () => screen.getByText('Contas', { selector: 'dt' }).nextElementSibling!
  const fill = (value: string) => {
    const field = screen.getByRole('textbox', { name: /^Saldo da conta principal no início de/ })
    fireEvent.focus(field); fireEvent.change(field, { target: { value } }); fireEvent.blur(field)
  }

  it('goes to the engine on its own, is in the review, and is not one of the accounts', async () => {
    const create = vi.fn().mockResolvedValue({ previousBackups: 0 })
    renderGate(empty(), create)
    await toStep(5)
    expect(screen.queryByText(/O Disponível começa em 0,00 €/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Continuar sem preencher' })).toBeTruthy()
    fill('1234,5')
    click('Continuar')
    expect(h1()).toBe('Confirma antes de criar')
    expect(summary().textContent).toMatch(/^Saldos no início de .+ de \d{4}Conta principal 1\s234,50\s€Sem outras contas\. Podes acrescentar na app\.$/)
    await act(async () => { click('Criar ficheiro de dados') })
    expect(create.mock.calls[0][0]).toMatchObject({ opening_available: 1234.5, accounts: [] })
  })

  it('left empty it starts at 0, and the review says so; 0 is an answer', async () => {
    renderGate(empty())
    await toStep(5)
    click('Adicionar conta')
    type('Nome da conta', 'Mealheiro')
    click('Continuar')
    expect(summary().textContent).toMatch(/Conta principal 0,00\s€«Mealheiro» \(Conta poupança\) 0,00\s€$/)
    cleanup()
    history.replaceState(null, '')
    renderGate(empty())
    await toStep(5)
    fill('0')
    click('Continuar')
    expect(summary().textContent).toMatch(/Conta principal 0,00\s€Sem outras contas/)
  })

  it('text that is not a number: «Continuar» stops, and the review reached by the step list never shows it as 0', async () => {
    renderGate(empty())
    await toStep(6)
    click('Alterar contas')
    fill('abc')
    click(/^Contas|^Vencimentos/)
    await screen.findByRole('heading', { level: 1, name: 'Vencimentos' })
    click(/^Rever/)
    expect(summary().textContent).toMatch(/Conta principal por corrigir/)
    click(/^Contas/)
    expect(screen.queryByRole('button', { name: 'Continuar sem preencher' })).toBeNull()
  })

  it('the review says of which month the balances are, also after the first month changes', async () => {
    renderGate(empty())
    await toStep(5)
    fill('10')
    click('Continuar')
    click('Alterar primeiro mês')
    fireEvent.change(screen.getByRole('combobox', { name: 'Mês' }), { target: { value: '3' } })
    click('Voltar à revisão')
    expect(summary().textContent).toMatch(/^Saldos no início de março de \d{4}Conta principal 10,00/)
  })

  it('Enter in the field does not leave the step before the accounts are seen', async () => {
    renderGate(empty())
    await toStep(5)
    const field = screen.getByRole('textbox', { name: /^Saldo da conta principal/ })
    expect(fireEvent.keyDown(field, { key: 'Enter' })).toBe(false)  // prevented: the browser does not submit
  })
})

describe('with the real folder store', () => {
  type Folder = 'empty' | 'data'
  /** `folders`: what each «Escolher pasta» finds, by name and in order. */
  function realGate(folders: Record<string, Folder>, over: { create?: (n: number) => Promise<unknown>; permission?: () => Promise<PermissionState> } = {}) {
    let picked = 0
    const counts = { created: 0 }
    const engine = {
      subscribeLoad: () => () => {}, getLoad: () => READY, onEvent: () => () => {}, onCrash: () => () => {}, unsavedFile: () => null,
      boot: async (s: { name: string }) => {
        if (folders[s.name] === 'empty') throw new EngineError('folder_empty', '', { status: 409, params: { other_files: false, backups: 0 } })
        return { ws_id: 'pasta', name: s.name, backups: 0 }
      },
      create: async (t: { name: string }) => {
        const n = ++counts.created
        return (await over.create?.(n)) ?? { ws_id: 'pasta', name: t.name, household: t.name, previous_backups: 0, backups: 0 }
      },
      control: async () => ({ status: 200, body: {} }),
    } as unknown as EngineClient
    const store = new FolderStore({
      engine, locks: null, recovery: null, handles: { get: async () => null, put: async () => {}, clear: async () => {}, others: async () => [], putOthers: async () => {} },
      pickDirectory: async () => {
        const dir = fakeDirectory(Object.keys(folders)[picked++])
        return Object.assign(dir, over.permission ? { requestPermission: over.permission } : {})
      },
    })
    const app = vi.fn(() => <p>app</p>)
    const App = app as unknown as () => React.ReactNode
    render(<ToastProvider><FolderGate store={store} engine={engine}><App /></FolderGate></ToastProvider>)
    return { store, counts, app }
  }
  const READY = { state: 'ready' }
  const open = (store: FolderStore) => act(async () => { await store.init(); await store.choose() })
  const choose = (store: FolderStore) => act(async () => { await store.choose() })
  const wait = (ms = 0) => act(async () => { await new Promise((r) => setTimeout(r, ms)) })
  const asksBeforeLeaving = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented }

  it('a double click on «Dar acesso outra vez» creates the file once', async () => {
    const { store, counts } = realGate({ A: 'empty' }, {
      permission: async () => { await new Promise((r) => setTimeout(r, 5)); return 'granted' },
      create: async (n) => {
        if (n === 1) throw new EngineError('permission_lost', '', { status: 403 })
        if (n > 2) throw new EngineError('conflict', '', { status: 409 })
        await new Promise((r) => setTimeout(r, 5))
      },
    })
    await open(store)
    await toStep(6)
    await act(async () => { click('Criar ficheiro de dados') })
    const again = screen.getByRole('button', { name: 'Dar acesso outra vez' })
    fireEvent.click(again)
    fireEvent.click(again)
    await wait(40)
    expect(counts.created).toBe(2)  // the one that failed, and one more
    expect(h1()).toBe('Está tudo pronto')
    expect(store.getState().status).toBe('ready')
  })

  it('while the browser asks about the folder, and while the file is created, nothing on screen can change', async () => {
    let allow: (s: PermissionState) => void = () => {}
    let finish = () => {}
    const { store, counts } = realGate({ A: 'empty', B: 'empty' }, {
      permission: () => new Promise((r) => { allow = r }),
      create: (n) => (n === 1 ? Promise.reject(new EngineError('permission_lost', '', { status: 403 })) : new Promise<void>((r) => { finish = r })),
    })
    await open(store)
    await toStep(6)
    await act(async () => { click('Criar ficheiro de dados') })
    const change = screen.getByRole('button', { name: 'Alterar casa' })
    const otherFolder = document.querySelector<HTMLButtonElement>('.storage-popover-section button')!
    expect(otherFolder.disabled).toBe(false)
    click('Dar acesso outra vez')
    expect(change.getAttribute('aria-disabled')).toBe('true')
    expect(otherFolder.disabled).toBe(true)
    fireEvent.click(change)
    expect(h1()).toBe('Confirma antes de criar')
    await act(async () => { allow('granted') })
    expect(counts.created).toBe(2)
    expect(otherFolder.disabled).toBe(true)
    await choose(store)  // and by any other way: the folder stays
    expect(store.getState()).toMatchObject({ status: 'empty', name: 'A' })
    await act(async () => { finish() })
    expect(h1()).toBe('Está tudo pronto')
    expect(store.getState()).toMatchObject({ status: 'ready', name: 'A' })
  })

  it('the browser says no to «Dar acesso outra vez»: the notice and the ways out are still there', async () => {
    const { store, counts } = realGate({ A: 'empty' }, {
      permission: async () => 'denied', create: async () => { throw new EngineError('permission_lost', '', { status: 403 }) },
    })
    await open(store)
    await toStep(6)
    await act(async () => { click('Criar ficheiro de dados') })
    await act(async () => { click('Dar acesso outra vez') })
    expect(counts.created).toBe(1)
    expect(screen.getByRole('alert').textContent).toContain('Sem acesso à pasta «A»')
    expect(screen.getByRole('button', { name: 'Criar ficheiro de dados' })).toBeTruthy()
  })

  it('the app does not appear between «Criar ficheiro de dados» and «Está tudo pronto»', async () => {
    const { store, app } = realGate({ A: 'empty' })
    await open(store)
    await toStep(6)
    await act(async () => { click('Criar ficheiro de dados') })
    expect(h1()).toBe('Está tudo pronto')
    expect(app).not.toHaveBeenCalled()
    click('Começar a usar')
    expect(app).toHaveBeenCalled()
  })

  it('another folder chosen on «Está tudo pronto»: a new start, never a dead «Continuar onde ficaste»', async () => {
    const { store } = realGate({ A: 'empty', B: 'empty' })
    await open(store)
    await toStep(6)
    await act(async () => { click('Criar ficheiro de dados') })
    await choose(store)
    expect(h1()).toBe('Pasta pronta para começar')
    expect(screen.queryByRole('button', { name: 'Continuar onde ficaste' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Começar do zero' })).toBeTruthy()
  })

  it('answers end when a folder with data opens: the app, and nothing asked before leaving', async () => {
    const { store } = realGate({ A: 'empty', B: 'data' })
    await open(store)
    await toStep(2)
    expect(asksBeforeLeaving()).toBe(true)
    await choose(store)
    expect(screen.getByText('app')).toBeTruthy()
    expect(asksBeforeLeaving()).toBe(false)
  })

  it('answers follow to another empty folder; with none given, nothing is asked before leaving', async () => {
    const { store } = realGate({ A: 'empty', B: 'empty', C: 'empty' })
    await open(store)
    click('Começar do zero')
    await screen.findByRole('heading', { level: 1, name: 'A tua casa' })
    await choose(store)
    expect((screen.getByRole('textbox', { name: /^Nome da casa/ }) as HTMLInputElement).value).toBe('B')
    expect(asksBeforeLeaving()).toBe(false)
    type('Nome da pessoa 1', 'Ana')
    await choose(store)
    expect((screen.getByRole('textbox', { name: 'Nome da pessoa 1' }) as HTMLInputElement).value).toBe('Ana')
    expect(asksBeforeLeaving()).toBe(true)
  })

  it('«Abrir o ficheiro desta pasta» when there is still nothing to open: the answers are still there', async () => {
    const { store } = realGate({ A: 'empty' }, { create: async () => { throw new EngineError('conflict', '', { status: 409 }) } })
    await open(store)
    await toStep(6)
    await act(async () => { click('Criar ficheiro de dados') })
    expect(h1()).toBe('Esta pasta já tem um ficheiro de dados')
    // the focus is on the title once: a later render does not take it back
    act(() => screen.getByRole('button', { name: 'Escolher outra pasta' }).focus())
    await wait(60)  // «A criar o ficheiro de dados…» reaches the live region: a render
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Escolher outra pasta' }))
    await act(async () => { click('Abrir o ficheiro desta pasta') })
    expect(h1()).toBe('Pasta pronta para começar')
    click('Continuar onde ficaste')
    expect(h1()).toBe('Confirma antes de criar')
    expect(screen.getByText(/Ana/)).toBeTruthy()
  })
})
