import { useRef, useState, type ReactNode } from 'react'
import { fmt } from '../api'
import {
  Badge, Button, Card, CardHeader, Cluster, Dialog, EmptyState, Field, Icon, ICON_NAMES, IconButton, Input,
  MoneyDisplay, Notice, NumberField, Popover, Segmented, Select, Skeleton, Stack, Tabs, Tooltip, useConfirm,
} from '../primitives'
import { MotionSwitch, ThemeSwitch } from '../theme'
import { useTheme } from '../themePref'
import { useToast } from '../toastContext'
import './gallery.css'

/**
 * Dev-only gallery of the UI primitives (redesign M2, fundacao-frontend.md §6.2): every primitive in
 * its states, under the app's providers, in the current theme and «Animações». Served at /__galeria by
 * `npm run dev` only (main.tsx); e2e/tests/gallery.spec.ts checks it with axe and photographs it.
 * All data here is invented.
 */
export default function Gallery() {
  const [theme, setTheme] = useTheme()
  return (
    <main className="gallery">
      <header className="gallery__head">
        <div>
          <h1>Galeria de componentes</h1>
          <p className="gallery__lead">Primitivos da direção Aurora. Só existe em desenvolvimento; os dados são inventados.</p>
        </div>
        <Cluster gap={4} align="end">
          <div className="gallery__control"><span>Tema</span><ThemeSwitch pref={theme} onChange={setTheme} labels /></div>
          <div className="gallery__control"><span>Animações</span><MotionSwitch /></div>
        </Cluster>
      </header>
      <div className="gallery__grid">
        <Buttons />
        <Cards />
        <Dialogs />
        <Toasts />
        <Fields />
        <Money />
        <Loading />
        <Statuses />
        <Choices />
        <Floating />
        <Layout />
        <Icons />
      </div>
    </main>
  )
}

function Section({ id, title, description, children, wide }: { id: string; title: string; description?: string; children: ReactNode; wide?: boolean }) {
  return (
    <Card aria-labelledby={`g-${id}`} className={wide ? 'gallery__wide' : undefined}>
      <CardHeader id={`g-${id}`} title={title} description={description} />
      {children}
    </Card>
  )
}

function Buttons() {
  const [busy, setBusy] = useState(false)
  return (
    <Section id="buttons" title="Botões" description="Principal, secundário, discreto, perigo e ligação; dois tamanhos.">
      <Stack gap={4}>
        <Cluster gap={3}>
          <Button variant="primary" icon="plus">Adicionar despesa</Button>
          <Button>Cancelar</Button>
          <Button variant="ghost">Ver mais</Button>
          <Button variant="danger" icon="trash">Apagar objetivo</Button>
          <Button variant="link">Ver em Despesas</Button>
        </Cluster>
        <Cluster gap={3}>
          <Button variant="primary" size="sm">Guardar</Button>
          <Button size="sm">Cancelar</Button>
          <Button size="sm" disabled>Desativado</Button>
          <Button variant="primary" loading={busy} onClick={() => { setBusy(true); setTimeout(() => setBusy(false), 1500) }}>
            {busy ? 'A guardar…' : 'Guardar com espera'}
          </Button>
        </Cluster>
        <Cluster gap={2}>
          <IconButton icon="undo" label="Desfazer" />
          <IconButton icon="refresh" label="Ler o ficheiro outra vez" />
          <IconButton icon="edit" label="Editar" variant="secondary" />
          <IconButton icon="close" label="Fechar" size="sm" />
        </Cluster>
      </Stack>
    </Section>
  )
}

function Cards() {
  return (
    <Section id="cards" title="Cartão" description="Sem contorno: só a sombra 1 (no escuro, um contorno de 1 px).">
      <Card as="div" aria-label="Exemplo de cartão">
        <CardHeader level={3} title="Supermercado" description="Este mês" actions={<Button size="sm">Ver</Button>} />
        <p className="gallery__note">Gastaste <MoneyDisplay value={312.4} /> de <MoneyDisplay value={450} />.</p>
      </Card>
    </Section>
  )
}

