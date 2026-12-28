# Assistente de início — P0-1 (#275)

> Para: frontend, motor, dono do produto e copywriter. Estado: **decidido pelo dono (2026-12-24)**, pronto para implementar (texto revisto pelo copywriter a 2026-12-24). Direção visual: **B — Aurora** ([../redesign/tokens-proposta.md](../redesign/tokens-proposta.md)).
> Protótipo: [assistente.html](assistente.html) (abrir no Chrome/Edge, sem servidor e sem rede; a barra preta muda de ecrã, estado, modo, largura, tema e animações e não faz parte do produto).
> Assenta em: [../ligar-pasta/ligar-pasta.md](../ligar-pasta/ligar-pasta.md) (ecrã 3a «Pasta vazia», §5 modo limitado L1, §7 indicador), [../redesign/barra-topo.md](../redesign/barra-topo.md) (linha «Assistente de início»), [../redesign/movimento.md](../redesign/movimento.md), [../voz.md](../voz.md), [../glossario.md](../glossario.md), [../mensagens.md](../mensagens.md), [../privacidade.md](../privacidade.md). Motor: `backend/app/blank_workbook.py` (`clean()`, `DEFAULT_GROUPS`, `ACCOUNT_TYPES`, limites) e `backend/app/worker_api.py` (`create`), PR #287.

> **Texto revisto pelo copywriter (2026-12-24).** O texto de interface deste documento e do protótipo é o final. As perguntas da §15 e as propostas da §16 foram decididas pelo dono a 2026-12-24 e já estão nos documentos canónicos ([../glossario.md](../glossario.md), [../mensagens.md](../mensagens.md), [../ligar-pasta/ligar-pasta.md](../ligar-pasta/ligar-pasta.md)). A lista do texto novo está na §14.

