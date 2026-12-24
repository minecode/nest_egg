# Fundação técnica do frontend para o redesign visual

> **Estado:** proposta técnica (senior-frontend-developer), 2026-12-15.
> **Âmbito:** preparar o terreno para *qualquer* uma das três direções visuais que o senior-product-designer está a produzir em `docs/design/redesign/` (`direcoes.md`, `direcao-*.html`, `movimento.md`, `tokens-proposta.md`). Este documento **não escolhe a estética**. Define como os tokens, o movimento, os primitivos e a migração vão ser implementados, para que a direção escolhida entre de forma rápida, segura e incremental.
> **Restrições assumidas:** app estática em CDN (ADR-001), motor Pyodide num Web Worker (ADR-002), CSP estrita e Trusted Types (P0-9, P0-11, FE-5), sem scripts, fontes ou CDNs de terceiros, WCAG 2.2 AA (incluindo contraste de elementos não textuais), `prefers-reduced-motion` respeitado em todas as animações, Chrome/Edge para desktop a partir de 768 px (desde 2026-12-24 a app também funciona nos telemóveis: ver [../telemovel/telemovel.md](../telemovel/telemovel.md) e a [ADR-0011](../../adr/0011-telemoveis.md)).
> **Legenda:** **[verificado]** = medido ou testado neste trabalho (ver §9); **[citado]** = documentação ou código de terceiros; **[hipótese]** = falta medir.

---

## 0. Resumo executivo

| Decisão | Recomendação | Porquê |
|---|---|---|
| Estilos | CSS nativo: `tokens.css` gerado + **CSS Modules** por primitivo + **cascade layers** (`@layer legacy` para o CSS atual). Sem CSS-in-JS em runtime, sem Tailwind. | Zero runtime. Compatível com CSP (ficheiros `.css` extraídos). Permite migrar página a página sem guerras de especificidade. |
| Tokens | Fonte única `tokens.json` (formato W3C DTCG) → `tokens.css` + `tokens.ts`, gerados por um script pequeno. Três camadas: primitivo → semântico → componente. Tema por `light-dark()` + `color-scheme`. | Mapa 1:1 com `tokens-proposta.md`, que um teste confirma. O tema "sistema" funciona sem JS e o script inline sai do HTML. |
| Movimento | **Plataforma primeiro**: transições e keyframes CSS + `@starting-style` + **View Transitions via `<ViewTransition>` do React 19.3** + Web Animations API em hooks próprios. `motion/mini` (+2,5 kB br) é opcional. **Não** usar `motion/react` por omissão. | Custo de 0 a 2,5 kB contra 31 a 49 kB [verificado]. Sem violações de CSP [verificado]. |
| Movimento reduzido | `<html data-motion>` (preferência da app: sistema / reduzido / completo) + tokens de duração que vão a 0 + hook `useMotionOK()`. O CSS neutraliza as View Transitions, porque o React **não** as desliga sozinho [verificado]. | Um único interruptor global, com controlo por componente. |
| Primitivos | **Feitos em casa sobre primitivos nativos** (`<dialog>`, `popover`, anchor positioning). **Base UI** só para widgets complexos, carregado à medida. Evitar Radix Dialog e React Aria por omissão. | `<dialog>` cumpre foco, Esc, retorno de foco e inércia com 0 kB [verificado]. Radix Dialog e React Aria injetam `<style>` e violam `style-src 'self'` [verificado]. |
| Fontes e ícones | Woff2 variável alojado por nós, *subset* pt-PT, `font-display: swap` com fallback ajustado às métricas, pré-carregamento de **um** ficheiro. Ícones como componentes SVG inline. | Inter: 48,4 → 35,4 → 25,5 kB [verificado]. 10 ícones Lucide custam +1,9 kB br [verificado]. |
| Migração | M0 (fundação, já) → M1 (re-skin por *aliases*) → M2 (primitivos, fundido com FE-7) → M3 (shell + transições, com FE-3) → M4 (página a página) → M5 (limpeza). Cerca de 25 a 37 dias-pessoa no total. | Nunca parte a app: cada passo vai para produção sozinho e tem *baselines* visuais. |

---

## 1. Auditoria do estilo atual

### 1.1 Organização

- **Um só ficheiro global**: `frontend/src/index.css`, com 693 linhas e cerca de 490 regras, importado em `main.tsx:4`. No build atual pesa 37,6 kB min / 8,0 kB gzip [verificado].
- **Crescimento por acréscimo, não por componente.** A partir do meio do ficheiro há secções de remendo: `/* ---- layout polish */` (`index.css:654`) e `/* --- visual pass 3 --- */` (`index.css:669`). Elas redefinem seletores que já existiam. Há **20 seletores declarados mais do que uma vez**: `.donut-legend` três vezes (`:427`, `:432`, `:679`), e também `.goals` (`:346` e `:605`), `.goal` (`:347` e `:606`), `.detail` (`:274` e `:360`), `.controls` (`:130` e `:286`), `.card-head > button` (`:422` e `:683`), entre outros. O resultado final depende da ordem do ficheiro, e qualquer redesign com este CSS vira arqueologia.
- **Estilos globais por elemento** em `button, select` (`index.css:157-163`), `input:not(...)` (`:303-306`), `table, th, td` (`:234-239`) e `tbody tr:hover`. Todos os botões da app (de navegação, de célula, de link, de ícone) herdam borda, sombra e padding, e cada variante tem de os **anular** (`border: none; background: none; box-shadow: none` repete-se em `button.nav-item`, `.subnav button`, `.seg button`, `.theme-switch button`, `button.link` e `button.icon`). Os primitivos novos teriam de lutar contra isto. A solução é a cascade layer da §2.4.
- Não há CSS Modules, nem CSS-in-JS, nem utilitários. As classes são strings livres nos `.tsx`.

### 1.2 Tokens existentes e valores fixos no código

- Existe uma camada de tokens semânticos razoável (`index.css:4-75`): `--bg`, `--surface-1/2`, `--text-primary/secondary`, `--accent*`, `--good/--warning/--critical`, `--series-1..12`, `--shadow-sm/lg` e `--radius`, com bloco claro e escuro. Os **nomes** são reaproveitáveis como *aliases* durante a migração (§6, M1). Os **valores** são descartados, por decisão do dono do produto.
- **Cores fixas fora dos tokens:** `#d9a400` aparece 7 vezes como *fallback* de `var(--warn, #d9a400)` (`index.css:503-515`) e `#b58900` uma vez (`:514`). Há ainda `rgb(0 0 0 / .12)` na sombra da tooltip (`:228`), `rgb(0 0 0 / .3)` na sombra do toast (`:336`), `rgb(8 14 12 / .5)` no backdrop do modal (`:289`) e `rgba(127,127,127,.07)` (`:363`). Nenhuma destas reage ao tema.
- **Token inexistente:** `.analysis-table th.sortable.on { color: var(--text) }` (`index.css:579`). `--text` não está definido, por isso a cabeça de coluna ativa herda a cor em vez de se destacar. É um bug pequeno.
- **Redundância semântica:** `--warn` (preenchimento âmbar) e `--warning` (texto âmbar) coexistem sem regra clara. O mesmo acontece com `--accent` e `--accent-text`.
- **Escala tipográfica inexistente: 17 tamanhos distintos** em px: 10,5 · 11 · 11,5 · 12 · 12,5 · 13 · 13,5 · 14 · 15 · 16 · 16,5 · 17 · 18 · 20 · 22 · 26 · 27. Somam-se dois `clamp()` (`:197` e `:595`). Os mais usados são 13 px (25 vezes) e 12 px (21 vezes).
- **8 pesos de fonte**: 400, 500, **520**, **550**, 600, **650**, 700 e **720**. Os pesos intermédios só existem numa fonte variável, e a Inter **não está a ser carregada** (§5.1). Fora disso caem para 500/600/700.
- **Raios: 13 valores em px distintos** (3 · 4 · 5 · 6 · 7 · 8 · 9 · 10 · 11 · 12 · 18 · 99 · 999), mais `50%` e `--radius: 14px`. Ou seja, 15 raios diferentes em uso. `99px` e `999px` fazem a mesma coisa.
- **Espaçamentos** sem escala: paddings como 7/12, 8/10, 10/14, 12/14 e 18/20, escritos à mão em cada regra.
- Os *breakpoints* não estão tokenizados: 640, 900, 960 e 1100 px.

