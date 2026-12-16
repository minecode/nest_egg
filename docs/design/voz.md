# Voz e tom — Pé-de-meia (DW-1)

> Para: dono do produto e programadores do frontend. Estado: **aprovado (2026-12-15)**; alterações seguintes entram como decisões datadas no topo.
> Termos: ver [glossario.md](glossario.md). Mensagens concretas: ver [mensagens.md](mensagens.md).

**Decisões do dono**
- **2026-12-16: separador de milhares.** No dinheiro, os milhares separam-se com o espaço que não parte a linha (U+00A0, o que o `Intl` pt-PT já produz) e agrupam-se sempre, mesmo com 4 dígitos (`1 234,50 €`). Substitui o «espaço fino» da tabela de formatos. Medido com a Plus Jakarta Sans: o espaço fino (U+202F) cola os algarismos, e o U+2009 deixa partir um valor entre linhas.
- **2026-12-16: listas.** Nas listas de nomes, os itens separam-se por vírgulas e o último entra com «e», sem vírgula antes do «e»: «Ana, Bruno e Carla». Monta-se sempre com `Intl.ListFormat('pt-PT', { type: 'conjunction' })`, nunca à mão.

## 1. Quem somos a falar

| Princípio | Quer dizer | Exemplo |
|---|---|---|
| **Claro antes de completo** | Uma ideia por frase. O pormenor vai para "Saber mais" ou para Avançado. | "Despesa adicionada." e não "Despesa adicionada a Supermercado (mar 2026) → F12 · 214 fórmulas recalculadas" |
| **Fala da casa, não do ficheiro** | Dinheiro, contas, vencimentos. Nunca separadores, células, fórmulas. | "Guardado." e não "Escrito no separador Despesas 26" |
| **Calmo e honesto** | Sem alarmismo, sem promessas que não podemos cumprir, sem cadeados decorativos. | "Não foi possível guardar. As tuas alterações continuam aqui." |
| **Próximo, sem ser fofo** | Trata por tu, sem pontos de exclamação, sem emojis, sem trocadilhos. | "Pronto. Já podes adicionar a primeira despesa." |
| **O utilizador decide** | Explicamos as consequências; não decidimos por ele quando há dados em jogo. | "Esquecer esta pasta? Os ficheiros ficam no teu computador." |

## 2. Tu ou você — decisão: **tu**

| Evidência / razão | |
|---|---|
| A UI atual já usa **tu** de forma consistente | "Indica um valor diferente de 0" (`Income.tsx:104`), "As tuas alterações perdem-se" (`IrsTables.tsx:124`), "Clica num valor" (`Expenses.tsx:75`), "Escolhe um ficheiro" (`main.py:90`) |
| A frase de privacidade proposta usa "Os teus dados" | Mudar obrigava a reescrever tudo |
| Produto doméstico, marca informal ("Pé-de-meia") | Em pt-PT, **você** soa distante ou mesmo rude a muita gente; a 3.ª pessoa formal ("o utilizador deve") é pesada |
| Risco | Utilizadores mais velhos podem preferir tratamento formal → mitigar com tom respeitoso, nunca brincalhão. A validar nos testes com utilizadores (DW-3/DW-4). |

**Exceção:** textos legais (termos, política de privacidade) seguem o registo que o jurista indicar.
**A app fala de si** na 3.ª pessoa nas promessas ("…não são enviados para os servidores do Pé-de-meia"), para não haver dúvida sobre quem promete. Usa **nós** em textos explicativos, conta, faturação e suporte ("Recebemos o teu pagamento", "os nossos servidores registam…").

## 3. Formatação pt-PT

Usar sempre `Intl` com `pt-PT` (já existe `fmt` em `frontend/src/api.ts:459-473`). Nunca formatar à mão.