> **Decisões do dono do produto que este desenho segue (2026-12-23/24)**
> - A primeira versão pergunta: nome da casa (por omissão, o nome da pasta) e pessoas; ano e mês de início (por omissão, o mês atual); categorias de despesa base, editáveis (mudar o nome, acrescentar, remover e reordenar grupos e categorias); contas e o vencimento líquido de cada pessoa, ambos opcionais («podes preencher depois na app»).
> - Aurora e as primitivas existentes; teclado e foco visível em tudo; sem `confirm`/`alert`/`prompt` nativos; WCAG 2.2; nunca só a cor; respeitar «Animações».
> - Cobre o modo pasta (pasta vazia, 3a) e o modo limitado (L1 «Começar um ficheiro novo»).
> - As cópias de um ficheiro anterior, incluindo as versões desfeitas, passam para `backups/anteriores/` e nunca são apagadas (2026-12-24).
> - **2026-12-24, perguntas e propostas deste documento (§15, §16), todas como recomendado:** o Disponível de um ficheiro novo abre a 0,00 € e a nota do passo «Contas» explica-o (Q1; a #298 substituiu isto: o passo pergunta o saldo da conta principal e o Disponível começa nele, §4.5); tipo de conta por omissão «Conta poupança» (Q2); o 3a avisa quando a pasta só tem cópias de um ficheiro anterior, sem ação de repor (Q3); sem atalho «janeiro do ano seguinte» (Q4); sem toast ao entrar na app (Q5); «Recomeçar» sem pergunta, com «Respostas apagadas. [Desfazer]» (Q6); o motor envia `params.field` e `params.rule` e a app escolhe o texto no catálogo (P3); o nome da casa aparece no indicador da pasta (P5).

## 0. Factos em que assenta

| Facto (confirmado no código) | Consequência no desenho |
|---|---|
| O motor cria o ficheiro só no fim, de uma vez (`create`): esqueleto, recálculo, verificação e publicação atómica. Nunca por cima de um `data.xlsx` que exista (`conflict`). | **Nada é escrito antes do último passo.** Sair a meio não deixa nada na pasta. O assistente guarda as respostas só em memória. |
| `clean()` valida: casa; 1 a 6 pessoas, sem parênteses, nomes únicos; ano de 2000 ao ano atual + 1; mês 1–12; ≤ 30 grupos e ≤ 200 categorias, cada grupo com ≥ 1 categoria; nomes únicos entre grupos e categorias (sem contar maiúsculas, acentos e espaços); nomes reservados; nomes que não começam por `=` `+` `-` `@`; ≤ 60 caracteres; ≤ 100 contas, tipo ∈ «Investimento», «Conta poupança», «Conta à ordem»; vencimento ≥ 0; saldo pode ser negativo. | O assistente repete estas regras no navegador e mostra-as junto ao campo (§6). O erro do motor fica como rede de segurança. |
| Os erros voltam como `{code: validation | conflict | engine_crash, detail}`. O `detail` não diz qual é o campo. | Validação no cliente para quase tudo; para o resto, mensagem no passo «Rever» (§4.7). **Decidido (P3):** o motor passa a enviar `params.field` e `params.rule` (§12.3). |
| O motor devolve `previous_backups` (n cópias de um ficheiro anterior postas em `backups/anteriores/`). **Mas** `worker_api.create` devolve o resultado de `boot()` e perde esse número. | O ecrã final diz quando n > 0 (§4.9). **Falta passar o número até ao frontend** (§12, bloqueante para esse ecrã). |
| A pasta com só `backups/` (o `data.xlsx` foi apagado) conta como vazia: `folder_empty` com `other_files: false`. | É exatamente o caso em que n > 0. **Decidido (Q3):** o motor passa a contar essas cópias e o 3a avisa antes de criar (§4.0, §12.4). |
| Meses antes do mês de início: sem vencimento; todas as categorias a 0. Do mês de início em diante: o vencimento de cada pessoa (se o deu), por receber. | O passo «Primeiro mês» e o passo «Vencimentos» dizem-no por palavras (§4.3, §4.5). |
| O Disponível do ficheiro novo abre no saldo da conta principal (`opening_available`, #298; sem resposta, 0). O saldo de uma «Conta à ordem» conta em «Outras contas» (no Património), não no Disponível. Depois muda-se em Contas ou em Definições › Contas (#311). | O passo «Contas» pergunta-o à parte da lista, e a ajuda diz para não pôr a mesma conta nos dois sítios e que o valor se pode mudar depois (§4.5). |
| Os anos seguintes aparecem sozinhos (primeira escrita, `years.py`). Não há «Preparar 2027». | O assistente pergunta só o início; diz que os anos seguintes aparecem sozinhos. |
| `DEFAULT_GROUPS`: Casa (4), Transportes (3), Saúde (2), Lazer (3), Outras (4) = 5 grupos, 16 categorias. Vivem só no motor. | É a lista sugerida no passo «Despesas». O frontend precisa de a ler (§12). |
| O motor carrega em ~1,5 s com cache e ~5,6 MB na primeira visita (ligar-pasta §0). | O assistente não espera pelo motor: preenche-se enquanto carrega. Só «Criar ficheiro de dados» precisa dele. |
| Barra de topo durante o assistente: só a marca e o indicador (barra-topo.md §2). | Sem navegação, sem Definições. A saída é «Voltar» no primeiro passo ou «Escolher outra pasta» no indicador. |

## 1. Objetivo e critérios de sucesso

**Problema.** Quem chega sem um ficheiro de dados não consegue começar (P0-1, #48). Hoje a pasta vazia só aceita abrir um `.xlsx` que já exista.

**Objetivo.** Em poucos minutos, uma pessoa sem ficheiro sai com um ficheiro de dados com a sua casa, as suas categorias e (se quiser) vencimentos e contas, e sabe onde ele ficou.

**Critérios de sucesso** (hipóteses a validar nos testes de DW-3/DW-4, não há investigação feita):
- ≥ 4 em 5 pessoas de teste chegam à visão geral sem ajuda.
- Mediana ≤ 4 min para quem aceita as categorias sugeridas e salta os opcionais; ≤ 8 min para quem preenche tudo.
- ≥ 4 em 5 sabem dizer onde ficou o ficheiro (pasta) ou que o têm de descarregar (modo limitado).
- ≥ 4 em 5 conseguem, sem ajuda, mudar o nome a uma categoria, remover outra e mudar uma de grupo.
- 0 erros do motor por validação em testes (o cliente apanha tudo antes).

**Fora do âmbito da primeira versão:** objetivos, fundo de emergência, limite do Disponível, categorias extraordinárias, receitas além do vencimento, importar extrato, tema e animações (ficam nas Definições).

## 2. Mapa do fluxo

```
Modo pasta (Chrome/Edge)                               Modo limitado (Safari/Firefox)
Escolher pasta ─► pasta vazia (3a) ou «Usar esta       L0 ─► L1 «Abrir o ficheiro de dados»
pasta mesmo assim» (3c)                                       ├─ Abrir ficheiro de dados ─► (fluxo atual)
 ├─ Abrir ficheiro de dados ─► (fluxo atual, seed)            ├─ Começar do zero ─────────┐
 └─ Começar do zero ──────────────────────────────┐            └─ Ver os dados de exemplo     │
                                                  ▼                                           ▼
                 ┌──────────── Assistente (nada é escrito até «Criar») ────────────┐
                 │ 1 A casa ─► 2 Primeiro mês ─► 3 Despesas ─► 4 Vencimentos* ─►   │
                 │ 5 Contas* ─► 6 Rever ─► [Criar ficheiro de dados]               │
                 │ * opcional: «Continuar sem …» quando está vazio                 │
                 │ «Voltar» em cada passo; no passo 1 volta à entrada (3a ou L1),  │
                 │ e as respostas ficam em memória para retomar                    │
                 └───────────────────────────────┬─────────────────────────────────┘
                                                 ▼
                                   A criar… ──► erro? (§4.8) volta a «Rever», respostas intactas
                                                 ▼
                         Pronto (pasta)                Pronto (modo limitado)
                         [Começar a usar]              [Descarregar ficheiro] · Continuar sem descarregar
                                                 ▼
                                   Visão geral, indicador «Guardado agora mesmo»
                                   (ou «Modo limitado · …»), navegação completa
```

**Regras do fluxo**
- **Ordem:** os obrigatórios primeiro (casa, início, despesas), os opcionais depois (vencimentos, contas). Quem quer acabar depressa carrega «Continuar» até ao fim.
- **Voltar** nunca perde respostas. «Voltar» no passo 1 leva à entrada (3a ou L1); se a pessoa carregar outra vez em «Começar do zero», retoma onde estava.
- **Saltar à frente:** só para passos já visitados, pelo indicador de passos (§3.2). No passo «Rever», cada secção tem «Alterar», que abre o passo com um botão «Voltar à revisão».
- **Botão «Recuar» do navegador:** cada passo é uma entrada no histórico (`history.pushState`, sem mudar de rota da app); recuar vai ao passo anterior, avançar ao seguinte já visitado. Recuar a partir do passo 1 volta à entrada.
- **Sair a meio:** nada fica na pasta. Fechar o separador com respostas mudadas mostra a pergunta genérica do navegador (`beforeunload`; o texto não é nosso). Mudar de pasta pelo indicador mantém as respostas (o nome da casa segue o nome da nova pasta se a pessoa não o tinha mudado).
- **As respostas não são guardadas no navegador** (nem `localStorage`, nem `sessionStorage`, nem IndexedDB): têm nomes e valores, e ainda não há ficheiro de dados. A cópia neste navegador do modo limitado (#294, 2026-12-28) só existe depois de «Criar ficheiro de dados». Recarregar a página recomeça o assistente.

## 3. Estrutura comum

### 3.1 Página

```
┌ barra de topo (68 px): marca · · · · · · · · · · · · indicador da pasta ┐
│                                                                         │
│        Passo 3 de 6 · Despesas                                          │
│        ▬▬▬▬ ▬▬▬▬ ▬▬▬▬ ▭▭▭▭ ▭▭▭▭ ▭▭▭▭   (indicador de passos)           │
│  ┌ cartão (Card, raio 28) ─────────────────────────────────────────┐    │
│  │ h1  As despesas da casa                                          │    │
│  │ p   texto de apoio (1–2 frases)                                  │    │
│  │ … campos do passo …                                              │    │
│  └──────────────────────────────────────────────────────────────────┘    │
│ ┌ barra de ações, colada ao fundo do ecrã ─────────────────────────┐    │
│ │ [Voltar]              «Este passo é opcional.»     [Continuar]    │    │
│ └──────────────────────────────────────────────────────────────────┘    │
└─────────────────────────────────────────────────────────────────────────┘
```

- Coluna central, largura `min(720px, 100% − 2 × --pad-page-x)`; no passo «Despesas» `min(840px, …)`. Fundo `--color-bg`, cartão `--color-surface` com `--shadow-1`.
- `h1` com `--text-h1-size` (28–30 px), peso 800; texto de apoio em `--color-text-muted`.
- **Barra de ações** colada ao fundo (`position: sticky; bottom: 0`) com fundo `--color-bg` a 92 % e `backdrop-filter` (sólido com `prefers-reduced-transparency`), contorno superior 1 px `--color-border`. Assim «Continuar» está sempre à vista mesmo com a lista de categorias longa. «Voltar» é `Button variant="secondary"` à esquerda, «Continuar» é `Button variant="primary"` à direita (ordem do DOM = ordem visual).
- O `scroll-padding-bottom` da página = altura da barra de ações + `--space-4`, para um campo com foco nunca ficar tapado (WCAG 2.4.11).

### 3.2 Indicador de passos

- `<nav aria-label="Passos para começar">` com `<ol>` de 6 itens. Visualmente: 6 segmentos de 4 px de altura e 1 linha de texto «Passo 3 de 6 · Despesas».
- Cada segmento: **feito** = preenchido `--color-primary` + visto no rótulo; **atual** = preenchido `--color-primary` + 8 px de altura + `aria-current="step"`; **por fazer** = contorno 1 px `--color-border-strong`, vazio. Forma e altura distinguem os estados, não só a cor.
- A partir de 1024 px, os nomes dos 6 passos aparecem por baixo dos segmentos (texto `--text-xs-size`); abaixo, só a linha de texto.
- Os passos **já visitados** são ligações (`<a href>` com o passo; `Enter` salta). Os futuros são texto, sem foco. Os opcionais levam «(opcional)» no nome acessível e «opcional» visível a partir de 1024 px. Abaixo de 768 px, a linha de texto diz «Passo 5 de 6 · Contas (opcional)», porque a barra de ações não tem lugar para a nota (#298).

### 3.3 Barra de topo e indicador da pasta durante o assistente

- Só a marca e o indicador (barra-topo.md §2). A marca **não é ligação** durante o assistente (não há para onde ir).
- **Estado novo do indicador: «Ficheiro por criar».** Tom neutro, ícone pasta. Popover: título «Ficheiro por criar»; detalhe «A pasta «{pasta}» ainda não tem um ficheiro de dados. Só o criamos no último passo, quando carregares em «Criar ficheiro de dados».»; ação «Escolher outra pasta» (as respostas ficam); a frase curta de privacidade. Sem «Últimas alterações» (não há).
- **Modo limitado:** «Modo limitado · ficheiro por criar», neutro. Popover: título «Ficheiro por criar»; detalhe «Criamos o ficheiro de dados nesta janela, no último passo. Depois, descarrega-o para o guardares.»
- Estes rótulos estão na tabela de ligar-pasta §7, linha 1c (decidido, P7). Antes de haver ficheiro, o indicador mostra o nome da pasta; o nome da casa só aparece depois de «Criar» (P5).

### 3.4 Motor a carregar

- O assistente abre logo, mesmo com o motor a carregar. O texto de estado não aparece nos passos 1–5.
- No passo «Rever», se o motor ainda não estiver pronto: «Criar ficheiro de dados» fica com `aria-disabled="true"`, o rótulo passa a «A preparar a app… 60%» e, por baixo, a barra de progresso do motor (a mesma da entrada, `role="progressbar"`). Quando fica pronto, o botão volta a «Criar ficheiro de dados» e não se carrega sozinho.
- Se o motor falhar a carregar: o aviso `engine_load_failed` que já existe («Não foi possível preparar a app. Recarrega a página para tentar outra vez.») com **Recarregar**, e por cima: «As tuas respostas perdem-se ao recarregar.» (são só da memória).

## 4. Ecrãs

> Exemplos com a casa inventada do protótipo: pasta «Casa Ferreira», pessoas Ana e Bruno. Nenhum valor real.

### 4.0 Entradas

**Modo pasta — 3a «Pasta pronta para começar»** (substitui o 3a de ligar-pasta §3 e o ecrã atual `EmptyFolder` da `FolderGate`).
- `h1` «Pasta pronta para começar» (o título de ligar-pasta; o nome da pasta vai no texto, para não haver aspas dentro de aspas)
- Texto: «A pasta «Casa Ferreira» ainda não tem um ficheiro de dados. Podes começar do zero, respondendo a umas perguntas, ou abrir um ficheiro de dados que já tenhas.»
- Ações: **[Começar do zero]** (primária) · [Abrir ficheiro de dados] (secundária; o fluxo atual de `seed`, com o texto atual «O ficheiro original fica como está.» por baixo) · «Escolher outra pasta» (ligação).
- Nota em `--text-sm-size`: «Só criamos o ficheiro de dados no fim. Até lá, não mudamos nada na pasta.»
- **Pasta só com cópias de um ficheiro anterior** (o motor conta-as, §12.4; Q3): `Notice tone="info"` por cima das ações, sem título: «Esta pasta tem 7 cópias de segurança de um ficheiro anterior. Se começares do zero, ficam guardadas à parte.» (n = 1: «Esta pasta tem 1 cópia de segurança de um ficheiro anterior. Se começares do zero, fica guardada à parte.»). Sem ação para repor a cópia nesta versão. Com 0 cópias não aparece nada.
- Com respostas em memória (voltou do passo 1): o botão primário passa a **[Continuar onde ficaste]** e aparece «Recomeçar» (ligação) ao lado.
- **«Recomeçar»** (Q6) limpa as respostas sem perguntar (nada se perde no disco) e fica na entrada: o botão volta a **[Começar do zero]** e, no sítio da ligação, aparece a linha de desfazer (§5.5) «Respostas apagadas. [Desfazer]», com o foco no **Desfazer**. **Desfazer** repõe as respostas e o passo onde a pessoa ia, e o foco vai para **[Continuar onde ficaste]**. A linha fica até a pessoa carregar noutro botão da entrada. O mesmo em L1.
- O campo «Nome desta casa» que ligar-pasta previa no 3a **passa para o passo 1** do assistente.
- Depois de 3c «Usar esta pasta mesmo assim», chega-se aqui.

**Modo limitado — L1 «Abrir o ficheiro de dados»** (ligar-pasta §5.2). Ganha a ação que já estava prevista:
- [**Abrir ficheiro de dados**] (primária) · [Começar do zero] (secundária; com respostas em memória, [Continuar onde ficaste] e a ligação «Recomeçar») · «Ver os dados de exemplo» (ligação). O mesmo nome da ação nos dois modos (Q7, decidido pelo copywriter): «Começar do zero» já está no catálogo aprovado (`file_invalid`).
- Texto novo por baixo das ações, sempre visível, em `--text-sm-size`: «Se começares do zero, respondes a umas perguntas e criamos o ficheiro nesta janela. No fim, descarrega-o para o guardares.»

### 4.1 Passo 1 — A casa

- `h1` «A tua casa»; apoio: «Dá um nome a esta casa e diz quem vive nela.»
- **Nome da casa** (`Field` + `Input`, obrigatório). Por omissão: o nome da pasta, com a ajuda «Sugerimos o nome da pasta. Podes mudá-lo. Aparece no topo da app.» Modo limitado: vazio, com a ajuda «Por exemplo, o apelido da família. Aparece no topo da app.» (sem placeholder: o texto de exemplo fica na ajuda, que não desaparece ao escrever). O nome da casa aparece no indicador da pasta, na barra de topo (P5, decidido 2026-12-24; ligar-pasta §7).
- **Pessoas** (`<fieldset>` com `<legend>` «Quem vive nesta casa»). Ajuda: «Até 6 pessoas. Cada uma pode ter o seu vencimento.»
  - Começa com **uma** linha vazia. Ao chegar ao passo, o foco vai para o `h1` (§7); o nome da casa e a primeira pessoa são os campos seguintes no Tab.
  - Cada linha: campo «Nome» (nome acessível «Nome da pessoa 1») e botão de ícone **Remover** (`IconButton`, `trash`, nome acessível «Remover Ana» ou «Remover pessoa 2» se o nome estiver vazio). Com uma só pessoa, o botão fica escondido (não há nada a remover; sempre precisa de uma).
  - **[Adicionar pessoa]** (`Button variant="secondary"`, ícone `plus`) por baixo. Põe uma linha nova e o foco nela. Com 6 pessoas: `aria-disabled` e o motivo ao lado: «Podes ter até 6 pessoas.»
  - `Enter` num nome que não está vazio cria a pessoa seguinte (se houver menos de 6), como nas listas.
  - Remover uma pessoa com nome mostra a linha de desfazer no sítio dela (§5.5): «Pessoa «Ana» removida. [Desfazer]». Se tinha vencimento escrito no passo 4, o vencimento volta com ela.
- **Validação**: §6.

### 4.2 Passo 2 — Primeiro mês

- `h1` «Em que mês começas?»; apoio: «Escolhe o primeiro mês que queres registar na app.»
- Dois `Select` lado a lado (`Field` cada): **Mês** (janeiro…dezembro, minúsculas) e **Ano** (do ano atual + 1 até 2000, por ordem decrescente). Por omissão: o mês e o ano de hoje.
- **Pré-visualização** por baixo, numa caixa `--color-surface-sunken` com ícone `clock`, que muda com a escolha (`aria-live="polite"`):
  - «Começas em dezembro de 2026.»
  - Se o mês de início não é janeiro: «Os meses de janeiro a novembro de 2026 ficam vazios.» (janeiro: frase omitida; um só mês: «O mês de janeiro de 2026 fica vazio.»)
  - Sempre: «Os anos seguintes aparecem sozinhos quando lá chegares.»
  - Início num mês que ainda não chegou: «Este mês ainda não chegou.» (P4, decidido 2026-12-24: até esse mês chegar, a app mostra o ano de início vazio; o texto não promete mais do que isto. Sem atalho «janeiro do ano seguinte», Q4.)
- Não há erros possíveis com os `Select` (o intervalo já é o do motor). O ano atual vem do relógio do navegador; o motor usa o seu `today`. Nos testes, fixar «hoje» a 31 dez e a 1 jan (`test_year_rollover`): a 31 dez, o ano seguinte já é escolha válida.

### 4.3 Passo 3 — Despesas

- `h1` «As despesas da casa»; apoio: «Sugerimos estes grupos e categorias. Muda os nomes, acrescenta, remove e põe tudo pela ordem que preferires.»
- Linha de estado por baixo (`aria-live="polite"`, sem anunciar a cada tecla, só depois de cada alteração de estrutura): «5 grupos · 16 categorias».
- O editor (§5) ocupa o cartão. Por baixo dele:
  - **[Adicionar grupo]** (`Button variant="secondary"`, ícone `plus`).
  - «Repor a lista sugerida» (ligação discreta, `--text-sm-size`). Só aparece se a lista mudou. Repõe sem perguntar e mostra a linha de desfazer no topo do editor: «Lista sugerida reposta. [Desfazer]».
  - Nota: «Não precisas de pôr aqui as despesas extraordinárias, como obras ou um casamento: acrescenta-as na app quando acontecerem.»
- **Lista vazia** (removeu tudo): estado vazio no editor, com `EmptyState`: título «Ainda não tens categorias», texto «Precisas de pelo menos um grupo com uma categoria.», ações [Adicionar grupo] e «Repor a lista sugerida».

### 4.4 Passo 4 — Vencimentos (opcional)

- `h1` «Vencimentos»; apoio: «Quanto recebe cada pessoa por mês, já líquido? Podes preencher depois na app.»
- Um `NumberField` por pessoa, `allowNegative={false}`, sufixo «€», rótulo «Vencimento líquido de Ana», ajuda partilhada por baixo de todos: «O valor que chega à conta. Fica em cada mês a partir de dezembro de 2026, como «Por receber». Quando o receberes, marca-o como recebido na app.»
- Sem pessoas com nome (impossível: o passo 1 obriga) — não há estado vazio.
- Botão principal: «Continuar» se há pelo menos um valor; **«Continuar sem vencimentos»** se estão todos vazios. Não há botão «Saltar» à parte: um só botão, que diz o que vai acontecer. Na barra de ações dos passos 4 e 5, ao centro: «Este passo é opcional.» (no passo 4, o «Podes preencher depois na app.» já está no texto de apoio; não se repete).
- Escrever `0` conta como valor (fica 0,00 €). Vazio = não preenchido.

### 4.5 Passo 5 — Contas (opcional)

- `h1` «Contas»; apoio: «Com quanto dinheiro começas e em que contas está.»
- **Saldo da conta principal no início de dezembro de 2026** (`NumberField`, sufixo «€», negativo permitido, opcional; vazio = 0,00 €), antes da lista e fora dela (#298). O Disponível do ficheiro novo começa neste valor. Ajuda em dois blocos: «A conta onde recebes o vencimento e de onde pagas o dia a dia. Se forem várias, soma os saldos.» e «Escreve o saldo antes do vencimento e das despesas desse mês. Se deixares vazio, fica 0,00 €. Podes mudar este valor depois na app.» `Enter` não avança o passo, como nos outros campos daqui.
- **Poupanças e outras contas** (`fieldset`): «Poupanças, investimentos ou outras contas à ordem. Não ponhas aqui o que já contaste na conta principal, para não contar duas vezes. Podes acrescentar mais depois na app.» Não se chama «Outras contas»: na app, esse nome já é a parte do Património sem poupanças nem investimentos.
- Sem contas: estado vazio curto: «Ainda não acrescentaste contas.» + [Adicionar conta] (primário dentro do cartão). Botão principal da barra: **«Continuar sem preencher»** quando também não há saldo da conta principal; com um dos dois, «Continuar».
- Cada conta ocupa duas linhas a partir de 768 px (`nome | remover`, depois `tipo | saldo`); abaixo, uma por campo. A linha única com os quatro (prevista a partir de 1024 px) não cabe na largura do cartão (corrigido na #298):
  - **Nome da conta** (`Input`, obrigatório se a linha existe).
  - **Tipo** (`Segmented`, rótulo «Tipo»): «Conta à ordem» · «Conta poupança» · «Investimento». Por omissão: «Conta poupança» (Q2, decidido 2026-12-24). Estes três nomes são os tipos de conta do ficheiro e aparecem iguais na página Contas (P2, glossário §4).
  - **Saldo no início de dezembro de 2026** (`NumberField`, sufixo «€», negativo permitido; vazio = 0,00 €). Ajuda (uma vez, por baixo da lista): «Quanto tinhas na conta nesse dia. Se deixares vazio, fica 0,00 €.»
  - **Remover** (`IconButton trash`, nome acessível «Remover a conta Poupança»; sem nome, «Remover a conta 2»), com a linha de desfazer (§5.5).
- [Adicionar conta] por baixo da lista; põe uma linha com o foco no nome. Com 100 contas: `aria-disabled` e «Podes ter até 100 contas.»
- Uma linha acrescentada e deixada **sem nome e sem saldo** é ignorada ao continuar (não é erro: a pessoa abriu e desistiu). Com saldo e sem nome é erro: «Escreve o nome da conta.»

### 4.6 Passo 6 — Rever e criar

- `h1` «Confirma antes de criar»; apoio (modo pasta): «Vamos criar o ficheiro de dados na pasta «Casa Ferreira», com uma pasta lá dentro para as cópias de segurança.» (a pasta `backups/` fica dentro da pasta escolhida, não ao lado) (modo limitado): «Vamos criar o ficheiro de dados nesta janela. No fim, descarrega-o para o guardares.»
- Resumo em `<dl>` (o estilo `.summary` de ligar-pasta), uma secção por passo, cada uma com **«Alterar»** (ligação, nome acessível «Alterar casa», «Alterar primeiro mês», «Alterar despesas»…):
  - **Casa** «Casa Ferreira» · Ana e Bruno (`Intl.ListFormat`)
  - **Primeiro mês** dezembro de 2026
  - **Despesas** 5 grupos, 16 categorias. Por baixo, os grupos com as suas categorias numa lista compacta, em duas colunas a partir de 1024 px (sem contagem a partir de 0 nem animação).
  - **Vencimentos** Ana: 1 234,50 € por mês · Bruno: por preencher (um por linha). Todos vazios: «Por preencher. Podes acrescentar na app.»
  - **Contas** «Saldos no início de dezembro de 2026» (mudar o primeiro mês muda o que os valores querem dizer), e por baixo: Conta principal 1 234,50 € · «Poupança» (Conta poupança) 2 000,00 € · … A conta principal aparece sempre, mesmo a 0,00 €, porque o Disponível de todos os meses parte dela. Sem mais contas: «Sem outras contas. Podes acrescentar na app.» Um valor que não é número (o indicador de passos deixa chegar aqui sem o corrigir) aparece como «por corrigir», nunca como 0,00 €; «Criar ficheiro de dados» volta a ele.
- Botão principal: **[Criar ficheiro de dados]**. «Voltar» à esquerda, como sempre.
- **A criar**: o botão passa a «A criar…» com o indicador giratório (estático em reduzido); os «Alterar» e «Voltar» ficam `aria-disabled`; `aria-busy="true"` no cartão. Duração esperada: < 2 s. Se passar de 5 s, aparece por baixo «Ainda a criar. Não feches esta janela.»
- Erros: §4.8.

### 4.7 Validação no motor que escapou ao cliente

Não devia acontecer (§6 repete as regras). Se acontecer (`validation`, ou `conflict` sobre nomes repetidos):
- O motor envia `params.rule` e `params.field` (P3, decidido 2026-12-24; §12.3). A app escolhe o texto no catálogo ([../mensagens.md](../mensagens.md) §3.1), que são os textos da §6; os nomes no texto vêm das respostas que a app tem, não do motor.
- `Notice tone="negative" role="alert"` no topo do passo «Rever»: título «Há um campo por corrigir» (o genérico de `validation`), texto «{nome do campo}: {mensagem}», no formato do resumo da §6 («Supermercado: já existe «Supermercado» no grupo «Casa»»), e uma ligação **«Ir para {passo}»** que abre o passo com o erro junto ao campo e o botão «Voltar à revisão».
- Sem `params.field`, ou com uma regra que a app não conhece: só o título genérico, sem texto e sem ligação.
- O `detail` do motor nunca aparece no ecrã: só em «Detalhes para o suporte» (mensagens.md §3).
- Foco no `Notice` (título com `tabIndex=-1`).

### 4.8 Erros ao criar

| Caso | Como se deteta | O que a pessoa vê | Ações | Respostas |
|---|---|---|---|---|
| A pasta já tem um ficheiro de dados | `conflict` «A pasta já tem um ficheiro de dados» (criado entretanto, por exemplo noutra janela) | Ecrã no lugar do cartão: `h1` «Esta pasta já tem um ficheiro de dados»; «Foi criado entretanto, talvez noutra janela. Não alterámos nada.» | **[Abrir o ficheiro desta pasta]** (boot normal, 3b) · [Escolher outra pasta] (volta a «Rever», com as respostas, na pasta nova); nota por baixo: «Se escolheres outra pasta, as tuas respostas continuam aqui.» | ficam até sair do assistente |
| Sem acesso à pasta | a escrita falha por autorização (`lost`) | `Notice tone="negative" role="alert"` no «Rever»: título «Sem acesso à pasta «Casa Ferreira»» (o de `permission_lost`), texto «Não criámos nada. As tuas respostas continuam aqui.» | **[Dar acesso outra vez]** (o clique é o gesto que o navegador pede) · [Escolher outra pasta] | ficam |
| Falha do motor | `engine_crash` | `Notice tone="negative" role="alert"`: título «Não foi possível criar o ficheiro de dados», texto «Não ficou nada na pasta. As tuas respostas continuam aqui.» + «Detalhes para o suporte» (código + versão) | **[Tentar outra vez]** | ficam |
| Erro ao gravar na pasta (disco cheio, E/S) | erro de escrita depois do motor | Mesmo título; texto «O disco está cheio. As tuas respostas continuam aqui.» (motivo só se for conhecido). Sem «Não ficou nada na pasta»: o ficheiro pode já ter sido publicado antes do erro. | **[Tentar outra vez]** | ficam |
| Modo limitado: falha do motor | `engine_crash` | Mesmo título; texto «As tuas respostas continuam aqui.» | **[Tentar outra vez]** | ficam |

Erros nunca piscam nem abanam (movimento.md §7). Nada disto usa toast.

### 4.9 Pronto

A barra continua em modo «assistente» (só a marca e o indicador), mas o ficheiro já existe: o indicador passa logo a **«Guardado agora mesmo»** (modo pasta, o visto desenha-se, anunciado `polite`) ou a **«Modo limitado · ficheiro por descarregar»** (aviso).

**Modo pasta**
- Ícone grande de pasta com visto (o mesmo do estado «Guardado»; o visto desenha-se em 300 ms, já desenhado em reduzido).
- `h1` «Está tudo pronto»
- «O ficheiro de dados está na pasta «Casa Ferreira». A partir de agora, cada alteração fica guardada lá, com uma cópia de segurança.»
- **Se `previous_backups` = n > 0** (`Notice tone="info"`, título «Cópias de um ficheiro anterior»): «Esta pasta tinha {n} cópias de segurança de um ficheiro anterior. Guardámo-las à parte, numa pasta chamada «anteriores», dentro da pasta das cópias de segurança. Não apagámos nada.» (n = 1: «tinha 1 cópia de segurança … Guardámo-la à parte …»). Sem n > 0, não aparece nada. Fica «dentro da pasta das cópias de segurança», sem «backups» (P9, decidido 2026-12-24): o glossário evita «backups», e «anteriores» já é o nome que a pessoa procura no computador.
- **Para começar** (lista de 2–3 itens, só texto, sem ligações para não abrir caminhos antes de entrar):
  - «Acrescenta a primeira despesa em Despesas.»
  - Se deu vencimentos: «Quando o vencimento chegar, marca-o como recebido em Receitas.»
  - Se saltou os vencimentos (em vez do anterior): «Acrescenta os vencimentos em Receitas.»
  - Se saltou as contas: «Acrescenta as tuas contas em Contas.»
- Ação: **[Começar a usar]** (primária). Ao chegar ao ecrã, o foco vai para o `h1` (§7).

**Modo limitado**
- Ícone de descarregar; `h1` «O ficheiro de dados está criado»
- «Por agora, só existe neste navegador, que o pode apagar sem avisar. Descarrega-o e guarda-o numa pasta tua para não o perderes.» (2026-12-28, #294; sem cópia no navegador: «Por agora, só existe nesta janela. …»)
- Ações: **[Descarregar ficheiro]** (primária) · «Continuar sem descarregar» (ligação).
- Depois de descarregar: aparece um `Notice tone="info"` com visto: «Ficheiro descarregado. Da próxima vez, escolhe «Abrir ficheiro de dados» e abre este ficheiro. Se o navegador lhe juntar «(1)» ao nome, é este o mais recente.» A ação principal passa a **[Começar a usar]**. Anúncio `polite`: «Ficheiro descarregado.»
- «Continuar sem descarregar» entra na app com o indicador em aviso: «Modo limitado · ficheiro por descarregar» (rótulo novo; depois da primeira alteração volta às contagens de ligar-pasta §5.3). Os lembretes aos 3 e 10 min de ligar-pasta §5.4 valem desde a criação.

### 4.10 Primeira entrada na app

- Visão geral, com a navegação completa e as Definições na barra (a barra deixa o modo «assistente»). O foco vai para o `h1` da página, como em qualquer mudança de página.
- **Indicador:** já mudou no ecrã «Pronto» (§4.9); aqui não volta a ser anunciado. Modo pasta: «Guardado agora mesmo» (ou «Guardado há 1 min»). Modo limitado: o estado em que ficou.
- **Sem toast.** O toast «Pasta «X» pronta. Os teus dados ficam guardados nesta pasta.» de ligar-pasta §3 serve quem abre um ficheiro que já tinha (3b). No assistente, o ecrã «Pronto» já disse onde está o ficheiro; repetir num toast seria ruído (Q5, decidido 2026-12-24).
- A visão geral de um ficheiro novo mostra os seus estados vazios (fora do âmbito deste documento; ver painel/). As contagens a partir de 0 valem como sempre (Património a partir de 0 até ao saldo das contas).
- O indicador mostra agora o nome da casa (P5); o popover mostra o nome da casa, o nome da pasta e as pessoas, como em qualquer pasta (ligar-pasta §7).

## 5. Editor de categorias

### 5.1 Anatomia

```
┌ Grupo ────────────────────────────────────────────────────────────┐
│ ⠿  [ Casa                                 ]  4 categorias     [⋯] │  ← nome do grupo (peso 700)
│    ⠿  [ Renda ou prestação                ]             [×]  [⋯]  │
│    ⠿  [ Supermercado                      ]             [×]  [⋯]  │
│    ⠿  [ Água, luz e gás                   ]             [×]  [⋯]  │
│    ⠿  [ Internet e telemóvel              ]             [×]  [⋯]  │
│    [+ Adicionar categoria]                                        │
└───────────────────────────────────────────────────────────────────┘
```

- Cada grupo é um `<section aria-labelledby>` (o nome do grupo é o rótulo da secção), com fundo `--color-surface`, contorno 1 px `--color-border`, raio `--radius-control`, espaçamento interno `--space-4`. Entre grupos, `--space-4`.
- **Linha de categoria** (altura 48 px; campo de 40 px):
  - **Pega** `⠿` (24 × 40 px, cursor `grab`): arrastar com o rato ou o dedo. `tabindex="-1"` e `aria-hidden="true"`: o teclado e o leitor de ecrã usam `Alt`+setas e o menu (§5.3). Assim a lista não tem 4 paragens de Tab por linha.
  - **Nome** (`Input`, sem contorno até ter hover/foco, para a lista se ler como lista e não como formulário; com hover, contorno `--color-border-strong`; com foco, o anel de foco normal). Nome acessível: «Categoria em Casa» + o valor. `maxLength` **não** é usado (cortaria colagens em silêncio): o limite é um erro (§6).
  - **Remover** `[×]` (`IconButton`, `close`; nome acessível «Remover Supermercado»): atalho do rato, `tabindex="-1"` (o teclado tem `Delete` no menu, ver §5.3). Visível sempre, não só com hover (há ecrãs táteis ≥ 768 px).
  - **Mais ações** `[⋯]` (`IconButton`, `more`, `aria-haspopup="menu"`; «Mais ações para Supermercado»): abre um `Popover` com `role="menu"`.
- **Paragens de Tab por linha: 2** (nome e ⋯). Com 16 categorias e 5 grupos, ~42 paragens. Para saltar de grupo em grupo há `Alt`+`PageDown`/`PageUp` (§5.3) e, para leitores de ecrã, os grupos são regiões com nome.

### 5.2 Menus

| Menu da categoria | Menu do grupo |
|---|---|
| Mover para cima (`Alt`+`↑`) | Mover grupo para cima (`Alt`+`↑`) |
| Mover para baixo (`Alt`+`↓`) | Mover grupo para baixo (`Alt`+`↓`) |
| Mover para outro grupo › (submenu com os outros grupos, pela ordem) | Adicionar categoria |
| — | — |
| Remover categoria | Remover grupo, com {n} categorias (1: «com 1 categoria»; sem categorias: «Remover grupo») |

- Itens impossíveis ficam `aria-disabled` com o motivo como descrição, não desaparecem (o menu não muda de forma): categoria «Já é a primeira» / «Já é a última» / «Não há outros grupos»; grupo «Já é o primeiro» / «Já é o último».
- «Mover para outro grupo» põe a categoria **no fim** do grupo escolhido. O submenu abre com `→` e fecha com `←`/`Esc`.
- O menu fecha com `Esc` ou clique fora e devolve o foco ao `[⋯]`. Depois de uma ação, o foco vai para onde a ação deixa a pessoa (§7).

### 5.3 Teclado

| Onde | Tecla | Efeito |
|---|---|---|
| nome de categoria | `Enter` | Se o nome não está vazio: nova categoria logo abaixo, com foco. Vazio: nada. |
| nome de categoria **nova e vazia** | `Esc` | Retira a linha (sem desfazer: não tinha nada) e o foco volta ao nome anterior. |
| nome de categoria | `Alt`+`↑` / `Alt`+`↓` | Sobe ou desce uma posição. No topo do grupo, `Alt`+`↑` passa-a para o **fim do grupo anterior**; no fundo, `Alt`+`↓` para o **início do seguinte**. O foco fica no campo, com o cursor onde estava. |
| nome de grupo | `Alt`+`↑` / `Alt`+`↓` | Move o grupo inteiro. |
| nome de grupo | `Enter` | Foco no nome da primeira categoria do grupo. |
| qualquer nome | `Alt`+`PageDown` / `Alt`+`PageUp` | Foco no nome do grupo seguinte / anterior. |
| `[⋯]` | `Enter`, `Espaço`, `↓` | Abre o menu, foco no primeiro item ativo. |
| menu | `↑` `↓` `Home` `End`, `Enter`, `Esc`, `→`/`←` (submenu) | Padrão de menu do WAI-ARIA APG. |
| menu | `Delete` | Atalho para «Remover» com o menu aberto (mostrado à direita do item). |

- `Ctrl`/`Cmd`+`Z` **não** é tomado pelo assistente: dentro de um campo é o desfazer do texto do navegador. O desfazer de remoções é o botão da §5.5.
- Os atalhos com `Alt` estão escritos à direita de cada item do menu (descoberta) e numa linha de ajuda por baixo do editor: «Dica: Alt + ↑ e Alt + ↓ sobem ou descem a categoria onde estás a escrever. Enter acrescenta outra logo abaixo.» (em macOS: «Option»; detetar pela plataforma).
- `Alt`+setas não colide com nada do navegador dentro de um `<input>` no Chrome/Edge/Safari/Firefox em macOS e Windows (`Alt`+`←` fora de campos é «Recuar», por isso não usamos `←`/`→`).

### 5.4 Arrastar (rato e toque)

- Carregar na pega e mover ≥ 4 px levanta a linha: sombra `--shadow-2`, fundo `--color-surface-raised`, escala 1,02 (só em «Completas»). No sítio de destino aparece uma linha de inserção de 2 px `--color-primary` com um círculo de 6 px na ponta esquerda (forma, não só cor).
- Pode cair dentro de outro grupo (move a categoria para lá). Arrastar um grupo pela pega do grupo move o grupo inteiro; os grupos não entram dentro de outros.
- Perto das bordas da janela, a página desliza sozinha (velocidade proporcional à distância à borda; instantânea em reduzido: salta 1 linha a cada 120 ms).
- `Esc` durante o arrasto cancela e devolve a linha ao sítio.
- Ao largar: anúncio `polite` (§7) e, em «Completas», os vizinhos deslizam para o lugar (FLIP 340 ms); em reduzido, posições finais de imediato e realce estático 1,6 s na linha movida.
- **Alternativa sem arrastar (WCAG 2.5.7):** os itens do menu «Mover…». Ninguém precisa de arrastar.
- Implementação: sem bibliotecas novas se der (Pointer Events + o FLIP que já existe). Se o frontend preferir uma biblioteca, avaliar o peso e a acessibilidade com o Senior Frontend antes.

### 5.5 Remover e desfazer

- **Remover não pergunta** (voz.md §6: dá para desfazer de forma fiável). Remove logo e mostra, **no sítio da linha removida**, uma linha de desfazer:
  - categoria: «Categoria «Supermercado» removida. [Desfazer]»
  - grupo: «Grupo «Lazer» removido, com 3 categorias. [Desfazer]» (1: «com 1 categoria»)
  - pessoa (passo 1): «Pessoa «Ana» removida. [Desfazer]»; conta (passo 5): «Conta «Poupança» removida. [Desfazer]»
  - sem nome: «Categoria sem nome removida.», «Grupo «sem nome» removido, …», «Pessoa sem nome removida.», «Conta sem nome removida.»
  - O substantivo vem sempre à frente para a concordância não depender do nome («Bruno removida» estaria errado).
- A linha de desfazer tem altura de uma linha, fundo `--color-surface-sunken`, ícone `undo`, texto `--color-text-muted` e o botão **Desfazer** (`Button variant="ghost" size="sm"`). **Não tem tempo** (não é um toast: evita o limite de tempo da WCAG 2.2.1 e o problema de chegar ao toast com o teclado). Fica até a pessoa remover outra coisa (passa a valer a remoção nova; a anterior fica definitiva), mudar de passo, ou carregar em Desfazer.
- **Desfazer** repõe o item no mesmo sítio (mesmo grupo e posição; se o grupo foi removido entretanto, o desfazer do grupo traz o grupo inteiro) e põe o foco no nome reposto. Se entretanto a lista chegou ao limite, o botão fica `aria-disabled` e a linha diz porquê («Podes ter até 6 pessoas.»), até haver lugar.
- O foco vai para **Desfazer** uma só vez, quando algo é removido. A linha muda de sítio quando a lista cresce, mas nunca volta a tirar o foco do campo onde a pessoa está a escrever.
- Porque não o toast da app: o toast desfaz uma ação **guardada** no ficheiro (`useUndo`); aqui nada está guardado e a lista é local. Um padrão diferente para uma situação diferente, mas com o mesmo verbo e o mesmo ícone.

### 5.6 Acrescentar e mudar o nome

- **[+ Adicionar categoria]** no fim de cada grupo (`Button variant="ghost" size="sm"`): linha nova no fim do grupo, foco no nome.
- **[Adicionar grupo]** no fim do editor: grupo novo no fim, com o nome em foco e **uma categoria vazia** já criada (um grupo precisa de uma). `Enter` no nome do grupo leva a essa categoria.
- Mudar o nome é escrever no campo. Espaços a mais (antes, depois e repetidos) são tirados ao sair do campo, como faz o motor, para o que se vê ser o que fica.
- **Grupo sem categorias** (removeu a última): o grupo mostra «Este grupo não tem categorias.» com [Adicionar categoria] e «Remover grupo». Não bloqueia a edição; bloqueia «Continuar» (§6).

### 5.7 Limites

- Contador «5 grupos · 16 categorias» por cima do editor.
- A partir de 25 grupos ou 180 categorias, o contador ganha o máximo: «28 de 30 grupos · 190 de 200 categorias» (texto, não só cor).
- No máximo: [Adicionar grupo] / [Adicionar categoria] / `Enter` ficam inativos, com o motivo ao lado do botão e na descrição: «Podes ter até 30 grupos.» / «Podes ter até 200 categorias.» (a mesma forma de «Podes ter até 6 pessoas.» e «Podes ter até 100 contas.»)

## 6. Validação

**Quando:** cada regra é verificada ao sair do campo, se a pessoa já escreveu nele; todas são verificadas ao carregar em «Continuar». **Nunca enquanto escreve.** Um erro corrigido desaparece logo ao escrever (sem esperar pela saída do campo).

**Como:** `Field` com `error`: contorno 2 px `--color-negative`, ícone de erro e texto por baixo, ligados por `aria-describedby` e `aria-invalid="true"`. Abanão de 3 px uma vez, só em «Completas» e só no «Continuar» (movimento.md #6).

**Ao «Continuar» com erros:** não avança; aparece no topo do cartão um resumo (`Notice tone="negative"`, título com `tabIndex=-1` e foco): «Há {n} campos por corrigir.» (n ≥ 2) com uma lista de ligações, uma por erro, no formato «{nome}: {mensagem}» («Supermercado: já existe «Supermercado» no grupo «Casa»»; sem nome: «Categoria sem nome», «Grupo sem nome», «Pessoa sem nome», «Conta sem nome»; «Nome da casa»; «Vencimento de Ana»; «Saldo da conta principal»), que levam o foco ao campo. Com um só erro, o foco vai direto ao campo e não há resumo.

| Regra (motor) | Onde | Mensagem junto ao campo |
|---|---|---|
| Nome vazio | casa, pessoa, grupo, categoria, conta | «Escreve o nome da casa.» · «Escreve o nome da pessoa.» · «Escreve o nome do grupo.» · «Escreve o nome da categoria.» · «Escreve o nome da conta.» (diz qual é o nome em falta, também no resumo) |
| > 60 caracteres | todos os nomes | «Usa até 60 caracteres. Tens 64.» (o número atualiza ao escrever) |
| Começa por `=` `+` `-` `@` | todos os nomes | «O nome não pode começar por «-».» |
| Caracteres que não se podem guardar (de controlo) | todos os nomes | «Este nome tem um carácter invisível que não se pode guardar. Apaga o nome e escreve-o outra vez.» |
| Parênteses no nome da pessoa | pessoa | «O nome não pode ter parênteses.» |
| Nomes de pessoas repetidos (sem contar maiúsculas e acentos) | pessoa (a segunda) | «Já há uma pessoa com este nome.» |
| Nomes de grupos ou categorias repetidos (entre todos) | a segunda ocorrência, pela ordem da lista | «Já existe «Seguros» no grupo «Outras».» (ou «… como nome de grupo.») |
| Nome reservado (`Total`, `Despesas temporárias…`, `Categoria/Mês`, `Outras receitas`, `Vencimento líquido`, `Recebido (s/n)`) | grupo, categoria | «A app já usa «Total» para outra coisa. Escolhe outro nome.» |
| Grupo sem categorias | grupo | «Acrescenta uma categoria ou remove o grupo.» |
| Nenhum grupo | editor | o estado vazio da §4.3 e, no «Continuar», «Precisas de pelo menos um grupo com uma categoria.» |
| > 6 pessoas, > 30 grupos, > 200 categorias, > 100 contas | botões de adicionar | impedido antes (§4.1, §5.7, §4.5) |
| Vencimento negativo | vencimento | impedido pelo `NumberField` (`allowNegative=false`); colar «-50»: «O vencimento não pode ser negativo.» |
| Valor que não é número | vencimento, saldo da conta principal, saldo | a mensagem do `NumberField`: «Escreve um número, por exemplo 12,50.» |
| Nomes de contas repetidos | conta (a segunda) | «Já tens uma conta com este nome.» |

- A comparação de nomes repetidos usa a mesma normalização do motor (`parsing.normalize`: minúsculas, sem acentos, espaços juntos). Implementar uma vez no frontend, com teste de paridade contra casos do motor.
- O nome da casa **pode** ter parênteses (o motor não o impede).

## 7. Foco e anúncios

| Momento | Foco vai para | Anúncio |
|---|---|---|
| Entrar num passo (Continuar, Voltar, ligação do indicador de passos, «Alterar», recuar no navegador) | `h1` do passo (`tabIndex=-1`) | o leitor lê o `h1`; o `document.title` passa a «Passo 3 de 6: Despesas · Pé-de-meia» |
| «Continuar» com 1 erro | o campo com erro | o erro (`aria-describedby`) |
| «Continuar» com ≥ 2 erros | título do resumo de erros | o título |
| Adicionar pessoa / categoria / grupo / conta | nome do item novo | — |
| Remover (qualquer) | botão **Desfazer** da linha de desfazer | `polite`: o texto da linha de desfazer («Categoria «Supermercado» removida.») |
| Desfazer | nome do item reposto | `polite`: «Categoria «Supermercado» reposta.» / «Grupo «Lazer» reposto.» / «Pessoa «Ana» reposta.» / «Conta «Poupança» reposta.» |
| Mover (Alt+setas, menu, arrastar) | fica no nome do item movido | `polite`: «Supermercado: posição 2 de 4 em Casa.» / «Farmácia passou para o grupo Casa, posição 5 de 5.» / «Grupo Casa: posição 2 de 5.»; no limite: «Já é a primeira.» / «Já é a última.» / «Já é o primeiro grupo.» / «Já é o último grupo.» |
| Menu fecha sem ação | `[⋯]` que o abriu | — |
| «Repor a lista sugerida» | botão Desfazer da linha de desfazer | `polite`: «Lista sugerida reposta.»; ao desfazer: «A tua lista voltou.» |
| «Recomeçar» (entrada 3a ou L1) | botão Desfazer da linha «Respostas apagadas.» | `polite`: «Respostas apagadas.»; ao desfazer: «Respostas repostas.», foco em «Continuar onde ficaste» |
| A criar | fica no botão (agora «A criar…», `aria-disabled`) | `polite`: «A criar o ficheiro de dados…» |
| Erro ao criar | título do `Notice` | `role="alert"` |
| Pronto | `h1` «Está tudo pronto» | o `h1`; o indicador anuncia «Guardado agora mesmo» (`polite`, primeiro «Guardado» depois de abrir, regra de ligar-pasta §7) |
| Começar a usar | `h1` da Visão geral | — (o indicador já anunciou «Guardado agora mesmo» no ecrã «Pronto») |

- Uma só região `aria-live="polite"` para o assistente (fora do cartão, não muda de sítio), limpa 1 s depois de cada anúncio para o mesmo texto poder repetir-se.
- O foco nunca se perde para o `<body>`: quando um item com foco desaparece, o foco vai para a linha de desfazer.
- O anel de foco é o da app (3 px `--color-focus`, afastado 2 px), sempre visível, e nunca tapado pela barra de topo nem pela barra de ações (`scroll-padding`).

## 8. Movimento

Segue movimento.md; nada novo nos tokens.

| Interação | «Completas» | «Reduzidas» |
|---|---|---|
| Mudar de passo | o cartão sai (opacidade + 7 px para cima, `exit` 160 ms) e o novo entra (opacidade + 14 px de baixo, `page` 250 ms). Sem deslizar para os lados (não adiantamos direção). O segmento atual do indicador de passos cresce de 4 para 8 px (`transform: scaleY`, `move` 340 ms). | Cruzamento de opacidade 70 + 140 ms; segmento troca de imediato. |
| Linha nova (pessoa, categoria, grupo, conta) | entra com opacidade + 10 px (`enter` 260 ms); os de baixo deslizam (FLIP 340 ms) se a lista visível tiver ≤ 20 linhas | aparece; vizinhos já no lugar |
| Remover | a linha sai por opacidade (160 ms) e a linha de desfazer entra no lugar (cruzamento) | troca imediata |
| Mover | FLIP 340 ms `move`; realce `--color-highlight` 1,8 s na linha movida | posições finais imediatas; realce estático 1,6 s |
| Erro no «Continuar» | abanão de 3 px, 1×, 180 ms, no primeiro campo com erro | sem abanão |
| A criar | indicador giratório no botão | indicador estático + texto «A criar…» |
| Pronto | o visto da pasta desenha-se (300 ms); o cartão entra como um passo | visto já desenhado |
| Entrar na app | a transição de página normal; o indicador desenha o visto de «Guardado» | como na app |

- Nada conta a partir de 0 no assistente (não há valores-resumo). No resumo do «Rever», os valores aparecem logo.
- Nada nunca anima enquanto a pessoa escreve num campo (movimento.md §7).

## 9. Larguras

O assistente funciona a partir de 320 px (ADR-0011, decisão do dono de 2026-12-24; antes dizia «≥ 768 px»). Num iPhone, o modo limitado e «Começar do zero» são o caminho normal de entrada.

| Largura | Mudanças |
|---|---|
| ≥ 1280 | coluna 720 px (840 no passo Despesas); indicador de passos com os 6 nomes; contas em duas linhas (nome; tipo + saldo) |
| 1024–1279 | igual, com o `--pad-page-x` de 1024 |
| 768–1023 | indicador de passos só com a linha «Passo 3 de 6 · Despesas» e os segmentos; contas em duas linhas (nome; tipo + saldo); mês e ano lado a lado continuam; o resumo do «Rever» numa coluna; o `Segmented` do tipo de conta pode partir em duas linhas sem cortar texto |
| < 768 | uma coluna, com cartões mais justos; no editor, o nome ocupa a linha: sem pega, sem × e sem contagem por grupo (mover e remover ficam no menu ⋯, que abre os grupos dentro dele); a barra de ações sem a nota «Este passo é opcional.» (diz-se na linha do passo, §3.2), e o botão principal parte em duas linhas se for preciso |
| Toque (`pointer: coarse`) | alvos de 44 px, incluindo os segmentos do indicador de passos e as ligações; sem a dica nem os atalhos de teclado |
| Zoom 200 % e texto a 200 % (WCAG 1.4.4/1.4.10) | a barra de ações deixa de ser colada ao fundo se a altura útil for < 480 px (passa para o fim do cartão), para não tapar metade do ecrã |

## 10. Acessibilidade

- **Estrutura:** um `<main>` com um `<form>` por passo (`aria-labelledby` = `h1`), `novalidate` (a validação é nossa, com as mensagens da §6). «Continuar» é `type="submit"`, por isso `Enter` num campo simples (nome da casa, vencimento) avança; nos campos de lista, `Enter` cria o item seguinte (§4.1, §5.3) e não submete.
- **Rótulos:** todos os campos têm rótulo visível ou, nas listas, um rótulo de grupo visível (`legend`, nome do grupo) e um nome acessível completo («Nome da pessoa 2», «Categoria em Casa»).
- **Nunca só a cor:** passos (forma e altura), erros (contorno 2 px + ícone + texto), linha de inserção (forma), contadores no máximo (texto).
- **Contraste:** só tokens de B (verificados na §1.8 de tokens-proposta: 0 falhas nos dois temas). A pega `⠿` usa `--color-text-muted` (≥ 4,5:1 em `--color-surface`).
- **Alvos:** botões e campos ≥ 44 px de altura; ícones `[×]`, `[⋯]` 40 × 40 px; pega 24 × 40 px (WCAG 2.5.8: ≥ 24 px).
- **Arrastar** tem sempre alternativa (§5.4). **Sem limites de tempo** (desfazer sem tempo, §5.5).
- **Sem diálogos nativos.** Este desenho não precisa de nenhum `Confirm` (tudo é desfazível ou não destrói nada); o único aviso de saída é o `beforeunload` do navegador, como no modo limitado.
- **`prefers-reduced-transparency`/`forced-colors`:** barra de ações com fundo sólido; em `forced-colors`, contornos `CanvasText` nos cartões dos grupos, na linha de desfazer e nos segmentos.
- **Avaliação:** não há auditoria feita. Antes de fechar o FE: axe nos 6 passos e nos estados de erro, percurso completo só com teclado, e com VoiceOver (Safari, modo limitado) e NVDA (Chrome/Edge). **Não afirmar conformidade sem esta avaliação.**

## 11. Privacidade e analítica

- **Analítica: nenhuma.** Nada sai do navegador: nem eventos de passo, nem tempos, nem contagens de categorias.
- As respostas vivem só na memória da página até «Criar» e depois só no ficheiro de dados (pasta ou descarregado).
- Logs: as falhas do motor registam só o tipo e os frames (já é assim em `worker_api.create`). O frontend não regista respostas.
- A frase de privacidade aparece onde já aparece (popover do indicador); o assistente não a repete.

## 12. Notas para o motor e o frontend

1. **Bloqueante para §4.9:** `worker_api.create` devolve `boot(folder, name)` e perde o `previous_backups` de `blank_workbook.create`. Juntar o número à resposta (por exemplo `{..., previous_backups: n}`), e o `WorkerTransport`/`folderStore` levá-lo até ao ecrã «Pronto». Precisa de teste (motor e paridade no frontend).
2. **A lista sugerida vive só no motor** (`DEFAULT_GROUPS`). O frontend precisa dela antes de o motor estar pronto (o passo 3 pode chegar antes). Proposta: constante no frontend com um teste de paridade que compara com o motor (como o snapshot de paridade das chamadas), em vez de uma chamada ao motor. Decisão para o Software Architect.
3. **Erros com o campo (decidido, P3):** `clean()` junta `params: {field, rule}` ao `OpError` (por exemplo `{field: "groups.2.categories.1", rule: "duplicate"}`; pontos e índices a partir de 0), com as regras de mensagens.md §3.1 (`required`, `not_text`, `invalid_chars`, `too_long`, `leading_char`, `parentheses`, `not_number`, `negative`, `duplicate`, `reserved`, `too_many`, `out_of_range`, `invalid`). A app escolhe o texto (§4.7); o `detail` fica para «Detalhes para o suporte». Precisa de teste (motor e paridade no frontend).
4. **Pasta só com cópias (decidido, Q3):** `folder_empty` passa a trazer o número de cópias de um ficheiro anterior (por exemplo `backups: n`), e o ecrã 3a avisa antes (§4.0). Sem ação para repor nesta versão.
5. **Normalização dos nomes:** o frontend implementa `normalize` como `parsing.normalize` (NFKD, sem marcas combinantes, espaços juntos, minúsculas) e a lista de nomes reservados; teste de paridade com os casos de `test_blank_workbook`.
6. **Modo limitado:** `create` corre no sistema de ficheiros em memória do worker; o ficheiro descarregado é o `data.xlsx` desse diretório, como em «Descarregar ficheiro». `previous_backups` é sempre 0.
7. **Estado novo do indicador:** «Ficheiro por criar» (pasta) e «Modo limitado · ficheiro por criar» / «Modo limitado · ficheiro por descarregar»; estão na tabela de ligar-pasta §7, linha 1c (P7).
10. **Nome da casa no indicador (P5):** o indicador mostra o nome da casa que está em `_app` quando o ficheiro o tem, e o nome da pasta quando não tem; o popover mostra os dois. Hoje o frontend não lê o nome da casa: falta trazê-lo do motor.
8. **Envio ao motor:** pessoas sem vencimento vão com `net: null`; contas sem saldo com `balance: 0`; o saldo da conta principal em `opening_available` (vazio: 0); os `groups` vão sempre explícitos (mesmo iguais à sugestão), para o que se viu ser o que se cria.
9. **Testes:** «hoje» fixado a 31 dez e a 1 jan no passo 2 (ano por omissão, ano seguinte permitido); e2e do assistente nos dois modos, em movimento reduzido (regra da app).

## 13. Critérios de aceitação

1. Numa pasta vazia, «Começar do zero» abre o passo 1 com o nome da pasta no nome da casa; em L1, «Começar do zero» abre o passo 1 com o nome vazio.
2. Até «Criar ficheiro de dados», a pasta não muda (nenhum ficheiro novo, nenhuma pasta nova); verificável com o `FileSystemDirectoryHandle` falso dos testes.
3. Os 6 passos navegam com «Continuar», «Voltar», o indicador de passos (só visitados), «Alterar» + «Voltar à revisão» e o botão «Recuar» do navegador, sem perder respostas.
4. Os passos 4 e 5 vazios mostram «Continuar sem vencimentos» / «Continuar sem preencher» e o resultado não tem vencimentos / contas; o Disponível começa em 0,00 €.
5. O editor permite mudar o nome, acrescentar, remover (com desfazer) e reordenar grupos e categorias, e mudar uma categoria de grupo, **só com o teclado** e **só com o rato**, com os anúncios da §7.
6. Todas as regras da §6 aparecem junto ao campo antes de qualquer pedido ao motor; com dados válidos do cliente, o motor nunca responde `validation` nos testes (teste de propriedade com nomes gerados).
7. Com o motor ainda a carregar, os passos 1–5 funcionam e «Criar» diz «A preparar a app… N%».
8. Os erros da §4.8 mantêm as respostas e oferecem as ações da tabela.
9. O ecrã «Pronto» mostra o aviso das cópias anteriores só com n > 0, com o singular e o plural certos (1 cópia / Guardámo-la; n cópias / Guardámo-las); o modo limitado oferece «Descarregar ficheiro» e o indicador fica em aviso se a pessoa continuar sem descarregar.
10. No ecrã «Pronto», o indicador já diz «Guardado agora mesmo» (pasta) ou «Modo limitado · ficheiro por descarregar»; na Visão geral a seguir, a barra tem a navegação completa.
11. Foco: cumpre a tabela da §7; nunca vai para o `<body>`.
12. «Reduzidas»: nada se desloca, nada abana, os vistos aparecem desenhados.
13. Sem `confirm`/`alert`/`prompt`; sem cores fora dos tokens; sem texto de folha (separador, célula, fórmula, Sumário) por omissão.
14. Nenhum pedido de rede novo; nenhuma resposta guardada no navegador.
15. Numa pasta só com cópias de um ficheiro anterior, o 3a mostra o aviso com o singular e o plural certos; sem cópias, não mostra nada.
16. «Recomeçar» limpa as respostas sem pergunta e mostra «Respostas apagadas. [Desfazer]»; «Desfazer» repõe as respostas e o passo.
17. Um erro de validação do motor (forçado nos testes) mostra o texto do catálogo pela regra e leva ao passo do campo; o `detail` não aparece no ecrã.

## 14. Texto novo (revisto pelo copywriter, 2026-12-24)

Todo o texto deste documento e do protótipo está final e igual nos dois ficheiros. As perguntas da §15 e as propostas da §16 foram decididas pelo dono a 2026-12-24. O que mudou na revisão, em resumo:

- **Uma só ação para começar:** «Começar do zero» nos dois modos (Q7). Com respostas em memória: «Continuar onde ficaste» e «Recomeçar». Evita «assistente» no texto visível, que não está no glossário.
- **Entrada 3a:** título «Pasta pronta para começar» (o de ligar-pasta), com o nome da pasta no texto.
- **Passo 2:** nome curto «Primeiro mês» (em vez de «Início», que se confunde com a página inicial) e título «Em que mês começas?». O caso de um mês que ainda não chegou deixa de prometer o que a app mostra.
- **Passo 6:** «Confirma antes de criar»; a pasta das cópias fica «lá dentro», não «ao lado»; «Primeiro mês» no resumo; «Ana: 1 234,50 € por mês».
- **Remover e desfazer:** o substantivo vem à frente («Pessoa «Ana» removida.», «Categoria «Supermercado» removida.»), para a concordância não depender do nome. Os anúncios repetem a linha de desfazer.
- **Validação:** cada nome vazio diz qual é («Escreve o nome do grupo.»); o resumo diz «Há {n} campos por corrigir.», como o genérico de `validation` no catálogo; os limites dizem todos «Podes ter até …».
- **Erros ao criar:** títulos do catálogo («Sem acesso à pasta «{pasta}»», «Não foi possível criar o ficheiro de dados»); «Não ficou nada na pasta» só onde o motor o garante (falha antes de publicar).
- **Pronto:** «Guardámo-la / Guardámo-las à parte» com singular e plural; «Ficheiro descarregado. … é este o mais recente.» (o «(1)» é uma cópia nova, não «o mesmo ficheiro»).
- **Barra de ações dos passos opcionais:** «Este passo é opcional.», para não repetir o «Podes preencher depois na app.» do texto de apoio do passo 4.
- **Contas** (revisto na #298): a ajuda da conta principal pede o saldo **antes** do vencimento e das despesas do primeiro mês, e não o de hoje, que os contaria duas vezes; não fala do Disponível, um termo que a pessoa ainda não viu. «Podes mudar este valor depois na app.» entra com a #311 (era «Não podes mudar…»). «0,00 €» com cêntimos, como nos formulários.
- **Nome da casa:** volta «Aparece no topo da app.» (P5, decidido 2026-12-24: o nome da casa aparece no indicador da pasta).
- **Decisões de 2026-12-24 (texto novo):** aviso das cópias de um ficheiro anterior no 3a (Q3); «Respostas apagadas. [Desfazer]» e «Respostas repostas.» (Q6); o aviso do motor no «Rever» com o texto do catálogo (P3).
- «Remover» está certo em todo o assistente (voz.md §5: tira de uma lista; nada é apagado de um ficheiro). «Apagar» só em «Respostas apagadas.» (Q6), porque aí se perdem dados que a pessoa escreveu.

## 15. Perguntas ao dono do produto (decididas a 2026-12-24)

Todas decididas pelo dono a 2026-12-24, como recomendado (Q7 pelo copywriter).

| # | Pergunta | Decisão |
|---|---|---|
| Q1 | **Disponível vs. conta principal.** O ficheiro novo abre o Disponível a 0 e põe o saldo de uma «Conta à ordem» em «Outras contas» (Património). O glossário definia o Disponível como «o que tens na conta principal». | **Decidido (dono, 2026-12-24):** fica assim na primeira versão, com a nota da §4.5. Abre-se uma issue para o motor aceitar um saldo inicial do Disponível; nessa altura, o passo 5 ganha «Quanto tens hoje na conta onde recebes o vencimento?». Glossário revisto (P1). **Feito na #298**, com o saldo no início do primeiro mês em vez do de hoje (§4.5; confirmado pelo dono, 2026-12-24). |
| Q2 | Tipo de conta por omissão: «Conta poupança» ou nenhum (obrigar a escolher)? | **Decidido (dono, 2026-12-24):** «Conta poupança». |
| Q3 | Pasta só com cópias de um ficheiro anterior: dizer só no fim, ou avisar já no 3a e oferecer «Abrir a cópia mais recente»? | **Decidido (dono, 2026-12-24):** avisar já no 3a (o motor passa a contar as cópias, §12.4), sem a ação de repor nesta versão. Texto na §4.0. |
| Q4 | Em dezembro, sugerir «janeiro do ano seguinte» como atalho? | **Decidido (dono, 2026-12-24):** não na primeira versão. Rever com os testes. |
| Q5 | Sem toast ao entrar na app depois do assistente; o toast de ligar-pasta §3 fica só para quem abre um ficheiro que já tinha? | **Decidido (dono, 2026-12-24):** sim, sem toast. |
| Q6 | «Recomeçar» limpa as respostas sem perguntar, ou pede confirmação com o `Confirm`? | **Decidido (dono, 2026-12-24):** sem pergunta, com a linha de desfazer «Respostas apagadas. [Desfazer]» (§4.0). |
| Q7 | Nome da ação: o mesmo nos dois modos? | **Decidido (copywriter, 2026-12-24):** «Começar do zero» nos dois modos (já está no catálogo, `file_invalid`). ligar-pasta §5.2 alinhado (P6). |

## 16. Propostas para os documentos canónicos (decididas a 2026-12-24)

Decididas pelo dono a 2026-12-24 e aplicadas como decisões datadas no topo de cada documento.

| # | Onde | Decisão (dono, 2026-12-24) | Estado |
|---|---|---|---|
| P1 | glossario.md §3, «Disponível» | Definição nova: «O que sobra de cada mês, já descontadas as despesas e o que puseste de parte. Num ficheiro novo, começa em 0,00 €.» Revê-se quando o motor aceitar um saldo inicial (Q1). | Feito; revista na #298 |
| P2 | glossario.md §4, «Tipo de conta»; mensagens.md, linha `accounts.py:382` (hoje `:200`) | Os tipos visíveis são os do ficheiro: «Conta à ordem», «Conta poupança», «Investimento». Saem «conta como» e «Outra». Texto do erro: «Escolhe o tipo da conta: Conta à ordem, Conta poupança ou Investimento.» | Feito |
| P3 | mensagens.md §3 e §3.1; §4.7 e §12.3 deste documento | O motor envia `params.field` + `params.rule`; a app escolhe o texto no catálogo (§3.1, por regra); o `detail` fica só em «Detalhes para o suporte». Sem código novo. | Feito no texto; falta o motor e o frontend |
| P4 | §4.2 deste documento | A app mostra o ano de início vazio até o primeiro mês chegar. O texto «Este mês ainda não chegou.» chega e não promete mais. | Feito |
| P5 | §4.1 deste documento e o protótipo; ligar-pasta §7 | O nome da casa aparece no indicador da pasta (o popover mostra também a pasta). Volta a ajuda «Aparece no topo da app.». | Feito no texto; falta o frontend (§12.10) |
| P6 | ligar-pasta §3 (3a) e §5 (L1) | 3a com [Começar do zero] e [Abrir ficheiro de dados] e o aviso das cópias anteriores; o nome da casa passa para o passo 1. L1 com [Começar do zero]. | Feito |
| P7 | ligar-pasta §7, linha 1c | «Ficheiro por criar», «Modo limitado · ficheiro por criar» e «Modo limitado · ficheiro por descarregar», com os popovers da §3.3 e da §4.9. | Feito |
| P8 | mensagens.md §4 | Textos novos do assistente no catálogo (entradas, cópias anteriores, desfazer, erros ao criar, «Pronto», indicador). Nenhum código de erro novo. | Feito |
| P9 | glossario.md §1 | Termo novo «cópias de um ficheiro anterior». O ecrã «Pronto» mantém «dentro da pasta das cópias de segurança»: o glossário continua a evitar «backups», e «anteriores» é o nome que a pessoa procura no computador. | Feito |