### 1.3 Estilos inline nos componentes

**58 `style={{…}}`** em 18 ficheiros. Os maiores são `charts.tsx` (12), `Accounts.tsx` (9), `SettingsMore.tsx` (6), `Analysis.tsx` (5), `Dashboard.tsx` (4) e `IrsSituation.tsx` (4). Dividem-se em três tipos:

1. **Cor dinâmica de dados** (swatches e barras), que é legítima. Exemplos: `Accounts.tsx:153`, `Dashboard.tsx:173`, `Goals.tsx:55`, `colors.tsx:38`. Deve passar a `style={{ '--swatch': cor }}` com a cor aplicada por classe, para o primitivo controlar forma, raio e contorno.
2. **Larguras de inputs**: `IrsSituation.tsx:57/65/66/70`, `Reconciliation.tsx:65`, `SettingsMore.tsx:150/153`. Pertencem ao primitivo `NumberField`/`Input` (prop `size`).
3. **Espaçamentos e alinhamentos avulsos**: `marginTop: 10/14/8`, `display:flex` em `.notice` (`Accounts.tsx:32`, `Payslips.tsx:53`), `fontWeight: 600` em linhas de tooltip (`charts.tsx:38`, `AccountsExtra.tsx:54`, `Analysis.tsx:362`). Contornam a falta de primitivos de layout (`Stack`, `Notice`).

> **CSP e estilos inline.** `style={{}}` no React é aplicado via CSSOM (`element.style`). Não está sujeito a `style-src`, por isso **não** é um bloqueio de CSP. No teste com CSP estrita, Motion, WAAPI e Base UI escreveram estilos inline por CSSOM sem nenhuma violação [verificado]. O que a CSP bloqueia são **elementos `<style>` injetados** (§3.6 e §4.2). Os estilos inline são um problema de manutenção e consistência, não de segurança.

### 1.4 Componentes que bloqueiam um redesign

| Componente | Evidência | Problema para o redesign |
|---|---|---|
| `Modal` | `ui.tsx:3-22` | É uma `div` com `role="dialog"`, sem focus trap nem retorno de foco. O fecho no Esc é um listener global. A largura vem inline (`:13`). Sem animação de entrada e saída. Só há 2 consumidores (`AddEntry.tsx` e `Workspaces.tsx`), por isso é barato trocar. |
| `window.confirm` | 11 ocorrências (`Accounts.tsx:234/279`, `AccountsExtra.tsx:216`, `Expenses.tsx:157`, `Goals.tsx:61`, `Income.tsx:182`, `IrsTables.tsx:125/126`, `SettingsMore.tsx:52`, `Workspaces.tsx:80/84`) | Não aceita estilo nem animação e bloqueia o thread principal. O plano já prevê `useConfirm` (FE-7). |
| Toast | `Toast.tsx:7-50`, `index.css:335` | Um toast de cada vez, sem animação. A cor está invertida "à mão" (`background: var(--text-primary)`). A fila é do FE-7. |
| Botões | `index.css:157-163` e as seis anulações | Não há um `Button` com variantes. As variantes são classes soltas (`primary`, `link`, `danger`, `icon`, `icon-btn`, `with-icon`, `badge-btn`, `goal-mini`…). |
| Matriz de despesas | `index.css:261-270`, `Expenses.tsx` | Tem células-botão (FE-0) com `all: unset`. É o ecrã mais denso, e qualquer direção "arejada" vai chocar com 12 ou mais colunas a 768 px (§7). |
| Gráficos | `charts.tsx` (590 linhas) | O tema passa por props em cada `<Bar>`, `<Line>`, `<ReferenceLine>` e `<CartesianGrid>` (`axis` em `:11`, cerca de 60 strings `var(--…)`). `fontSize: 11/12` está fixo. `isAnimationActive={false}` aparece em todas as séries. Os padrões de tracejado (`<pattern id="hatch…">`) estão duplicados em 5 gráficos. |
| Navegação | `Sidebar.tsx`, `.subnav` (`index.css:135-140`) | A sub-navegação usa `<button>`, o que torna as transições de página dependentes do *routing* manual (`routing.ts`). |

### 1.5 Recharts: estilo e animação

- **Versão 3.11.3.** Não injeta `<style>` nem usa `eval`/`new Function` (grep em `node_modules/recharts/es6`) [verificado].
- As cores chegam por **atributos de apresentação SVG com `var(--…)`** (`stroke="var(--grid)"`, `fill={SERIES[i]}`, com `SERIES = var(--series-n)` em `api.ts:481`). Funciona porque os atributos de apresentação são valores CSS. Isto já resolve o tema claro/escuro sem re-render.
- **Animação:** o Recharts 3 anima em JS (`requestAnimationFrame`, em `es6/animation/useAnimationController.js`) e tem `isAnimationActive: 'auto'` por omissão em `Line`, `Area` e outros. O `'auto'` respeita `prefers-reduced-motion` via `usePrefersReducedMotion` (`es6/util/usePrefersReducedMotion.js`) [verificado no código]. Duas limitações: (a) só conhece a preferência **do sistema operativo**, não a preferência da app (§3.5); (b) anima também quando os dados mudam, e não só na montagem. Os ganchos disponíveis são `isAnimationActive`, `animationBegin`, `animationDuration` e `animationEasing`, por série.
- A app desliga tudo hoje (`isAnimationActive={false}` em todas as séries de `charts.tsx`).

### 1.6 Mecanismo de tema atual

- Há um **script inline** em `index.html:8-15` que lê `localStorage['financial-tool:theme']` e põe `data-theme` antes da primeira pintura. Uma CSP estrita bloqueia-o, e o FE-5 já prevê externalizá-lo.
- `themePref.ts` (`useTheme`) repete a mesma lógica e escuta `matchMedia` quando a preferência é "sistema". `theme.tsx` é o seletor de rádio.
- Os tokens são resolvidos por `:root[data-theme='dark']` (`index.css:42`). O tema "sistema" **depende de JS**: sem script não há tema escuro.

### 1.7 Outros achados

- **A fonte não é carregada.** `font-family: Inter, …` (`index.css:80`) não tem nenhum `@font-face`, e não há ficheiros de fonte no repositório. A app usa SF Pro no macOS e Segoe UI no Windows. A tipografia muda de máquina para máquina, e isso **torna impossíveis screenshots de regressão estáveis** (§6.3). `font-feature-settings: 'cv11'` também não tem efeito.
- `public/icons.svg` é resto do *template* do Vite (contém o ícone do Bluesky e não é referenciado em lado nenhum) [verificado]. Deve ser apagado.
- Animações existentes: 3 transições (`index.css:161`, `:606`) e um `@keyframes spin` (`:167-168`). **Não há nenhuma regra `prefers-reduced-motion`.** O *spinner* roda indefinidamente mesmo com movimento reduzido.
- Os rótulos dos gráficos usam `★` e `◎` (`charts.tsx:50` e `:321`), que ficam fora de um *subset* latino (§5.1).
- **Bundle atual: 993 kB min / 276 kB gzip / 229 kB brotli num único chunk JS** [verificado, build para a scratchpad]. A meta do FE-3 é menos de 300 kB min iniciais. O redesign não pode piorar isto (§3.7).

---

## 2. Arquitetura de tokens

### 2.1 Camadas

```
primitivo (paleta crua, sem significado)   --p-teal-600, --p-gray-50, --p-space-4, --p-radius-md, --p-dur-200
   ↓ referenciado por
semântico (intenção, por tema)              --color-surface-raised, --color-text-muted, --color-positive,
                                            --space-inset-card, --radius-control, --motion-dur-enter
   ↓ referenciado por
componente (só quando um componente precisa de afinar)   --button-bg, --button-bg-hover, --card-padding, --chart-grid
```