| Tipo | Regra | Exemplo certo | Errado |
|---|---|---|---|
| Dinheiro | símbolo depois, com espaço; vírgula decimal; espaço sem quebra (U+00A0) nos milhares | `1 234,50 €` · `12 345,67 €` | `€1,234.50`, `1.234,50€`, `EUR 1234.5` |
| Agrupar milhares | `Intl` pt-PT **não agrupa números de 4 dígitos** (`1234,50 €`). Proposta: `useGrouping: 'always'` em todos os valores monetários, para as colunas alinharem | `1 234,50 €` | `1234,50 €` ao lado de `12 345,67 €` |
| Negativos | sinal menos antes do número, sem parênteses; reembolsos a verde **e** com sinal (nunca só a cor) | `−80,00 €` | `(80,00 €)`, `80,00 €` só em vermelho |
| Valores curtos (gráficos) | `notation: 'compact'` só em eixos e etiquetas de gráfico; nunca em tabelas ou formulários | `12,3 mil €` | `12.3K` |
| Cêntimos | sempre 2 casas em tabelas e formulários; em frases pode arredondar ao euro se for estimativa ("cerca de 300 €") | `48,00 €` | `48 €` numa tabela |
| Percentagens | vírgula decimal, sem espaço antes de `%`; 1 casa por omissão, 2 só no IRS | `12,5%` | `12.5 %` |
| Pontos percentuais | por extenso | `1 ponto percentual` | `1 p.p.` |
| Datas completas | `3 de dezembro de 2026` | | `12/3/2026`, `2026-12-03` |
| Datas curtas | `3 dez` · `3 dez 2026` (tabelas, extrato) | | `03/12` sem contexto de mês |
| Meses (nome) | minúscula: `dezembro`, abreviado `dez` (sem ponto) | `março de 2026`, `mar 2026` | `Março`, `Mar.`, `03/2026` |
| Mês + ano em títulos | `março de 2026` | | `2026-03`, `mar 26` |
| Horas | 24 h, dois pontos | `14:05` | `2:05 PM`, `14h05` |
| Tempo relativo | `agora mesmo` (<1 min) · `há 3 min` · `há 2 h` · `hoje às 09:12` · `ontem às 18:20` · `a 12 dez` | | `há 0 minutos` |
| Plurais | nunca `(s)`; usar `Intl.PluralRules` ou função `plural()` | `1 despesa` · `3 despesas` | `3 despesa(s)`, `mês(es)` |
| Números inteiros | `Intl` | `1 250 movimentos` | `1250 movimentos` |
| Aspas | aspas angulares para nomes citados | `«Casa Silva»` | `"Casa Silva"`, `“Casa Silva”` misturados ⚠ decisão: ver Perguntas |
| Ano | 4 dígitos sempre | `2027` | `27`, `AA` |

## 4. Maiúsculas

| Regra | Certo | Errado |
|---|---|---|
| Títulos, botões, menus, separadores: só a primeira letra | `Importar extrato`, `Esquecer esta pasta` | `Importar Extrato` |
| Nomes próprios e marcas | `Excel`, `Google Sheets`, `Chrome`, `IRS`, `Segurança Social` | `excel` |
| Meses e dias da semana | minúscula | `Dezembro` |
| Nomes de categorias/contas do utilizador | como o utilizador escreveu | — |
| Siglas | só as conhecidas: `IRS`, `IBAN`, `PDF`, `MB WAY`. Por extenso: `SS` → `Segurança Social` | `Taxa SS` |

## 5. Botões e ações

| Regra | Certo | Errado |
|---|---|---|
| Verbo primeiro, no infinitivo, + objeto quando não é óbvio | `Adicionar despesa`, `Guardar vencimento`, `Escolher pasta` | `Nova despesa`, `OK`, `Sim` |
| O botão principal repete o verbo do título | Título "Apagar objetivo?" → `Apagar objetivo` / `Cancelar` | `Sim` / `Não` |
| **Guardar** (não "Gravar") | `Guardar` | `Gravar` (hoje em ~15 sítios) |
| **Apagar** = destrói dados que o utilizador criou (pode desfazer-se) | `Apagar despesa` | `Remover despesa` |
| **Remover** = tira de uma lista; os dados continuam noutro sítio | `Remover da lista` | — |
| **Esquecer** = só para a pasta | `Esquecer esta pasta` | `Apagar workspace` |
| Estado a decorrer: gerúndio pt-PT "A …" + reticências | `A guardar…`, `A ler o extrato…` | `Guardando…`, `Loading` |
| Desativado: dizer porquê (tooltip ou texto ao lado) | "Escreve um valor para continuar" | botão cinzento sem explicação |
| `+` só em ícones; o texto não leva "+" | `Adicionar categoria` | `+ Nova tabela` |
| Links que levam a outro sítio: substantivo ou "Ver …" | `Ver em Despesas` | `Clica aqui` |

## 6. Confirmar ou desfazer

Regra: **se dá para desfazer de forma fiável, não perguntes — faz e oferece "Desfazer".** Perguntar só quando não há volta atrás ou o impacto é largo.

