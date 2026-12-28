# Frontend

Lido ao trabalhar em `frontend/`. As regras gerais (privacidade, invariantes, língua, design) estão no [CLAUDE.md da raiz](../CLAUDE.md).

Stack: React 19, Vite 8, TypeScript 7, TanStack Query, Recharts, oxlint, Vitest + Testing Library (jsdom). Node 22, como no CI e no Dockerfile.

## Comandos
- `npm run dev`: Vite na porta 5180 (`strictPort`). O `/api` segue para `API_PROXY_TARGET`, por omissão `http://127.0.0.1:8765`. Em contentores, `VITE_USE_POLLING=1`.
- `npm run lint` · `npm run build` (inclui `tsc -b`; é o único passo que verifica tipos) · `npm test`.
- `npm run tokens` regenera `src/styles/tokens.css` e `tokens.ts` a partir de `tokens.json`. O `npm run tokens:check` verifica se estão atualizados.
- Antes de dar uma alteração por fechada: lint, build e test, como no CI.

## Mapa de `src/`
- Os ecrãs estão em `src/*.tsx` (estrutura plana). A navegação é por hash: `routing.ts` (`PAGES`, `NAV`, `SUBS`, `TITLES`) e o `switch` em `Pages.tsx`.
- `api.ts` tem os tipos e o objeto `api` (`get`/`send`/`upload`/`download` sobre `getTransport()`). `transport/` tem `Transport`, `FetchTransport`, `WorkerTransport` e `EngineError`.
- `queryKeys.ts` define as chaves; as de dados de um workspace começam pelo id dele. `queryClient.ts` usa `retry: 0` de propósito (o motor é local) e `staleTime` de 30 s.
- `QueryState.tsx` trata os estados a carregar, erro com "Tentar novamente", vazio e dados. Há um `ErrorBoundary` na raiz e outro em cada página, e nunca mostram o texto do erro.
- `test/` tem `apiCalls.ts`, `fakeTransport.ts` e `setup.ts`. `styles/` tem os tokens, as layers e o movimento; lê o `styles/README.md`.

## Acrescentar uma chamada ou um ecrã
1. O tipo e a função vão para `api.ts`. Nunca `fetch`, `FormData` nem URLs nas páginas; os downloads chegam como Blob.
2. Junta a chamada a `src/test/apiCalls.ts` e atualiza o snapshot de paridade: `npx vitest run -u src/transport/parity.test.ts`. Revê o diff: só pode aparecer a chamada nova.
3. A chave vai para `queryKeys.ts`, a começar por `ws`.
4. Na página, `useQuery({ queryKey: qk.x(ws, …), queryFn: () => api.x(…) })`, renderizado através de `<QueryState>`.
5. Escritas: `useMutation`, depois `qc.invalidateQueries({ queryKey: qk.ws(ws) })`. Quando existir o gate `useCanWrite` (FE-6), passam por ele.
6. Página nova: acrescenta-a a `PAGES`, `NAV`, `SUBS` e `TITLES` em `routing.ts`, e o `case` em `Pages.tsx`.
7. Testes: `vi.spyOn(api, 'x')` com um `QueryClient` próprio (`retry: false`), sobre o que o utilizador vê (roles e texto). Dados sempre inventados.

## Regras
- Os erros decidem-se pelo `EngineError.code`, nunca pelo texto da mensagem.
- CSS:
  - tudo dentro de uma cascade layer (`reset, tokens, legacy, base, components, utilities`);
  - só tokens semânticos ou de componente: nada de `--p-*`, hex literais nem `style={{}}` novos;
  - não edites `tokens.css` nem `tokens.ts` à mão.
