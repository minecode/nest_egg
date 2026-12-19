# Planear › Autonomia: fundo de emergência (#182)

> Para: dono (decisões), frontend, backend, copywriter. Estado: **decidido pelo dono, 2026-12-18**. Não mexe em `frontend/src`.
> Maqueta: [fundo-emergencia.html](fundo-emergencia.html), autónoma (tokens e letra embutidos, sem rede).
> - Tem botões para claro/escuro e para as janelas 1280 × 650 e 1920 × 960; `?g=pagina|estados|sem-fundo|dialogo|visao-geral` mostra só um grupo.
> - Fonte: `src/fundo-emergencia.src.html`; gera-se com `python3 src/build_cartao.py`.
>
> Base: a ADR-0006 (as decisões do dono 5, 6 e 8–12 prevalecem), a issue #182, a página da #181 (`AutonomyPage.tsx`, ramo `181-crisis-view-forecast`), `painel.md` §3, `voz.md` §5, `glossario.md`, e os primitivos `Dialog`, `Segmented`, `Select`, `NumberField` e `useConfirm`.
> **Só valores sintéticos.**

> **Decisões do dono (2026-12-18)**: prevalecem sobre o resto deste documento.
> 1. A coluna da esquerda da página Autonomia tem três cartões de 2 linhas: o total, o fundo e o gráfico. Em compacto, o gráfico passa a uma linha simples com os dois extremos em palavras. Sim.
> 2. A nota «Conta com a venda dos investimentos pelo valor de hoje.» passa para o rodapé de «Quanto dura cada origem». Sim.
> 3. Os botões chamam-se «Definir fundo de emergência» e «Editar fundo». Sim.
> 4. O ícone é um guarda-chuva novo (`umbrella`).
> 5. O cartão Autonomia da Visão geral não muda.
> 6. **Só a despesa prevista** (ADR-0006, decisão 13, 2026-12-18): o mês habitual deixa de ser plano B. Uma meta em meses sem despesa prevista fica «por calcular» (sem «nem meses anteriores» nos textos). Prevalece sobre §0, §2 e §7 onde falam do mês habitual.
> 7. **Revisão (2026-12-18):** a conta do fundo «em falta» cobre também uma conta que deixou de ser de poupança ou de investimento: «A conta «X» já não está disponível para o fundo.» Com a lista de contas em erro, um fundo numa conta mostra «Tentar novamente», nunca 0 €.

## 0. O que a ADR diz e o que prevalece
O corpo da ADR (Decisão 2) ainda diz que a base é o mês habitual e que os meses cobertos são `⌊saldo / mês habitual⌋`. As decisões do dono que estão no topo prevalecem:
- **Base da despesa (5 e 8):** é a `expenseBasis` (a despesa prevista do Sumário; sem ela, o mês habitual), a mesma do total da página. A meta em meses é **meses × base** e recalcula-se quando a base muda.
- **Meses cobertos (10):** com uma casa decimal nesta página («dá para 5,4 meses»), como as linhas de «Quanto dura cada origem».
- **Um só fundo, em `_app`** (6). Origens possíveis: o Disponível, uma conta de poupança ou de investimento, todas as poupanças ou todos os investimentos.
- **Lugar (12):** o fundo fica no lugar do gráfico, debaixo do total, e o gráfico desce na mesma coluna.