| Situação | Padrão | Exemplo |
|---|---|---|
| Adicionar, editar, mover uma despesa/receita | Sem confirmação. Toast com **Desfazer** que nomeia a ação | "Despesa de 48,00 € adicionada a Supermercado. **Desfazer**" |
| Apagar um item | Sem confirmação. Toast com Desfazer | "Compra de 12,40 € apagada. **Desfazer**" |
| Ação que muda muitos meses ou o ficheiro todo (apagar pessoa, aplicar tabela IRS, acompanhar contas em separado, preparar ano) | Diálogo de confirmação **com o impacto em números** + Desfazer depois | "Apagar «Ana»? Os vencimentos dela em 3 anos deixam de contar. Podes desfazer logo a seguir." |
| Repor uma cópia | Confirmação; dizer que se faz uma cópia do estado atual antes | "Repor a cópia de hoje às 09:12? Antes guardamos uma cópia do que tens agora." |
| Esquecer pasta | Confirmação; dizer que não apaga ficheiros | — |
| Sair com alterações por descarregar (modo limitado) | Aviso do navegador + banner persistente | "Tens 3 alterações por descarregar." |

**Toast:** fica até 10 s, pára com o rato ou o foco em cima, o Desfazer desfaz **essa** ação (não "a última"); nunca em toasts de erro (FE-7). Sem `confirm()` nativo (DW-2).

## 7. Mensagens de erro

Estrutura: **o que aconteceu → (porquê, se ajudar) → o que fazer**. Máximo 2 frases + 1 ação.

| Parte | Regra | Exemplo |
|---|---|---|
| O que aconteceu | Factual, sem culpar ("Escreveste mal") nem dramatizar ("Erro fatal") | "Não foi possível guardar." |
| Porquê | Só se o utilizador puder agir; em palavras da casa | "O navegador deixou de ter acesso à pasta «Casa Silva»." |
| O que fazer | Um botão ou um passo | **Dar acesso outra vez** |
| Tranquilizar quando é verdade | Dizer o que não se perdeu | "As tuas alterações continuam aqui." |
| Validação em formulário | Junto ao campo, no infinitivo ou imperativo curto | "Escreve um valor diferente de 0." |
| Detalhe técnico | Escondido em "Detalhes para o suporte" (código de erro + versão), nunca no texto principal | `Código: write_failed · versão 2027.01.3` |

Códigos estáveis e texto de cada um: [mensagens.md §3](mensagens.md#3-códigos-de-erro-do-motor).

## 8. Padrões proibidos no texto por omissão

| Proibido | Porquê | Alternativa |
|---|---|---|
| Referências a células, colunas, linhas ou separadores (`F12`, `A5/B5/C5`, `coluna Investimento do Sumário`, `separador «Movimentos contas»`) | Interna do ficheiro; assusta quem não usa Excel | Falar do conceito; detalhe em Avançado › Onde fica no ficheiro |
| Sintaxe de fórmulas (`=SUM(…)`, `+N("nota")`, `SUMIFS`, `IF(…)`) | idem | "descrição", "compras" |
| "Sumário", "folha", "template", "fonte de dados" | idem | "os teus dados", "ficheiro de dados", "modelo" |
| Contagens técnicas ("214 fórmulas recalculadas", "→ F12") | Não ajudam a decidir nada | Nada, ou o efeito ("O Disponível passou a 1 250,00 €") |
| Inglês (`workspace`, `backend`, `browser`, `download`, `upload`, `template`, `y/n`) | Público pt-PT não técnico | Glossário |
| Nomes de classes de exceção, `statusText`, JSON, IDs internos (`ws_id`, `a_partir`) | Engenharia | Mensagem pelo código de erro |
| Nomes de bancos/corretoras como valores por omissão (Trade Republic, XTB, Revolut, Millennium) | São do autor, não do utilizador (P0-7) | Perguntar ao utilizador |
| Pedir que enviem ficheiros ou extratos ("Envia-me um exemplo do teu banco") | Contraria a promessa de privacidade | "Diz-nos qual é o teu banco" (sem anexar dados) |
| "Seguro", "encriptado", "100% privado", cadeados decorativos | Promessas não verificáveis; legal | Frase de privacidade aprovada |
| Jargão fiscal sem explicação (retenção, titulares, duodécimos, parcela a abater) | Utilizadores não sabem IRS | Glossário §5 |
| `(s)` nos plurais, `!`, emojis, CAPS | Desleixo/ruído | §3, §1 |

## 9. Perguntas em aberto (para o dono do produto)

| # | Pergunta | Proposta |
|---|---|---|
| V1 | Aspas: angulares `«»` (norma pt-PT) ou curvas `“”` (as que o código usa hoje)? | **Decidido (2026-12-15): `«»`** |
| V2 | Forçar o agrupamento de milhares em 4 dígitos (`1 234,50 €`) contra o padrão `Intl` pt-PT (`1234,50 €`)? | **Decidido (2026-12-15): sim, em dinheiro** |
| V3 | "Salário" em vez de "Vencimento" no menu e nos formulários? | **Decidido (2026-12-15): mantém-se "Vencimento"** |
| V4 | Validar o "tu" com 5 utilizadores acima dos 55 anos nos testes de DW-3/DW-4 | Sim |