function Dialogs() {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState<number | null>(48)
  const [answer, setAnswer] = useState('Ainda sem resposta.')
  const ask = useConfirm()
  const toast = useToast()
  const askDemo = async (danger: boolean) => {
    const ok = await ask(danger
      ? { title: 'Apagar o objetivo «Férias»?', body: 'Deixa de contar nos totais.', confirmLabel: 'Apagar objetivo', tone: 'danger' }
      : { title: 'Voltar à tabela oficial?', body: 'As tuas alterações à tabela «2027» perdem-se.', confirmLabel: 'Voltar à oficial' })
    setAnswer(ok ? 'Confirmado.' : 'Cancelado.')
  }
  return (
    <Section id="dialogs" title="Diálogos e confirmação" description="<dialog> nativo: o foco entra, fica lá dentro e volta ao botão. Esc fecha.">
      <Stack gap={3}>
        <Cluster gap={3}>
          <Button variant="primary" onClick={() => setOpen(true)}>Abrir diálogo</Button>
          <Button onClick={() => askDemo(true)}>Confirmar apagar</Button>
          <Button onClick={() => askDemo(false)}>Confirmar reversível</Button>
        </Cluster>
        <p className="gallery__note" role="status">Resposta: {answer}</p>
      </Stack>
      <Dialog open={open} onClose={() => setOpen(false)} title="Adicionar despesa" description="Fica no mês e na categoria que escolheres."
        footer={<><Button onClick={() => setOpen(false)}>Cancelar</Button><Button variant="primary" onClick={() => setOpen(false)}>Adicionar despesa</Button></>}>
        <Stack gap={4}>
          <Field label="Valor (€)" hint="Negativo para reembolsos.">
            <NumberField value={value} onValueChange={setValue} suffix="€" width="full" data-autofocus />
          </Field>
          <Field label="Categoria">
            <Select defaultValue="super"><option value="super">Supermercado</option><option value="casa">Casa</option></Select>
          </Field>
          {/* toasts reach the top of a modal dialog; a tooltip's Esc closes only the tooltip */}
          <Cluster gap={3}>
            <Button size="sm" onClick={() => toast.show({ message: 'Ficheiro lido outra vez.', tone: 'info' })}>Mostrar aviso</Button>
            <Tooltip content="Volta a ler o ficheiro de dados da pasta.">
              <Button size="sm" icon="refresh">Ler outra vez</Button>
            </Tooltip>
          </Cluster>
        </Stack>
      </Dialog>
    </Section>
  )
}

function Toasts() {
  const toast = useToast()
  return (
    <Section id="toasts" title="Avisos temporários" description="Fila de até 3. Pausam com o rato ou o foco. «Desfazer» só no mais recente.">
      <Cluster gap={3}>
        <Button onClick={() => toast.show({ message: `Despesa de ${fmt.eur(48)} adicionada a Supermercado.`, tone: 'success', onUndo: () => toast.show({ message: 'Última alteração desfeita.', tone: 'info' }) })}>
          Sucesso com Desfazer
        </Button>
        <Button onClick={() => toast.show({ message: 'Ficheiro lido outra vez.', tone: 'info' })}>Informação</Button>
        <Button onClick={() => toast.show({ message: 'Não foi possível guardar. As tuas alterações continuam aqui.', tone: 'error' })}>Erro</Button>
      </Cluster>
    </Section>
  )
}