Regras:
- **Os componentes só consomem tokens semânticos ou de componente.** Um `--p-*` usado num `.module.css` é erro de lint (o script de §2.6 verifica-o com grep).
- O tema muda **apenas** a camada semântica. Os primitivos são estáveis.
- Os tokens de componente são opcionais e locais: nascem dentro do `.module.css` do primitivo (`.button { --button-bg: var(--color-action); }`). Assim, o *override* por variante faz-se mudando uma variável e não a regra inteira.
- Categorias mínimas a pedir ao designer em `tokens-proposta.md`: cor (superfícies, texto, bordas, ação, estados, foco, **séries de gráfico** em claro e escuro, grelha do gráfico), tipografia (família, escala, pesos, alturas de linha, `tnum`), espaço, raio, elevação (sombras por tema), movimento (durações, *easings*, distâncias), z-index, *breakpoints* e larguras de conteúdo.

### 2.2 Claro, escuro e sistema sem script inline

Proposta (alvo: Chrome/Edge para desktop, onde `light-dark()` está disponível desde o Chrome 123 [citado: MDN]):

```css
/* tokens.css (gerado) */
:root { color-scheme: light dark; }                 /* sistema: o browser escolhe sem JS */
:root[data-theme='light'] { color-scheme: light; }  /* override explícito */
:root[data-theme='dark']  { color-scheme: dark; }
:root {
  --color-surface: light-dark(var(--p-gray-0), var(--p-gray-950));
  --color-text:    light-dark(var(--p-gray-900), var(--p-gray-50));
  /* sombras: light-dark() só aceita cores, por isso tokeniza-se a COR da sombra */
  --shadow-color:  light-dark(rgb(16 32 28 / .08), rgb(0 0 0 / .45));
  --shadow-sm: 0 1px 2px var(--shadow-color);
}
```

- **"Sistema" passa a funcionar sem JS.** O atributo `data-theme` só existe quando o utilizador força claro ou escuro.
- Para o override explícito não piscar, mantém-se um **script de arranque mínimo, externo e síncrono**: `<script src="/boot/theme.js"></script>` no `<head>`, com cerca de 300 bytes, sem `type=module` para bloquear antes da pintura. É permitido por `script-src 'self'` e não precisa de Trusted Types, porque não usa *sinks* de HTML. Põe também `data-motion` (§3.5). Assim se cumpre o "externalizar o script do tema" do FE-5.
  - Alternativa: manter o script inline e autorizá-lo com `'sha256-…'` na CSP. É válido num site estático, porque o hash é fixo por build. **Não recomendo**: qualquer alteração de espaço em branco parte a CSP em produção, o hash tem de ser sincronizado na configuração de cabeçalhos do CDN, e cada exceção na CSP é mais uma coisa a auditar.
  - O ficheiro em `public/boot/` não leva hash no nome. Precisa de `Cache-Control: no-cache` (revalidação com ETag). Em alternativa, um plugin Vite de cerca de 20 linhas emite-o com hash e reescreve o `<script src>`. A escolha fica para o FE-5.
- `useTheme()` continua a ser a API no React. Deixa de chamar `apply()` para "sistema" (remove o atributo em vez de calcular) e deixa de escutar `matchMedia`, porque o CSS trata disso.
- **Transição de tema animada** (se o designer quiser): `document.startViewTransition(() => setTheme(x))` dá um *cross-fade* do ecrã inteiro com 0 kB. Fica desligado com movimento reduzido.

### 2.3 Como os tokens chegam ao Recharts e ao SVG

Por ordem de preferência:
1. **CSS sobre as classes do Recharts**, dentro do `ChartFrame.module.css`: `.frame :global(.recharts-cartesian-grid line) { stroke: var(--chart-grid) }`, `.recharts-text { fill: var(--chart-axis-text); font-size: var(--chart-axis-size) }`. Tira cerca de 60 props de `charts.tsx` e centraliza o tema dos gráficos num só ficheiro.
2. **`var(--…)` em atributos de apresentação** para cores por série (`fill="var(--chart-series-3)"`), como hoje. Funciona e reage ao tema sem re-render.
3. **Valores numéricos** de que o Recharts precisa em JS (`animationDuration`, `radius`, `fontSize` usado em medições, margens): ler de **`tokens.ts`, gerado da mesma fonte**, e não de `getComputedStyle`. É síncrono, tipado e testável. A exceção é a duração com movimento reduzido, que vem de `useMotionOK()` (§3.5).
4. **Cores escolhidas pelo utilizador** (`colors.tsx`, guardadas por workspace) continuam a ser hex. O token de série é só o valor por omissão. O FE-5 já prevê validar as cores. Acrescentar um aviso quando a cor escolhida tem contraste abaixo de 3:1 contra `--color-surface` em **qualquer** dos temas (WCAG 1.4.11).

Os padrões de tracejado (`<pattern>`) passam a um único `<ChartDefs>` partilhado, com `stroke="var(--chart-pattern)"`.

### 2.4 Organização do CSS e cascade layers

```css
/* src/styles/index.css */
@layer reset, tokens, legacy, base, components, utilities;
@import './reset.css' layer(reset);
@import './tokens.css' layer(tokens);          /* gerado */
@import '../index.css' layer(legacy);          /* o CSS atual, intacto */
@import './base.css' layer(base);              /* body, tipografia, foco global */
/* CSS Modules dos primitivos: o Vite extrai-os; a camada declara-se dentro de cada módulo */
```

- Com o CSS antigo inteiro em `@layer legacy`, **qualquer regra nas camadas seguintes ganha**, seja qual for a especificidade. Um `.button` novo vence `button { box-shadow… }` sem `!important` e sem anulações.
- Cada `Button.module.css` abre com `@layer components { … }`. Os CSS Modules garantem nomes únicos e permitem apagar CSS morto com segurança: quando o componente sai, o módulo sai.
- Atenção: estilos *fora* de qualquer camada vencem todas as camadas. A partir de M0, todo o CSS novo tem de estar numa camada, e um teste de build pode procurar regras fora de camada.
- Os CSS Modules são nativos no Vite (zero dependências) e saem num `.css` estático, por isso não há conflito de CSP.
- **Rejeitados:** CSS-in-JS com runtime (emotion, styled-components), porque injeta `<style>` e viola `style-src 'self'`, o mesmo mecanismo verificado com Radix e Motion na §9. Tailwind: não é necessário, os tokens já são variáveis CSS, e acrescentaria uma segunda linguagem de estilo e uma decisão de design system que não cabe ao frontend. vanilla-extract: zero runtime e tipado, mas mais uma ferramenta de build sem ganho claro sobre CSS Modules + `tokens.ts`.

### 2.5 Mapa 1:1 com `tokens-proposta.md`

- **Uma só fonte de verdade:** `frontend/src/styles/tokens.json` em formato **W3C Design Tokens (DTCG)** (`{ "color": { "surface": { "$value": "{p.gray.0}", "$type": "color" } } }`), com tema por `$extensions` ou por ficheiro (`tokens.light.json` / `tokens.dark.json`).
- **Geração:** `scripts/build-tokens.mjs` (cerca de 100 linhas, sem dependências) produz `tokens.css` (com `light-dark()`) e `tokens.ts` (constantes e tipo `TokenName`). Corre em `prebuild` e `pretest`. Se o volume crescer, o Style Dictionary pode substituí-lo como *dev-dependency*, com zero runtime.
- **Nomes idênticos** aos de `tokens-proposta.md`, com a conversão `color.surface.raised` ↔ `--color-surface-raised`. Se a proposta usar nomes ambíguos, corrige-se **na proposta**, com o designer, e não só no código.
- **Teste de paridade** (Vitest): lê os nomes de token de `tokens-proposta.md` (a tabela markdown ou um bloco ```json```, a combinar com o designer) e falha se algum faltar em `tokens.json`, ou se existir algum semântico em `tokens.json` que não esteja na proposta.
- **Teste de contraste** (Vitest, puro): para cada par semântico declarado (`text`/`surface`, `text-muted`/`surface`, `action-fg`/`action-bg`, `border-control`/`surface`, `focus-ring`/`surface`, `chart-series-n`/`surface`) e em **ambos os temas**, exige ≥ 4,5:1 para texto e ≥ 3:1 para elementos não textuais (WCAG 1.4.3 e 1.4.11). São cerca de 40 linhas com a fórmula de luminância relativa. Assim o contraste deixa de ser revisto à mão em cada alteração da paleta.