- Movimento: no JS, `useMotionOK()`; no CSS, `html[data-motion='reduced']` com `--motion-scale`. Anima só `transform`, `opacity` e `filter`.
- CSP estrita é o alvo (`fundacao-frontend.md` §3.6): sem script inline, sem `dangerouslySetInnerHTML`, sem `eval`. O arranque do tema e das animações fica em `public/boot/theme.js`.
- Acessibilidade: HTML semântico; nada de `div onClick` (usa `<button>` ou `<a>`); foco visível e gerido nos diálogos; `role="alert"`/`"status"` nos estados; números com `tabular-nums`.
- O dinheiro formata-se só com o formatador partilhado de `api.ts`, nunca à mão.

## Armadilhas
- Carregamento (FE-3): o JS inicial (entrada de `index.html` e os seus imports estáticos) tem de ficar abaixo de 300 kB minificados; o `scripts/bundle/check.mjs` corre no `build` e falha acima disso (com a lista dos maiores módulos) ou se o Recharts entrar no chunk inicial. Os ecrãs de entrada são um chunk à parte (`storage/EntryScreens.tsx`): num teste que os mostre, `beforeAll(loadEntryScreens)` (`test/entryScreens.tsx`). Páginas e diálogos entram com `lazyNamed` (`lazyPage.ts`); o Recharts só através de `ChartFrame` (`chartKit.ts`), nunca importado diretamente. Para valores de tokens no JS, usa `easings`/`spaces`/`durationMs` de `tokens.ts`, não `tokenValues` (é grande).
- Gráficos: cada um vai num `<ChartFrame title table>`, com uma tabela de dados alternativa (FE-7); as cores vêm de `CHART`/`hatch()` (`chartKit.ts`).
- `public/boot/theme.js` tem de aplicar as mesmas regras que `motion.ts` e `themePref.ts`; o `bootScript.test.ts` verifica-o.
- O `cssTarget` mínimo é o Chrome 123, por causa de `light-dark()`. Não o baixes.
- O CSS do MVP vive em `@layer legacy`, e qualquer regra sem layer ganha-lhe.
- O tema e as «Animações» são guardados por dispositivo (localStorage), nunca no livro.
- Redesign Aurora em curso (migração M0–M5): lê `docs/design/redesign/fundacao-frontend.md` antes de mexer em estilos ou em componentes base.
- Estado conhecido, ainda por resolver:
  - os primitivos de UI (M2) estão em `src/primitives/` (barrel `index.ts`) e na galeria de dev `/__galeria`; as páginas ainda usam sobretudo o CSS do MVP e passam aos primitivos no M4.
  - painel sem scroll (#197): as páginas principais passam para a grelha 12 × 6 de `DashGrid.tsx` (`DashGrid`, `DashCard`, `PagedList` paginada pela altura medida, `Meter`, `Sparkline`), com o CSS em `styles/dashboard.css` (uma classe por cartão para a posição). Até agora a Visão geral › Geral (`Overview.tsx`, números em `overviewData.ts`), a Visão geral › Ano (`Year.tsx`, números em `yearData.ts`), as Despesas (`Expenses.tsx` e `ExpenseCategories.tsx`, números em `expensesData.ts`; a paginação com cabeçalhos de grupo repetidos fica em `paging.ts`), as Receitas (`IncomeResumo.tsx`, `Payslips.tsx`, `Income.tsx`, números em `incomeData.ts`) e o Planear › Autonomia. As colunas das listas (`.dash-desp__cols`) medem-se em `ch`: o cabeçalho tem de ter a letra das linhas (tamanho e peso), senão desalinham. O `e2e/tests/no-scroll.spec.ts` verifica a matriz de janelas; acrescenta-lhe cada página que passar para a grelha.
- Diálogos: `Modal` (`ui.tsx`) usa o `<Dialog>` nativo dos primitivos. Para perguntar, `useConfirm()` (`primitives/confirmContext.ts`); o `nativeDialogs.test.ts` falha se voltar a aparecer `confirm()`, `alert()` ou `prompt()`. Num campo de um diálogo, usa `data-autofocus` (o `autoFocus` do React corre antes do `showModal`).