function Fields() {
  const [amount, setAmount] = useState<number | null>(1234.5)
  const [neg, setNeg] = useState<number | null>(null)
  return (
    <Section id="fields" title="Campos" description="Contorno ≥ 3:1, dica e erro ligados por aria-describedby.">
      <div className="gallery__form">
        <Field label="Nome" hint="Como aparece nas listas."><Input defaultValue="Casa Exemplo" /></Field>
        <Field label="Nota" error="Escreve uma nota mais curta."><Input defaultValue="Uma nota inventada demasiado comprida" /></Field>
        <Field label="Mês">
          <Select defaultValue="3">{['janeiro', 'fevereiro', 'março'].map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</Select>
        </Field>
        <Field label="Valor (€)" hint={`Lido: ${amount == null ? 'vazio' : String(amount).replace('.', ',')}`}>
          <NumberField value={amount} onValueChange={setAmount} suffix="€" />
        </Field>
        <Field label="Só positivos (€)"><NumberField value={neg} onValueChange={setNeg} allowNegative={false} /></Field>
        <Field label="Desativado"><Input disabled defaultValue="Não editável" /></Field>
      </div>
    </Section>
  )
}

const NNBSP = ' '
const THIN = ' '

function Money() {
  const [k, setK] = useState(0)
  const [v, setV] = useState(79492.85)
  return (
    <Section id="money" title="Valores" description="Formato de fmt.eur com milhares sempre agrupados. Os números de destaque contam (no máximo 6 por página)." wide>
      <Stack gap={5}>
        <Cluster gap={3}>
          <Button size="sm" onClick={() => setV((x) => x + 312.4)}>Somar 312,40 €</Button>
          <Button size="sm" onClick={() => setK((x) => x + 1)}>Recarregar (conta de 0)</Button>
        </Cluster>
        <div className="gallery__money">
          <div><span className="gallery__label">Património</span><MoneyDisplay value={v} animate resetKey={k} size="display" /></div>
          <div><span className="gallery__label">Saldo do mês</span><MoneyDisplay value={1234.5} animate resetKey={k} size="kpi" /></div>
          <div><span className="gallery__label">Rendimento</span><MoneyDisplay value={86.1} animate resetKey={k} size="kpi" tone="auto" signed /></div>
          <div><span className="gallery__label">Perda</span><MoneyDisplay value={-42.3} animate resetKey={k} size="kpi" tone="auto" /></div>
          <div><span className="gallery__label">Disponível</span><MoneyDisplay value={2500} animate resetKey={k} size="kpi" /></div>
          <div><span className="gallery__label">Gastaste</span><MoneyDisplay value={987.65} animate resetKey={k} size="kpi" /></div>
          <div><span className="gallery__label">7.º destaque (sem contagem)</span><MoneyDisplay value={4321} animate resetKey={k} size="kpi" /></div>
        </div>
        <div>
          <p className="gallery__label" id="g-sep">Separador de milhares (revisão de design)</p>
          <table className="gallery__sep" aria-labelledby="g-sep">
            <thead><tr><th scope="col">Espaço</th><th scope="col">Texto</th><th scope="col">Destaque</th></tr></thead>
            <tbody>
              {([['sem quebra (U+00A0, atual)', ' '], ['estreito (U+202F)', NNBSP], ['fino (U+2009)', THIN]] as const).map(([name, sep]) => {
                const text = fmt.eur(79492.85).replace(/ (?=\d)/g, sep)
                return (
                  <tr key={name}>
                    <th scope="row">{name}</th>
                    <td className="ui-money" data-sep={name}>{text}</td>
                    <td className="ui-money ui-money--kpi">{text}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Stack>
    </Section>
  )
}

function Loading() {
  return (
    <Section id="loading" title="A carregar e vazio" description="Brilho lento com animações completas; estático em reduzidas.">
      <Stack gap={5}>
        <Skeleton variant="row" lines={2} label="A ler as cópias de segurança…" />
        <Skeleton lines={3} />
        <EmptyState title="Ainda não há alterações" action={<Button variant="primary" icon="plus">Adicionar despesa</Button>}>
          Cada vez que guardares uma alteração, ela aparece aqui, com a hora.
        </EmptyState>
      </Stack>
    </Section>
  )
}

function Statuses() {
  return (
    <Section id="statuses" title="Etiquetas e mensagens" description="Ícone e texto em todos os tons: nunca só a cor.">
      <Stack gap={4}>
        <Cluster gap={2}>
          <Badge>oficial</Badge>
          <Badge tone="info">tua</Badge>
          <Badge tone="positive">em dia</Badge>
          <Badge tone="warning">por explicar</Badge>
          <Badge tone="negative">atrasado</Badge>
          <Badge tone="accent">Extraordinária</Badge>
        </Cluster>
        <Notice tone="info" title="Os teus dados ficam na tua pasta.">Os teus dados financeiros ficam guardados na pasta que escolheres e não são enviados para os servidores do Pé-de-meia.</Notice>
        <Notice tone="positive">Saldo do banco guardado para 3 meses.</Notice>
        <Notice tone="warning" action={<Button size="sm">Ver onde</Button>}>Alguns totais do ficheiro não batem certo com a soma das despesas.</Notice>
        <Notice tone="negative" title="Não foi possível guardar.">As tuas alterações continuam aqui.</Notice>
      </Stack>
    </Section>
  )
}

function Choices() {
  const [period, setPeriod] = useState<'mes' | 'ano' | 'tudo'>('mes')
  return (
    <Section id="choices" title="Seletor e separadores" description="Setas, Home e End mudam a opção; uma só paragem de Tab.">
      <Stack gap={5}>
        <Field label="Período">
          <Segmented value={period} onChange={setPeriod} options={[['mes', 'Mês'], ['ano', 'Ano'], ['tudo', 'Tudo']]} />
        </Field>
        <Tabs label="Resumo do ano" items={[
          { id: 'despesas', label: 'Despesas', content: <p className="gallery__note">Despesas de 2027, por categoria.</p> },
          { id: 'receitas', label: 'Receitas', content: <p className="gallery__note">Vencimentos e outras receitas.</p> },
          { id: 'contas', label: 'Contas', content: <p className="gallery__note">Saldos no fim de cada mês.</p> },
        ]} />
      </Stack>
    </Section>
  )
}

function Floating() {
  const first = useRef<HTMLButtonElement>(null)
  return (
    <Section id="floating" title="Popover e dica" description="Atributo popover nativo e anchor positioning. Esc fecha e devolve o foco.">
      <Cluster gap={3}>
        <Popover title="Guardado agora mesmo" trigger={(p) => <Button {...p} icon="folder">Estado da pasta</Button>}>
          <Stack gap={3}>
            <p className="gallery__note">Últimas alterações: despesa adicionada, hoje às 14:05.</p>
            <Button ref={first} size="sm">Ver todas e repor</Button>
          </Stack>
        </Popover>
        <Tooltip content="Volta a ler o ficheiro de dados da pasta.">
          <Button icon="refresh">Ler outra vez</Button>
        </Tooltip>
      </Cluster>
    </Section>
  )
}

function Layout() {
  return (
    <Section id="layout" title="Pilha e grupo" description="Espaços da escala --space-*, sem estilos soltos.">
      <Stack gap={2}>
        {[1, 2, 3].map((n) => <div key={n} className="gallery__box">Linha {n}</div>)}
        <Cluster gap={2} justify="between">
          <div className="gallery__box">Esquerda</div>
          <div className="gallery__box">Direita</div>
        </Cluster>
      </Stack>
    </Section>
  )
}

function Icons() {
  return (
    <Section id="icons" title="Ícones" description="Traço 2, pontas redondas, cor do texto. Decorativos por omissão." wide>
      <ul className="gallery__icons">
        {ICON_NAMES.map((n) => <li key={n}><Icon name={n} size={24} /><code>{n}</code></li>)}
      </ul>
    </Section>
  )
}