### 2.6 Guardas contra regressão (sem dependências novas)

Script `scripts/check-styles.mjs` em CI:
- falha com cores literais (`#hex`, `rgb(`, `hsl(`) em `src/**` fora de `tokens.json`;
- falha com `style={{` que não seja só custom properties (`'--x': …`) ou dimensões dinâmicas numa lista permitida (`width` de barras de progresso);
- falha com `--p-*` fora de `tokens.css`;
- falha com `font-size` ou `border-radius` literais em `.module.css`.

O oxlint não tem regras para CSS, e o stylelint seria uma dependência a mais para quatro regras de grep.

---

## 3. Stack de movimento

### 3.1 Opções e custo medido

Delta sobre uma app base React 19.3 (219 kB min), com Vite 8 / rolldown, para o *import* indicado [verificado, §9]:

| Opção | min | gzip | brotli | CSP estrita | Notas |
|---|---|---|---|---|---|
| Transições e keyframes CSS, `@starting-style` | 0 | 0 | 0 | ✅ | Compositor (transform/opacity). `@starting-style` + `transition-behavior: allow-discrete` animam a entrada e a saída de `<dialog>`/`popover`/`display:none` (Chrome 117+ [citado: MDN]). |
| **View Transitions** via `<ViewTransition>` + `startTransition` (React 19.3) | +0,1 kB | 0 | 0 | ✅ | `ViewTransition` e `addTransitionType` são exportações **estáveis** de `react@19.3.1` [verificado]. |
| **Web Animations API** (hooks próprios) | 0 (+~1-2 kB de código nosso, estimativa) | | | ✅ | FLIP, contadores, sequências. `Animation.finished` é uma Promise. |
| `motion/mini` (`animate`) | +8,2 kB | +2,9 kB | **+2,5 kB** | ✅ | WAAPI com API mais agradável e *springs* aproximados. |
| `motion` (`animate`, híbrido JS) | +76,8 kB | +27,9 kB | +25,2 kB | ✅ | Anima valores JS (contadores) e SVG. |
| `motion/react` `LazyMotion` + `domAnimation` + `m` | +94,2 kB | +34,2 kB | **+30,8 kB** | ⚠️ | O fornecedor anuncia um valor muito menor (cerca de 4,6 kB + 15 kB), mas **com este toolchain** a *tree-shaking* não chegou lá [verificado]. |
| `motion/react` `LazyMotion` + `domMax` (layout) | +145,8 kB | +49,7 kB | +44,1 kB | ⚠️ | |
| `motion/react` `motion.*` completo | +152,4 kB | +54,0 kB | **+48,6 kB** | ⚠️ | |

⚠️ `AnimatePresence mode="popLayout"` injeta um `<style>`, o que dá **uma violação de `style-src-elem`** com `style-src 'self'` [verificado]. O Motion aceita `nonce`, mas uma app estática num CDN não tem *nonce* por pedido. Os outros modos (`AnimatePresence` normal, `m.div`) funcionaram sem violações [verificado].

### 3.2 Recomendação

**Plataforma primeiro, em três níveis, com 0 kB de biblioteca no bundle inicial:**

1. **CSS** para micro-interações: hover, press, foco, entrada e saída de `<dialog>`, popovers, toasts, skeletons e *shimmer*. Durações e *easings* vêm dos tokens `--motion-*`.
2. **View Transitions (React `<ViewTransition>`)** para mudanças de página e de secção, elementos partilhados (cartão → detalhe), troca de tema e reordenação de **listas pequenas**.
3. **WAAPI em hooks próprios** (`useFlip`, `useCountUp`, `useEnterExit`) para o que precisa de JS: FLIP na grelha de despesas, contagem de valores e sequências.

**Opcional:** `motion/mini` (+2,5 kB br) se o `movimento.md` pedir *springs* ou sequências com mais ergonomia. É barato e compatível com a CSP.

**Não adotar `motion/react` por omissão.** Custa 31 a 49 kB br, o que é cerca de 10 a 16% do orçamento do FE-3 (300 kB min, em que o React já ocupa cerca de 219 kB), e tem um modo que viola a CSP. Só se justifica se a direção escolhida exigir **gestos e arrasto com física** ou **animação de layout partilhado entre árvores complexas** que as View Transitions não cubram. Nesse caso, carrega-se em *lazy* só na rota que o usa e proíbe-se `popLayout` por lint.

### 3.3 Padrão a padrão

| Padrão | Implementação | Notas |
|---|---|---|
| **Contagem de números e moeda** | `useCountUp(value)`: `requestAnimationFrame` + `Intl.NumberFormat('pt-PT', {style:'currency', currency:'EUR'})` em cache. Interpola de `prev` para `value` em cerca de 300-400 ms com `easeOutCubic`. | **A11y:** o número animado leva `aria-hidden`, e ao lado fica o valor final num `<span class="sr-only">` (ou `aria-label`), para o leitor de ecrã ouvir um só número. Usar `font-variant-numeric: tabular-nums`, para a largura não saltar. **Só anima** depois de uma mutação do utilizador ou de uma mudança de período, nunca a cada *refetch*. Com movimento reduzido, mostra o valor final logo. Não usar o truque `@property` + `counter()`, que não formata decimais nem separadores pt-PT. Escreve no DOM por `ref` e não por `setState`, para não re-renderizar o React 60 vezes por segundo. |
| **Listas: inserir e remover (FLIP)** | Listas pequenas (até ~50 itens, como objetivos, contas e itens de despesa): `<ViewTransition>` por item com `key`, o que dá FLIP automático pelo browser. Grelhas e tabelas grandes (matriz de despesas, extrato): `useFlip()` com WAAPI (mede `getBoundingClientRect` em `useLayoutEffect` antes e depois e anima `transform`). | Uma View Transition captura o documento inteiro, e muitos `view-transition-name` têm custo. O limite de ~50 é **[hipótese]**, a medir com LoAF (§3.7). Remoção: a animação de saída precisa do elemento no DOM. Com VT, o browser trata disso. Com WAAPI, usa-se um estado `exiting` e desmonta-se em `animation.finished`. |
| **Diálogo** | `<dialog>` nativo + CSS: `dialog[open]` com `transition: opacity, transform, overlay allow-discrete, display allow-discrete`, mais `@starting-style`. `::backdrop` também é animável. | Verificado sem violações de CSP (§9). Saída: `dialog.close()` dispara a transição de saída graças a `allow-discrete`. |
| **Página e rota** | `startTransition(() => navigate(x))` + `<ViewTransition>` à volta do conteúdo da página, com `addTransitionType('forward'/'back')` para a direção. | Verificado: um `setState` normal **não** dispara VT, e `startTransition` dispara exatamente uma (§9). Combina com `lazy()` + `Suspense` do FE-3: o React anima quando o conteúdo é revelado [citado: docs do React]. |
| **Desenho de gráficos** | Animação nativa do Recharts via `ChartFrame`: `isAnimationActive={motionOK && primeiraMontagem}` e `animationDuration={tokens.motion.chart}`. Fade/clip de entrada por CSS no contentor como alternativa barata. | Não animar em mudanças de dados durante a edição, porque é ruído e custa main thread (o Recharts anima em JS com rAF). |
| **Skeleton e shimmer** | Keyframes CSS sobre `background-position` num pseudo-elemento, ou `transform: translateX` num gradiente. | Com movimento reduzido: cor estática, sem shimmer. |
| **Toast** | CSS `@starting-style` para a entrada e um estado `leaving` + `transitionend` para a saída. Fila (FE-7) com FLIP via VT. | |

### 3.4 View Transitions: cuidados