## 1. Disposição da página (decisão 12)
| Cartão | Antes (#181) | Agora |
|---|---|---|
| Se as receitas parassem hoje | 6 × 3, linhas 1–3 | **6 × 2, linhas 1–2** |
| Fundo de emergência | — | **6 × 2, linhas 3–4** |
| Nos últimos 12 meses | 6 × 3, linhas 4–6 | **6 × 2, linhas 5–6** |
| Quanto dura cada origem | 6 × 6, à direita | igual |

A 1280 × 650 cada cartão de 2 linhas tem 148 px (corpo com cerca de 72 px). O que cede em compacto (§3.3):
- **Total:** ficam o número, «até {mês} de {ano}», «entre X e Y meses» e «Ao ritmo de X € por mês (despesa prevista).».
  - Cedem «, conforme as despesas variam» e «, com o Disponível, as poupanças e os investimentos».
  - «Conta com a venda dos investimentos pelo valor de hoje.» passa para o rodapé de «Quanto dura cada origem», ao lado de «Cada origem conta sozinha…», porque vale para os dois cartões. Isto é uma mudança à #181.
- **Nos últimos 12 meses:** com menos de 120 px de gráfico, passa a uma linha simples sem eixos e aos dois extremos em palavras, «De 41,2 meses em dez 2025 para 58,1 meses hoje.». A tabela continua no botão do cabeçalho.
  - A partir da densidade normal, volta o gráfico com eixos e a nota «Com o dinheiro de cada mês, ao ritmo de hoje.».
- **Quanto dura cada origem:** a linha onde está o fundo leva uma etiqueta «fundo» (ícone + texto, sobre `--color-primary-soft`, 14,95 / 12,17), para os dois cartões se lerem juntos.

## 2. O cartão «Fundo de emergência»
**Ação no cabeçalho:** «Editar fundo» (ícone `edit`) em todos os estados com fundo; sem fundo, o lugar fica vazio e o botão está no corpo. Sem contagem a partir de 0.

**Anatomia** (3 linhas fixas; nada muda de lugar entre estados):
1. o valor de hoje na origem (`num--kpi`), «de {meta}» (em meses: «de 4 683,30 € · 6 meses de despesa»), e à direita o estado em palavras: «46 % da meta» ou ✓ «Meta atingida»;
2. a barra de progresso: preenchimento `--color-primary` sobre `--color-surface-sunken` (6,37 / 6,59), com `role="img"` e nome «{X} de uma meta de {Y}, {p} %»;
3. «Faltam **{X}** · dá para **{N meses}** · na Conta Poupança» (com a meta atingida, sai «Faltam»).

**Estados:**
| Estado | Linha 1 | Linha 2 | Linha 3 |
|---|---|---|---|
| Sem fundo | ícone (círculo de 48 px) + «Ainda não tens um fundo de emergência.» (+ «Escolhe quanto queres ter de parte e onde está.» a partir da densidade normal) | — | botão principal «Definir fundo de emergência» |
| Abaixo da meta | 4 200,00 € de 9 000,00 € · 46 % da meta | barra a 46 % | Faltam 4 800,00 € · dá para 5,4 meses · na Conta Poupança |
| Meta atingida | 18 300,00 € de 4 683,30 € · 6 meses de despesa · ✓ Meta atingida | barra cheia | dá para 23,4 meses · em todas as poupanças |
| Meta em meses sem base | 4 200,00 € na Conta Poupança · meta de 6 meses de despesa | barra tracejada, vazia | ⓘ «Ainda não há despesa prevista nem meses anteriores para calcular a meta.» |
| A conta já não existe | ⚠ «A conta «{nome}» já não existe.» | barra tracejada, vazia | «Escolhe outra para voltar a acompanhar a meta.» + botão secundário «Escolher onde está» (abre o diálogo com o foco no campo da origem e o erro visível) |

**Regras:**
- **Percentagem:** arredonda para baixo, para nunca dizer 100 % sem ter chegado. «Meta atingida» quando o que falta é ≤ 0,005 €.
- **Origem com saldo negativo:** conta como 0 € («dá para 0 meses»), como na vista de crise.
- **Contas não ativas** (`Accounts.enabled` falso): só há Disponível, todas as poupanças e todos os investimentos, que são os totais do Sumário.
- **Nunca só cor:** o estado está sempre em palavras e o aviso tem ícone. Barra tracejada: 3,91 / 3,66.
- **O fundo é uma lente:** não se desconta do total, das origens nem do património (ADR).

**Ícone:** proponho um ícone novo, `umbrella` (guarda-chuva, «para imprevistos»), em `icons.ts`, com a mesma grelha de 24 px e o traço de 2. É uma mudança ao design system; a alternativa sem ícone novo é o `contas`.

## 3. Diálogo «Definir / Editar fundo de emergência»
`Dialog` dos primitivos, tamanho `md` (40em; a maqueta usa 35em, o que só dá mais folga), com **altura fixa de 528 px**: cabe a 650 px de altura e nada salta ao trocar de tipo de meta.
- **Título e descrição:** «Definir fundo de emergência» ou «Editar fundo de emergência». Descrição: «Uma reserva para imprevistos. O dinheiro fica onde está: a app só acompanha a meta.»
- **Meta:** `Segmented`, com «Meses de despesa» (por omissão) e «Valor».
- **Valor:**
  - Em meses: `NumberField` inteiro de 1 a 60 (o `_clean` do backend), com o sufixo «meses». Dica: «6 × 780,55 € (despesa prevista) = **4 683,30 €**. A meta acompanha a despesa prevista.»
  - Em valor: `NumberField` com duas casas e o sufixo «€». Dica: «Dá para 11,5 meses ao ritmo de 780,55 € por mês (despesa prevista).»
  - A dica reserva duas linhas.
  - Sem base: «Ainda não há despesa prevista nem meses anteriores. A meta em meses fica por calcular.» (pode-se guardar na mesma).
- **Onde está o fundo:** um `Select` nativo com `optgroup`, ordem e grupos:
  - «Conta principal»: Disponível;
  - «Todas as contas de um tipo»: Todas as poupanças, Todos os investimentos;
  - «Poupanças»: as contas, por nome;
  - «Investimentos»: as contas, por nome.

  Cada opção diz o valor de hoje, e a dica por baixo repete-o («Hoje: 4 200,00 €»).
- **Origem em falta:** o campo abre vazio («Escolhe uma conta») e mostra o erro «A conta «{nome}» já não existe. Escolhe outra.» no lugar da dica, com ícone e contorno de 2 px na cor negativa (5,58 / 7,37).
- **Rodapé:**
  - à esquerda, «Remover fundo» (só ao editar, botão de perigo com contorno);
  - à direita, «Cancelar» e «Guardar fundo».
  - O botão principal repete o objeto, como pede a `voz.md`.
- **Remover:** `useConfirm({ title: 'Remover o fundo de emergência?', body: 'O dinheiro fica onde está. Só deixas de acompanhar a meta. Podes desfazer logo a seguir.', confirmLabel: 'Remover fundo', tone: 'danger' })`. Nunca `confirm()`.
- **Depois de guardar ou remover** (um commit, um Desfazer):
  - toast «Fundo de emergência guardado.» ou «Fundo de emergência removido.» com **Desfazer**;
  - o foco volta a «Editar fundo» ou, se o fundo foi removido, a «Definir fundo de emergência».
- **Teclado:** `data-autofocus` no `Segmented`, ou no campo da origem quando ela está em falta; Esc fecha e Enter guarda.

## 4. Opcional: o cartão Autonomia da Visão geral
**Recomendação: não mudar por agora.** O cartão já está cheio em compacto (intervalo, gráfico do intervalo e base), e «Ver autonomia» leva à página.

Se o dono quiser, o mínimo é uma linha, só quando há fundo e ainda não chegou à meta, «Fundo de emergência: 47 % da meta», e só a partir da densidade normal (cede em compacto). Está na maqueta (grupo 5).

## 5. Verificação feita
Script Playwright (`e2e/node_modules`) sobre a maqueta, nos dois temas e nos dois tamanhos:
- nada transborda de nenhum cartão (incluindo os seis estados do fundo e os valores longos);
- não há pedidos de rede nem erros.

O diálogo tem altura fixa nas três variantes.

**Por validar:** o componente real com o teclado e o leitor de ecrã, e se a linha simples do gráfico em compacto chega ao dono (alternativa: esconder o cartão do gráfico abaixo de 760 px de altura, o que mexe com a grelha).

## 6. Decisões do dono
1. **Disposição:** total, fundo e gráfico com 2 linhas cada; em compacto, o gráfico passa a uma linha simples com os dois extremos em palavras.
2. «Conta com a venda dos investimentos pelo valor de hoje.» passa para o rodapé de «Quanto dura cada origem».
3. **Etiquetas:** «Definir fundo de emergência» para criar (proposto em vez de «Criar»: o fundo não cria dinheiro, define uma meta) e «Editar fundo» para editar.
4. **Ícone novo `umbrella`**, ou usar o `contas`.
5. **Cartão Autonomia da Visão geral:** sem mudança (recomendado) ou a linha «Fundo de emergência: X % da meta».

## 7. Textos novos (para o copywriter)
| Onde | Texto |
|---|---|
| Título do cartão | «Fundo de emergência» |
| Vazio | «Ainda não tens um fundo de emergência.» · «Escolhe quanto queres ter de parte e onde está.» · botão «Definir fundo de emergência» |
| Cabeçalho | «Editar fundo» |
| Progresso | «{X} de {Y}» · «{X} de {Y} · {N} meses de despesa» · «{p} % da meta» · «Meta atingida» |
| Linha de baixo | «Faltam {X}» · «dá para {N meses}» · «na {conta}» / «no Disponível» / «em todas as poupanças» / «em todos os investimentos» |
| Sem base | «{X} na {conta} · meta de {N} meses de despesa» · «Ainda não há despesa prevista nem meses anteriores para calcular a meta.» |
| Conta em falta | «A conta «{nome}» já não existe.» · «Escolhe outra para voltar a acompanhar a meta.» · botão «Escolher onde está» |
| Nome da barra | «{X} de uma meta de {Y}, {p} %» |
| Etiqueta na lista das origens | «fundo» |
| Gráfico em compacto | «De {N meses} em {mês ano} para {N meses} hoje.» |
| Diálogo | «Definir fundo de emergência» / «Editar fundo de emergência» · «Uma reserva para imprevistos. O dinheiro fica onde está: a app só acompanha a meta.» · «Meta» · «Meses de despesa» · «Valor» · «Valor da meta» · «meses» · «{N} × {base} (despesa prevista) = {X}. A meta acompanha a despesa prevista.» · «Dá para {N meses} ao ritmo de {base} por mês (despesa prevista).» · «Ainda não há despesa prevista nem meses anteriores. A meta em meses fica por calcular.» · «Onde está o fundo» · «Escolhe uma conta» · «Hoje: {X}» · grupos «Conta principal», «Todas as contas de um tipo», «Poupanças», «Investimentos» · «Todas as poupanças», «Todos os investimentos» · «A conta «{nome}» já não existe. Escolhe outra.» · «Remover fundo» · «Cancelar» · «Guardar fundo» |
| Confirmação | «Remover o fundo de emergência?» · «O dinheiro fica onde está. Só deixas de acompanhar a meta. Podes desfazer logo a seguir.» · «Remover fundo» |
| Toasts | «Fundo de emergência guardado.» · «Fundo de emergência removido.» (+ Desfazer) |
| Visão geral (opcional) | «Fundo de emergência: {p} % da meta» |

**Glossário:**
- «fundo de emergência» aparece hoje como termo a evitar para o nome da secção Autonomia. Proponho uma entrada própria: «Fundo de emergência: a reserva para imprevistos que escolhes acompanhar, com uma meta em valor ou em meses de despesa».
- «meta» (aceitável como sinónimo de objetivo) fica para a meta do fundo, para não se confundir com os Objetivos.