- **Durante a transição, o documento é uma captura.** Os eventos de ponteiro vão para a camada `::view-transition`, por isso uma VT longa atrasa a interação seguinte. Manter as transições de página em ≤ 250 ms.
- Só corre uma VT de cada vez. Uma nova interrompe a anterior, o que está bem para navegação rápida.
- **O React não desliga as VT com movimento reduzido.** No teste com `reducedMotion: 'reduce'`, `document.startViewTransition` foi chamada na mesma [verificado]. A neutralização tem de estar no CSS (§3.5).
- Atualizações do TanStack Query fora de `startTransition` não animam, o que é o comportamento certo: os dados que chegam do worker não devem "dançar".
- Firefox e Safari (modo limitado, P1-8): sem suporte, ou com suporte parcial, a VT deixa simplesmente de animar e a atualização acontece na mesma. É *progressive enhancement*.

### 3.5 Movimento reduzido

**Interruptor global, com três origens e uma só saída:**

```css
:root { --motion-scale: 1; }
@media (prefers-reduced-motion: reduce) { :root:not([data-motion='full']) { --motion-scale: 0; } }
:root[data-motion='reduce'] { --motion-scale: 0; }
:root {
  --motion-dur-fast: calc(120ms * var(--motion-scale));
  --motion-dur-base: calc(200ms * var(--motion-scale));
  --motion-distance: calc(8px * var(--motion-scale));   /* translações vão a 0 */
}
:root[data-motion='reduce'] ::view-transition-group(*),
:root[data-motion='reduce'] ::view-transition-old(*),
:root[data-motion='reduce'] ::view-transition-new(*) { animation: none !important; }
/* + o mesmo bloco dentro de @media (prefers-reduced-motion: reduce) com :not([data-motion='full']) */
```

- **Preferência da app** em Definições: *Sistema* (por omissão) / *Reduzir* / *Completo*. Fica em `localStorage` (não é um dado financeiro), e o script de arranque (§2.2) aplica `data-motion`.
- **JS:** `useMotionOK()` combina `matchMedia('(prefers-reduced-motion: reduce)')` (com `useSyncExternalStore`) e `data-motion`. É o hook usado por `useCountUp`, `useFlip`, `ChartFrame` (que passa `isAnimationActive` explícito e substitui o `'auto'` do Recharts, que só conhece o sistema operativo) e pelas chamadas a `startViewTransition`.
- **O que "reduzido" significa:** sem translações, escalas, parallax, contagens nem desenho de gráficos. **Fades de opacidade curtos (≤ 120 ms) são permitidos** para manter o feedback de estado. É a prática corrente para *reduce* e cumpre WCAG 2.3.3 (AAA) além do AA pedido. O `@keyframes spin` atual (`index.css:167`) passa a pulsar lentamente, ou a um indicador estático, em vez de rodar.
- Cada componente pode ser mais restritivo do que o global, mas nunca menos.

### 3.6 CSP e Trusted Types

Verificado com `default-src 'self'; script-src 'self'; style-src 'self'; require-trusted-types-for 'script'; trusted-types 'none'` em Chrome 159 (§9):
- Sem violações: View Transitions do React, WAAPI, `motion/mini`, `motion/react` (sem `popLayout`), `<dialog>` nativo, Base UI Dialog, e o próprio React 19 com Trusted Types `'none'`.
- Com violações: `AnimatePresence mode="popLayout"` (1), **Radix Dialog** ao abrir (1, ver §4.2) e **React Aria Components** ao carregar (1).

### 3.7 Orçamento de desempenho

| Métrica | Orçamento | Como medir |
|---|---|---|
| INP (p75) | ≤ 200 ms. Nenhuma animação no caminho crítico de uma interação. | `web-vitals` em dev ou Playwright com `PerformanceObserver('event')`. |
| Frames | 60 fps nas animações. **Só `transform`, `opacity` e `filter`**, nunca `width`/`height`/`top`/`left`. A exceção é a barra de progresso, que deve usar `transform: scaleX`. | Playwright + `PerformanceObserver('long-animation-frame')` (LoAF, Chrome 123+): **0 LoAF > 50 ms** durante transições de página, abertura de diálogo e FLIP na matriz. |
| Durações | Micro: 100-200 ms. Macro (página, diálogo): 200-300 ms. Contagens: ≤ 400 ms. Nada acima de 500 ms. | Tokens. Um teste verifica que `--motion-dur-*` ≤ 500 ms. |
| JS de movimento no chunk inicial | ≤ 5 kB br | `rollup-plugin-visualizer` ou o relatório do Vite no CI do FE-3. |
| Interação com o worker | Os resultados do motor chegam por `postMessage` (*structured clone*), e respostas grandes deserializam no main thread. Os `setState` derivados de respostas grandes devem ir em `startTransition`, que é interruptível. Nunca começar uma VT enquanto uma resposta está pendente: animar **depois** dos dados (otimista ou confirmado), não à espera deles. | [hipótese] a medir no FE-1 com respostas reais de 10 anos (P1-13). |

O motor no worker significa que o main thread fica livre para animar enquanto o Python calcula. É uma vantagem real: um *skeleton* ou indicador animado por CSS no compositor continua fluido mesmo durante um recálculo pesado.

---

## 4. Primitivos de componente

### 4.1 Inventário

| Primitivo | Substitui (evidência) | Implementação | Notas de a11y |
|---|---|---|---|
| `Button` (variantes `primary`/`secondary`/`ghost`/`danger`/`link`; tamanhos `sm`/`md`; `loading`) | `button` global + 8 classes (§1.4) | Em casa | `aria-busy` em loading; desativado com `aria-disabled` quando precisa de tooltip explicativo (FE-6 `useCanWrite`). Alvo ≥ 24×24 px (WCAG 2.5.8). |
| `IconButton` | `.icon-btn`, `button.icon`, `✕` em texto (`ui.tsx:16`, `Toast.tsx:47`) | Em casa | `aria-label` obrigatório pelo tipo TS. Tooltip via `popover`. |
| `Card` (+ `CardHeader`, `CardActions`) | `.card`, `.card-head`, `.kpi`, `.goal`, `.acc-card` | Em casa | Cartão clicável = `<a>`/`<button>` interno, não `div onClick` (`.goal` em `index.css:606` tem `cursor: pointer`). |
| `Dialog` (+ `useConfirm`) | `Modal` (`ui.tsx`), 11 × `window.confirm` | **`<dialog>` nativo** | Foco, Esc, retorno de foco e inércia do fundo são nativos [verificado]. Bloqueio de scroll com `html:has(dialog[open]) { overflow: hidden }`. `closedby="any"` para fechar com clique fora [citado: Chrome 134+]. |
| `Toast` / `ToastRegion` | `Toast.tsx` | Em casa (evoluir o existente + fila do FE-7) | `role=status`/`alert` como hoje. Pausa ao passar o rato ou ao focar (já existe). |
| `Tabs` | — (a `.subnav` é **navegação**, não tabs) | Em casa, padrão APG (~80 linhas) | A sub-navegação passa a `<nav>` + `aria-current="page"`, e não `role=tablist`. |
| `SegmentedControl` | `Segmented` (`ui.tsx:34`), `ThemeSwitch` | Em casa (já é um `radiogroup`) | Falta navegação por setas (APG radio). |
| `Popover` / `Menu` / `Tooltip` | `title=""` em vários sítios | Atributo **`popover`** + **CSS anchor positioning** (Chrome 125+ [citado]) | 0 kB. Menu: padrão APG com setas, feito em casa. |
| `Field`, `Input`, `Select` | `Field` (`ui.tsx:24`), estilos globais de input | Em casa | `aria-describedby` para dica e erro. Estado `aria-invalid`. |
| `NumberField` / `MoneyField` | `inputMode="decimal"` disperso (`Reconciliation.tsx:65`, `SettingsMore.tsx:150`) | Em casa: *parse* pt-PT com `Intl.NumberFormat().formatToParts` (separador decimal), sem *steppers* | Alternativa: React Aria NumberField (+20,9 kB br [verificado]), mas com a violação de CSP da §3.6. |
| `MoneyDisplay` (com mudança animada) | `fmt.eur(...)` em texto (`api.ts:470`) | Em casa + `useCountUp` | Ver §3.3: `aria-hidden` no animado, valor final para AT, `tabular-nums`, sinal com símbolo **e** cor (não só cor, WCAG 1.4.1). |
| `DataGridCell` / `DataGrid` | `.matrix .cell-btn` (`index.css:263`), tabelas `acc-grid`, `slips` | Em casa. Manter `<table>` semântica + células-botão. *Roving tabindex* com setas é um passo seguinte. | A densidade deve ser um token (`--grid-row-height` compacta/confortável). |
| `Skeleton` | — (hoje `QueryState` mostra texto) | Em casa, CSS | `aria-hidden` + `aria-busy` no contentor. Sem shimmer com movimento reduzido. |
| `EmptyState` | `.empty` (`index.css:249`) | Em casa | Título, explicação e ação primária (textos de `docs/design/mensagens.md`). |
| `Notice` / `Banner` | `.notice`, `.alerts-banner`, `.ok-notice` | Em casa | Ícone e texto, nunca só cor. |
| `Badge` | `.badge`, `.adj-badge`, `.section-tag` | Em casa | Contraste 4,5:1 do texto sobre o fundo tingido, nos dois temas (teste da §2.5). |
| `StorageStatus` | — (novo, FE-2) | Em casa | Estados da máquina de pastas do FE-2 (sem pasta / precisa de permissão / pronto / perdido / bloqueado noutra aba…). `role=status`. Cada estado com ícone, texto e ação. |
| `ChartFrame` (+ `ChartDefs`, `ChartTooltip`, `ChartLegend`) | `charts.tsx` (tema por props, padrões duplicados) | Em casa, sobre Recharts | Título, descrição e **tabela alternativa** (FE-7 "chart tables"). Tema via CSS (§2.3). Animação via `useMotionOK`. **É também o ponto de *lazy loading* do Recharts (FE-3).** |
| `Stack` / `Cluster` (layout) | `style={{display:'flex', gap…}}` (§1.3) | Em casa, 2 componentes de ~15 linhas | Elimina a maioria dos estilos inline de espaçamento. |
| `Icon` | `Brand.tsx:32` | Em casa (§5.2) | `aria-hidden` por omissão. Rótulo obrigatório quando é o único conteúdo. |

### 4.2 Fazer em casa ou usar uma biblioteca headless

Medido para Dialog + Tabs (delta sobre a base) e testado em Chrome com CSP estrita [verificado, §9]:

| | brotli | Violações CSP | Diálogo: foco dentro / Esc / foco devolvido / fundo inerte |
|---|---|---|---|
| **Nativo (`<dialog>` + CSS)** | 0 | 0 | ✅ / ✅ / ✅ / ✅ (inércia nativa do *top layer*) |
| Radix (`react-dialog` 1.3 + `react-tabs` 1.2) | +15,7 kB (só Dialog: +11,7) | **1 ao abrir o diálogo** (o *scroll-lock* injeta `<style>`) | ✅ / ✅ / ✅ / ✅ |
| Base UI (`@base-ui/react` 1.9, Dialog + Tabs) | +21,8 kB | 0 | ✅ / ✅ / ✅ / ✅ |
| React Aria Components 1.23 (Dialog + Tabs) | +34,6 kB | **1 ao carregar** | ✅ / ✅ / ✅ / ✅ |

Nota sobre as violações: a origem do `<style>` do Radix (bloqueio de scroll) e do React Aria é **inferida** pela altura em que aparecem e pelas ocorrências de `createElement("style")` nos bundles. Não segui o código até à linha. O efeito prático provável é que esse comportamento falhe em silêncio (por exemplo, o scroll do fundo não fica bloqueado). Mesmo que seja inofensivo, **gera relatórios de violação**, e o critério do FE-5 é "zero violações".

**Recomendação:**
- **Fazer em casa sobre a plataforma** os primitivos da §4.1. Com Chrome/Edge para desktop como alvo, `<dialog>`, `popover`, anchor positioning, `:has()`, `@starting-style` e `light-dark()` estão todos disponíveis. O que sobra (Tabs, Menu e Segmented com setas) são padrões APG pequenos e bem documentados.
- **Base UI como reserva**, por componente e em *lazy*, só para widgets realmente complexos que a direção venha a exigir: combobox com pesquisa, *date picker*, *slider* de intervalo. É o único headless testado sem violações de CSP e com a11y completa no diálogo.
- **Evitar Radix Dialog e React Aria por omissão**, pela CSP. O React Aria tem a melhor internacionalização (NumberField, datas). Se um dia for preciso, mede-se de novo e trata-se a violação.
- Custo estimado dos primitivos em casa: §6.4.

---

## 5. Ícones e fontes

### 5.1 Fontes

- **Estado atual:** nenhuma fonte é carregada (§1.7).
- **Recomendação** (a família concreta é do designer):
  - **Woff2 variável alojado por nós** em `src/assets/fonts/`, importado via `@font-face` em `base.css`. O Vite dá-lhe hash no nome e o CDN pode servi-lo com cache imutável.
  - **Subset pt-PT** com `pyftsubset` (fonttools, só como ferramenta de build, offline, e o resultado vai para o repositório). Medição com Inter (latin, variável) [verificado]:
    - ficheiro latin completo do fontsource: **48,4 kB**;
    - subset (ASCII, Latin-1, `€ − – — … " " ' ' • → ↑ ↓`; features `kern, liga, calt, tnum, case`): **35,4 kB**;
    - subset + eixo de peso limitado a 400-700 (`fonttools varLib.instancer`): **25,5 kB**.
    - O Latin-1 cobre todos os diacríticos do português (á à â ã ç é ê í ó ô õ ú). `★` e `◎` (`charts.tsx:50` e `:321`) ficam de fora: passam a ícones SVG, ou entram explicitamente no subset.
    - O ficheiro latin do fontsource **não traz `cv11`** (features: `calt, ccmp, dnom, frac, locl, numr, pnum, tnum`) [verificado]. Se a direção depender de *stylistic sets*, o subset tem de partir do ficheiro original da fonte.
  - **Exigência para uma app financeira: a fonte tem de ter `tnum`** (algarismos tabulares). É um critério de seleção a passar ao designer.
  - **`font-display: swap` + fallback ajustado às métricas** (`@font-face { font-family: 'X Fallback'; src: local('Arial'); size-adjust: …; ascent-override: …; }`) para evitar o salto de layout (CLS) quando a fonte chega. Alternativa: `font-display: optional`, sem salto, mas na primeira visita pode ficar a fonte do sistema. Recomendo `swap` + fallback ajustado.
  - **Pré-carregar um só ficheiro** (o do texto corrido): `<link rel="preload" as="font" type="font/woff2" crossorigin href="…">`. Uma segunda família de títulos não se pré-carrega. O Vite não injeta pré-carregamento de fontes sozinho. A forma simples é pôr a fonte em `public/fonts/` com o nome versionado à mão (`inter-pt-v1.woff2`), ou usar um plugin de 10 linhas no `transformIndexHtml`.
  - No contexto do ADR-002 (cerca de 10 MB de Pyodide), 25-35 kB de fonte são irrelevantes no total, mas estão no **caminho crítico do splash**. Por isso só um ficheiro é pré-carregado e o subset é obrigatório.
  - CSP: `font-src 'self'`. Nenhum Google Fonts.

### 5.2 Ícones

- **Estado atual:** 11 ícones como strings de `path` em `Brand.tsx:17-28` + 3 em `theme.tsx:3-7`, renderizados inline com `stroke="currentColor"`. É uma boa abordagem: zero dependências, herdam a cor e são compatíveis com a CSP.
- **Recomendação: componentes SVG inline**, um por ícone, gerados a partir dos SVG do set que o designer escolher.
  - Se for um set conhecido (Lucide, Phosphor, Tabler…), importa-se ícone a ícone: **10 ícones Lucide = +1,9 kB br** [verificado]. Com ~40 ícones fica em ≤ 8 kB br [extrapolação]. Alternativa sem dependência: copiar os SVG (licenças ISC/MIT, a confirmar por set) para `src/icons/*.tsx` com um script.
  - **Sprite externo** (`<svg><use href="/icons.svg#x">`): é compatível com a CSP e fica em cache, mas obriga a um pedido extra, a CSS para cores múltiplas e a *preload* para não piscar. Só compensa com centenas de ícones. **Não recomendo.**
  - Fontes de ícones: rejeitadas (a11y fraca, anti-aliasing, sem tree-shaking).
  - API: `<Icon name="…" size={16|20|24} />` tipada, `aria-hidden` por omissão, `strokeWidth` vindo de token (`--icon-stroke`) para combinar com o peso da fonte.
- Apagar `public/icons.svg` (resto do template, §1.7).

---

## 6. Plano de migração

### 6.1 Princípios

- **Cada passo vai para produção sozinho e nunca parte a app.** O CSS antigo fica em `@layer legacy` até ao fim, e os primitivos novos vencem pela camada, não pela especificidade.
- **Re-skin primeiro, re-estrutura depois.** Os *aliases* dos tokens antigos para os novos dão uma mudança visual global logo no M1, sem mexer em componentes. Assim o dono do produto vê a direção nova cedo.
- **Uma página por PR** no M4. Cada PR apaga o CSS legado que deixou de ser usado.
- **Sem trabalho em duplicado com o FE-x:** o `<dialog>`, a fila de toasts e o `useConfirm` do FE-7 **são** primitivos do M2. O `ChartFrame` **é** o isolamento do Recharts do FE-3. O script de tema externo **é** parte do FE-5.

### 6.2 Passos

| Passo | Quando | Conteúdo | Coordenação | Esforço (dias-pessoa, estimativa) |
|---|---|---|---|---|
| **M0: Fundação invisível** | **Já**, antes de a direção ser escolhida | `@layer` + `index.css` em `legacy`. Pipeline `tokens.json` → `tokens.css`/`tokens.ts` (com os valores atuais, para não haver mudança visual). `light-dark()` + script de arranque externo (tema + `data-motion`). `useMotionOK`. Regra global de movimento reduzido, que já corrige o *spinner*. `check-styles.mjs`. **Playwright com screenshots** (claro, escuro, movimento reduzido) e **axe** em 3-4 páginas com dados inventados. Teste com CSP estrita no `vite preview`. Apagar `icons.svg` e corrigir `--text` (`index.css:579`). | Absorve a parte de Playwright do **FE-4** e o "externalizar o script do tema" do **FE-5**. Independente do FE-1. | 3-4 |
| **M1: Re-skin por aliases** | Logo que haja `tokens-proposta.md` final | Valores do designer em `tokens.json`. Os tokens antigos passam a *aliases* dos novos (`--surface-1: var(--color-surface-raised)`…), e a app inteira muda de pele sem tocar em `.tsx`. Fonte nova alojada por nós e com subset. Testes de paridade e de contraste. *Baselines* novas, revistas pelo designer. | Precisa da decisão de direção. | 2-3 |
| **M2: Primitivos** | Depois do M1. Pode começar em paralelo com o M1 para os primitivos sem estética (Dialog, Toast, Field). | §4.1, com testes Vitest + Testing Library (comportamento, teclado, movimento reduzido) e uma **galeria de desenvolvimento** (rota *lazy* `/__galeria`, fora do build de produção por `import.meta.env.DEV`) com cada primitivo em claro, escuro e movimento reduzido, fotografada pelo Playwright. Sem Storybook: menos uma ferramenta, e a galeria corre com os mesmos providers da app. | **Funde-se com o FE-7** (`<dialog>`, `useConfirm` substitui os 11 `confirm`, fila de toasts). | 7-10 |
| **M3: Shell e transições** | Depois do M2, **junto com o FE-3** | Sidebar, cabeçalho de página, sub-navegação como `<nav>`, `ViewTransition` nas mudanças de página, `ChartFrame` + Recharts em chunk *lazy*, `Skeleton` no `QueryState`. | O FE-3 introduz `lazy()` por rota e o isolamento do Recharts. As transições de página dependem desse `Suspense`. **Fazer os dois no mesmo ciclo** evita escrever o shell duas vezes. | 3-4 (além do FE-3) |
| **M4: Páginas, uma a uma** | Depois do M3 | Ordem sugerida, por valor e risco: **Painel** (montra da direção, KPIs com `MoneyDisplay`) → **Despesas** (matriz, FLIP, o mais denso) → **Receitas/Recibos** → **Contas** → **Planear › Objetivos** → **Análise** → **Importar extrato** (página de detalhe) → **Definições** → **IRS** → **Workspaces** (2026-12-16, [barra-topo.md](barra-topo.md): Objetivos passa para Planear, o Extrato passa a página de detalhe fora da barra, aberta a partir das Despesas, das Receitas e da Visão geral e os Workspaces vão para o popover do indicador; a barra e as rotas entram antes do M4). Em cada PR: trocar classes por primitivos, remover `style={{}}`, apagar o CSS legado morto e atualizar as *baselines*. | O FE-1 (transport seam) toca nas mesmas páginas só nos *imports* de `api`. Fazer o FE-1 **antes** do M4 evita *rebases* dolorosos. | 1-3 por página, cerca de 12-18 no total |
| **M5: Limpeza** | No fim | Remover `@layer legacy` e o `index.css` antigo. Endurecer `check-styles.mjs` (zero exceções). Remover os *aliases* antigos dos tokens. | | 1 |

**Total: cerca de 28-40 dias-pessoa**, ou seja, 25-37 sem contar a parte do FE-3. É uma estimativa com ±30% de incerteza: depende muito da complexidade da direção escolhida (por exemplo, gráficos muito personalizados ou ilustração).

**Ordem global sugerida:** M0 ∥ FE-1 → (escolha da direção) → M1 → M2 + FE-7 → M3 + FE-3 → M4 → M5 + FE-5 (CSP estrita final). O FE-2 (`StorageStatus`) usa os primitivos do M2, por isso convém que estes existam antes da UI do FE-2.

### 6.3 Verificação

- **Regressão visual (Playwright `toHaveScreenshot`):**
  - matriz por página: `{claro, escuro} × {movimento completo com animações desativadas, movimento reduzido}` a 1280×800, e um subconjunto a 768×1024;
  - determinismo: **fonte alojada por nós** (sem isto não há *baselines* estáveis, §1.7), dados inventados via `FakeTransport` (FE-4) ou fixtures, `animations: 'disabled'`, data fixa (`page.clock`), *baselines* geradas **só em CI/Docker Linux**;
  - no M1 e no M4, cada diff visual é revisto pelo designer. Fora disso, um diff inesperado faz falhar o PR.
- **Acessibilidade:** `@axe-core/playwright` (dev-dependency) em cada página × tema, com o critério do FE-7 (**0 serious/critical**). Testes de teclado no Testing Library para cada primitivo. Contraste automático pelo teste de tokens (§2.5). O axe não apanha contraste de elementos não textuais em SVG, e esse fica coberto pelo teste de tokens.
- **Movimento:** no contexto `reducedMotion: 'reduce'`, verificar que `document.getAnimations()` não contém animações com transform e duração > 150 ms após uma navegação. Isto inclui as animações dos pseudo-elementos `::view-transition-*`, que aparecem em `getAnimations()` [hipótese a confirmar no M0]. Unitários: `useMotionOK` com `matchMedia` simulado. `useCountUp` mostra o valor final logo quando o movimento está reduzido.
- **CSP:** teste Playwright sobre `vite preview` com a política alvo (em cabeçalho, não em `<meta>`) e um ouvinte de `securitypolicyviolation`. Critério: 0 violações. O mesmo esquema já correu nesta análise (§9).
- **Desempenho:** LoAF = 0 frames > 50 ms em 3 cenários (navegação, abertura de diálogo, FLIP na matriz). Orçamento de bundle no CI do FE-3.

### 6.4 Esforço dos primitivos (incluído no M2)

Button e IconButton 0,5 · Card 0,5 · Dialog e useConfirm 1 · Toast e fila 1 · Field, Input e Select 0,5 · NumberField pt-PT 1 · MoneyDisplay e useCountUp 0,5 · Skeleton e EmptyState 0,5 · Badge e Notice 0,5 · SegmentedControl e Tabs 0,5 · Popover e Tooltip 0,5 · ChartFrame (tema, defs, tabela alternativa) 1,5 · Stack e Icon 0,5 · Galeria e baselines 1. **Cerca de 10 dias.**

---

## 7. Riscos e perguntas em aberto

### Para o designer

1. **Requisitos de movimento que forcem uma biblioteca.** Se o `movimento.md` pedir gestos ou arrasto com física, *springs* em layout partilhado, Lottie ou 3D, o custo e a CSP mudam. Lottie (`lottie-web`) e semelhantes merecem análise própria antes de serem aceites. **Pergunta:** que padrões são indispensáveis e quais são "seria bom"?
2. **Contagens de valores.** Animar dinheiro pode parecer instável numa app financeira. Proposta: só depois de uma ação do utilizador ou de uma mudança de período, nunca no primeiro carregamento nem em *refetch*. Concorda?
3. **Densidade da matriz de despesas.** Uma direção arejada choca com 12+ colunas a 768 px. É preciso um token de densidade (compacta/confortável) e um desenho específico para a matriz.
4. **Cores do utilizador.** As cores personalizadas por categoria e pessoa (`colors.tsx`) continuam a existir. A paleta de séries nova tem de funcionar como **valor por omissão** em claro e escuro, e é preciso decidir o que acontece quando a cor escolhida falha contraste num dos temas: aviso, ajuste automático ou nada.
5. **Formato de `tokens-proposta.md`.** Pedir uma tabela (ou bloco JSON) com nome canónico, valor claro e valor escuro, para o teste de paridade ser automático.
6. **Fonte:** tem de ter `tnum` e licença que permita alojar e criar subsets. Pesos necessários (idealmente 400-700) e se há uma segunda família para títulos (mais ~25-35 kB sem pré-carregamento).
7. **Preferência de movimento na app** (Sistema / Reduzir / Completo) em Definições: concorda com a existência e com a localização?

### Para o dono do produto

8. **Ordem relativa ao FE-1/FE-3:** a recomendação é M0 já, e o M4 só depois do FE-1, para não fazer *rebase* de todas as páginas. Se o redesign for prioritário em relação ao FE-1, o custo é um *merge* mais doloroso no FE-1 (estimativa: +1-2 dias).
9. **Orçamento de bundle:** confirmar que o JS de movimento fica em ≤ 5 kB br no chunk inicial. Isso exclui `motion/react` por omissão.

### Riscos técnicos

| Risco | Probabilidade | Impacto | Mitigação |
|---|---|---|---|
| As VT bloqueiam a interação durante a animação | Média | INP pior | ≤ 250 ms. Medir o INP no M3. Desligar para navegação por teclado rápida, se necessário. |
| VT com muitos elementos nomeados tornam-se pesadas | Média | Jank | Limite de ~50 itens por VT [hipótese]. WAAPI-FLIP nas grelhas. Medir com LoAF. |
| Respostas grandes do worker fazem jank durante as animações | Média | Frames perdidos | `startTransition` para os setState derivados. Animar depois dos dados. Medir no FE-1. |
| A animação do Recharts (JS) compete com o React | Baixa | Jank | Só na primeira montagem, ≤ 400 ms, desligada com movimento reduzido. |
| As *baselines* visuais ficam instáveis | Alta sem fonte própria | Testes inúteis | Fonte alojada por nós no M0/M1. *Baselines* só em CI Linux. `animations: 'disabled'`. |
| A camada `legacy` esconde conflitos até ao M5 | Média | Surpresas no fim | Apagar CSS morto em cada PR do M4. Contar regras legadas no CI (deve descer). |
| `light-dark()` e `@starting-style` em Firefox/Safari (modo limitado, P1-8) | Média | Tema e animação degradados | Fallback: `light-dark()` precisa de Firefox 120+ / Safari 17.5+ [citado: MDN]. Se for preciso suportar mais, gerar também blocos `[data-theme]` clássicos (o gerador da §2.5 faz os dois). |
| As estimativas de esforço | — | — | São estimativas, a rever depois da direção escolhida e do primeiro primitivo feito. |

---

## 8. O que pedir aos documentos do designer (checklist de integração)

- [ ] `tokens-proposta.md`: nomes canónicos e valores claro/escuro para cor (incluindo foco, séries de gráfico e grelha), tipografia, espaço, raio, elevação (cor da sombra por tema), movimento (durações, *easings*, distâncias), z-index e densidade.
- [ ] `movimento.md`: para cada padrão, o gatilho, a duração e o *easing* (como token) e **o equivalente em movimento reduzido**.
- [ ] Estados de cada primitivo: hover, foco visível, ativo, desativado, a carregar, erro, vazio, sem permissão (FE-6).
- [ ] Ícones: set e licença.
- [ ] Fonte: família, licença, pesos, `tnum`.
- [ ] Layout a 768 px e a 1280+ px, sobretudo da matriz de despesas.

---

## 9. Evidência do spike (descartável, fora do repositório)

Tudo foi feito em `/private/tmp/claude-501/s/886539388050/scratchpad/` (`fe-spike/`, `fe-dist/`, `ftvenv/`). **Nada foi alterado em `frontend/src` nem no repositório** (`git status` limpo).

- **Bundle atual** (após o commit `b11b66e`): `vite build --outDir <scratchpad>` → 1 chunk JS de 992.758 B min / 275.812 B gzip / 228.897 B brotli. CSS: 37.584 B / 7.984 B gzip.
- **Custo das bibliotecas:** entradas mínimas compiladas com Vite 8 + `@vitejs/plugin-react` e comparadas com uma base React 19.3.1 (219.098 B min). Versões: motion 15.0.2, @radix-ui/react-dialog 1.3.4, @radix-ui/react-tabs 1.2.4, react-aria-components 1.23.0, @base-ui/react 1.9.0, lucide-react 1.92.0. Os resultados estão na §3.1 e na §4.2. São medições de um *import* mínimo representativo. O uso real adiciona código próprio, mas a ordem de grandeza mantém-se.
- **CSP e View Transitions:** página compilada servida em `localhost`, com a CSP `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; require-trusted-types-for 'script'; trusted-types 'none'` (via `<meta>`), e testada com **Chrome 159 headless** (playwright-core + o Chrome instalado) nos contextos `reducedMotion: no-preference` e `reduce`:
  - `setState` normal → 0 chamadas a `document.startViewTransition`. `startTransition` + `<ViewTransition>` → **1 chamada**, e a transição terminou (`finished` resolvido). O conteúdo mudou como esperado.
  - Com `reduce`, o React **também** chamou `startViewTransition`, e a neutralização ficou a cargo do CSS (o token `--dur` resolvido para `0s` confirma que a media query se aplica).
  - WAAPI, `motion/mini` e `m.div` + `AnimatePresence` concluíram sem violações. `AnimatePresence mode="popLayout"` → 1 violação `style-src-elem`.
  - Radix Dialog: abre, foca dentro, fecha com Esc e devolve o foco, mas dá **1 violação** `style-src-elem` ao abrir.
  - React Aria Modal: comportamento completo, **1 violação** ao carregar a página. Base UI Dialog: comportamento completo, 0 violações. `<dialog>` nativo + `@starting-style`: foco dentro, Esc, foco devolvido, 0 violações.
- **Fontes:** `@fontsource-variable/inter` 5.3.2, `inter-latin-wght-normal.woff2` = 48.368 B. `pyftsubset` (fonttools) → 35.416 B. `varLib.instancer wght=400:700` + woff2 → 25.504 B. Lista de features do ficheiro lida com fontTools.
- **Recharts:** `isAnimationActive: 'auto'` e `usePrefersReducedMotion` lidos em `node_modules/recharts/es6`. Sem `<style>` injetado nem `eval`.

**Não verificado (hipóteses declaradas):** limite de ~50 itens por View Transition. Visibilidade dos pseudo-elementos de VT em `document.getAnimations()`. Impacto real no INP e LoAF na app (exige o M3). Custo de deserialização das respostas do worker (exige o FE-1). Origem exata, linha a linha, dos `<style>` do Radix e do React Aria. Suporte de `closedby` e anchor positioning nas versões exatas de Edge a suportar (citado da documentação, não testado).
