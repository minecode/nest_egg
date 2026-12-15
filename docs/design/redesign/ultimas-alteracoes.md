# Últimas alterações — especificação

> Para: dono do produto, frontend e motor. Estado: **proposta para implementação** (decisão do dono do produto de 2026-12-15: manter o toast "Desfazer" **e** acrescentar um histórico).
> Protótipo: [direcao-b.html](direcao-b.html) (indicador da pasta › "Ver todas e repor", ou Definições). Na barra do protótipo, "Histórico" simula os estados *vazio*, *a carregar* e *erro*; "A próxima gravação falha" simula uma reposição que falha.
> Termos: [glossário](../glossario.md) ("cópia de segurança", "Repor esta cópia", "pasta", "ficheiro de dados"). Movimento: [movimento.md](movimento.md). Tokens: [tokens-proposta.md](tokens-proposta.md).

## 1. Problema e objetivo

- **Problema:** o toast "Desfazer" dura 10 s. Quem só repara num engano mais tarde (por exemplo, apagou a despesa errada ontem) hoje não tem forma simples de voltar atrás. As cópias de segurança já existem na pasta, mas são ficheiros com nomes técnicos e ninguém sabe qual escolher.
- **Objetivo:** mostrar as últimas alterações **com nome e hora**, e deixar repor o ficheiro como estava **antes de uma alteração escolhida**, com confirmação clara e sem perder nada (a própria reposição pode ser desfeita).
- **Para quem:** toda a gente. Sobretudo quem tem receio de "estragar" o ficheiro. Hipótese a validar: saber que é possível voltar atrás baixa a ansiedade e aumenta a vontade de registar.

## 2. Factos técnicos em que o desenho assenta

| Facto | Fonte | Consequência no desenho |
|---|---|---|
| Cada gravação cria **uma** cópia de segurança em `backups/` | `backend/app/storage.py` (`backup`) | 1 alteração guardada = 1 linha no histórico |
| Guardam-se **20** cópias; as mais antigas são apagadas | `KEEP_BACKUPS = 20` | Rodapé: "7 de 20 cópias… as mais antigas são apagadas automaticamente" |
| Existem **Desfazer** e **Refazer** (`/undo`, `/redo`, `backups/redo/`) | `storage.py`, `main.py` | O toast e `Ctrl`+`Z` usam o Desfazer do motor. Uma alteração desfeita fica na lista como **desfeita**, com **Refazer** |
| Uma escrita nova **apaga** o que se podia refazer | `clear_redo` | As linhas "desfeita" desaparecem na próxima gravação; a confirmação de reposição avisa |
| Repor tem de criar uma cópia **antes** de repor (DW-7) | decisão | A reposição é ela própria uma linha do histórico e pode ser desfeita |
| **Hoje, as cópias não guardam o nome da ação** (só a data no nome do ficheiro) | `_snapshot_name` | **Dependência nova** (§8): guardar o rótulo de cada cópia |

## 3. Onde vive — nos dois sítios, com papéis diferentes

| Sítio | Mostra | Pode repor? | Porquê |
|---|---|---|---|
| **Popover do indicador da pasta** (topo, sempre visível) | As **3** últimas alterações (só leitura) e o botão **Ver todas e repor** | Não | O indicador é a superfície de confiança: "está guardado, e estas foram as últimas coisas". Um popover pequeno, que fecha ao clicar fora, não é sítio para uma ação com consequências. |
| **Definições › Ficheiro e cópias › Últimas alterações** | A lista completa (até 20 + as desfeitas), com **Repor para antes disto** em cada linha e **Refazer** na desfeita mais recente | Sim | Página estável, com espaço para explicar e confirmar. É também onde está o resto da gestão da pasta. |

O botão "Ver cópias de segurança" do popover (estado *Guardado* e *Cópia criada*) leva ao mesmo sítio. Ao chegar, a página desce até ao título "Ficheiro e cópias · Últimas alterações" e o foco vai para ele.

## 4. Anatomia de uma linha

```
[ícone]  Despesa adicionada: Supermercado, 42,30 € em março        [Repor para antes disto]
         hoje, 14:05
```

- **Ícone por tipo** (24 px, dentro de um quadrado de 34 px com fundo `primary-soft`): adicionar `+`, alterar lápis, apagar `×`, vencimento/receita seta de entrada, alteração no Excel ficheiro com lápis, reposição seta circular. O ícone é decorativo (`aria-hidden`); o texto diz tudo.
- **Rótulo** (peso 600): o que aconteceu, em linguagem da casa (§5).
- **Hora** (13 px, `text-muted`): `hoje, 14:05` · `ontem, 19:40` · `12 dez, 09:05` · com mais de um ano, `12 dez 2025, 09:05`. Dentro de `<time datetime="…">`.
- **Etiquetas** de estado, em texto (nunca só cor): **desfeita** (pode refazer-se), **anulada pela reposição das 14:24** (a linha continua a existir como cópia, mas deixou de contar).
- **Ação:** botão secundário pequeno "Repor para antes disto" com `aria-label` completo ("Repor o ficheiro para antes de: Despesa adicionada: Supermercado, 42,30 € em março, hoje, 14:05"). Na desfeita mais recente, "Refazer". As outras desfeitas não têm botão.
- Ordem: **mais recente primeiro**. Lista `<ul>` com `aria-label="Últimas alterações, da mais recente para a mais antiga"`.

## 5. Como se nomeiam as alterações

Regra: **"{O que aconteceu}: {onde}, {quanto} em {mês}"**. Mês por extenso; ano só se não for o ano em curso; valores com `Intl` pt-PT; termos do glossário. Sem nomes de separadores, células ou fórmulas.

| Ação | Rótulo |
|---|---|
| Adicionar despesa | Despesa adicionada: Supermercado, 42,30 € em março |
| Alterar despesa | Despesa alterada: Eletricidade e gás, novembro (de 76,20 € para 81,47 €) |
| Mudar despesa de mês/categoria | Despesa mudada: 42,30 € de Supermercado (março) para Restaurantes e cafés (abril) |
| Apagar despesa | Despesa apagada: Restaurantes e cafés, 18,50 € em novembro |
| Copiar despesa para outro mês | Despesa copiada: Renda da casa, 850,00 € para janeiro de 2027 |
| Vencimento | Vencimento guardado: Ana, 1 780,00 € em dezembro (no modo bruto: "… 2 300,00 € bruto, 1 712,40 € líquido …") |
| Receita | Receita adicionada: 120,00 € em maio |
| Contas | Saída de 500,00 € da conta Poupança em junho · Movimentos guardados em 3 contas |
| Objetivos | Objetivo criado: Férias no Algarve, 1 500,00 € |
| Categorias | Categoria criada: Obras na cozinha (Extraordinária) |
| Importar extrato | Extrato importado: 37 movimentos de março |
| Definições guardadas no ficheiro | Situação de IRS alterada (só no modo bruto) · Passou a usar vencimento líquido |
| Alteração fora da app | Passou a usar-se a versão do ficheiro alterada no Excel |
| Reposição | Ficheiro reposto para antes de «Despesa apagada: Restaurantes e cafés, 18,50 € em novembro» |
| Várias alterações numa só gravação | Rótulo da ação principal + "e mais 2 alterações" |
| **Sem rótulo** (cópias antigas, rótulo perdido ou ilegível) | Alteração guardada às 14:05 |

Máximo de ~90 caracteres visíveis; o resto corta com reticências no ecrã mas fica completo no `aria-label` e na confirmação.

## 6. Repor para antes de uma alteração

### 6.1 O que quer dizer
"Repor para antes de X" = pôr o ficheiro de dados como estava **na cópia criada quando X foi guardado** (o estado imediatamente antes de X). X e tudo o que veio depois deixam de contar.

### 6.2 Fluxo
1. Na lista, **Repor para antes disto** numa linha.
2. Abre o diálogo de confirmação (modal, `<dialog>`; o foco começa em **Cancelar**).
3. **Repor ficheiro** → o botão passa a "A repor…" e o indicador da pasta a "A guardar…".
4. O motor: (a) faz uma cópia de segurança do estado atual (DW-7), (b) substitui o ficheiro pela cópia escolhida, de forma atómica, (c) apaga o que se podia refazer.
5. Sucesso: o botão mostra "Reposto" com um visto, o diálogo fecha, o indicador volta a "Guardado agora mesmo", entra uma linha nova no topo ("Ficheiro reposto para antes de «X»"), as linhas afetadas ganham a etiqueta "anulada pela reposição das HH:MM", e aparece o toast **"Ficheiro reposto para antes de «X». Guardámos uma cópia do estado anterior."** com **Desfazer** (10 s, `Ctrl`+`Z`).
6. Desfazer a reposição = Desfazer do motor: tudo volta como estava; a linha da reposição fica "desfeita", com **Refazer**.

### 6.3 Diálogo de confirmação (texto)

> **Repor o ficheiro?**
> O ficheiro volta a ficar como estava ontem às 19:40, antes de «Despesa adicionada: Supermercado, 63,42 € em dezembro».
>
> **Deixam de contar 2 alterações:**
> • Despesa adicionada: Supermercado, 42,30 € em dezembro (hoje, 14:24)
> • Despesa adicionada: Supermercado, 63,42 € em dezembro (hoje, 10:12)
> *(se houver desfeitas)* • As alterações desfeitas deixam de poder ser refeitas.
>
> [ícone de cópia] Antes de repor, guardamos uma cópia de segurança do estado atual. Se mudares de ideias, podes desfazer a reposição.
>
> [Cancelar] [Repor ficheiro]

Decisões:
- **Botão primário, não vermelho:** a ação é reversível; o vermelho reserva-se para o que não tem volta. Isto também evita alarmar.
- **Foco inicial em Cancelar** e `Esc` fecha: um `Enter` distraído não repõe nada.
- Lista com no máximo 6 itens + "e mais N".
- Se o indicador estiver num estado que bloqueia escrita (sem acesso à pasta, por autorizar, alterado fora da app), o botão "Repor para antes disto" mostra um toast com o motivo e não abre o diálogo.

### 6.4 Se a reposição falhar
- Nada muda (a substituição é atómica). Diálogo fecha; toast de erro **"Não foi possível repor o ficheiro. Nada foi alterado."**; o indicador passa a **Erro ao guardar** (persistente, `role="alert"`), com "Tentar outra vez".
- Se falhar **depois** de criada a cópia do estado atual, essa cópia fica na lista como uma linha normal (não esconder).

## 7. Estados da lista

| Estado | Quando | O que se vê | Acessibilidade |
|---|---|---|---|
| **A carregar** | Ao abrir a página, enquanto se leem as cópias da pasta (normalmente < 300 ms; só mostrar o esqueleto se passar de 300 ms) | 3 linhas-esqueleto com brilho lento; em movimento reduzido, estáticas | Contentor `aria-busy="true"` + texto escondido "A ler as cópias de segurança…" |
| **Vazio** | Pasta nova ou sem cópias | Ilustração (pasta com relógio), **"Ainda não há alterações"**, "Cada vez que guardares uma alteração, ela aparece aqui, com a hora. Se te enganares, podes voltar ao ficheiro como estava antes.", botão **Adicionar despesa** | Ilustração `aria-hidden`; título `h3` |
| **Com alterações** | Normal | Lista (§4) + rodapé "7 de 20 cópias de segurança guardadas na pasta. As mais antigas são apagadas automaticamente." e dica do `Ctrl`+`Z` | `aria-live="polite"` no contentor: entrada de linha nova é anunciada uma vez |
| **Erro ao ler** | Sem acesso à pasta, cópia danificada, rótulos ilegíveis em massa | Banner: **"Não foi possível ler as cópias de segurança."** "A pasta pode estar sem acesso ou uma cópia pode estar danificada. Os teus dados atuais não foram afetados." + **Tentar outra vez** | `role="alert"` |
| **Parcial** | Algumas cópias sem rótulo ou ilegíveis | Linhas normais; as sem rótulo dizem "Alteração guardada às HH:MM"; as ilegíveis não mostram "Repor" e dizem "Esta cópia não pode ser lida" | — |
| **Modo limitado** (Safari/Firefox) | Não há pasta | Não há histórico: "Neste navegador não há cópias de segurança. Descarrega o ficheiro de vez em quando." | — |

No popover, os mesmos estados em versão curta ("A ler as cópias de segurança…", "Ainda não há alterações nesta pasta.", "Não foi possível ler as cópias de segurança.").

## 8. Dependências e riscos (para o motor e o frontend)

1. **Rótulo por cópia (novo).** Proposta: um ficheiro lateral `backups/alteracoes.json` com `{ "ficheiro": "data-20261215-140512-123456.xlsx", "acao": "despesa.adicionar", "rotulo": "Despesa adicionada: …", "quando": "2026-12-15T14:05:12" }`, escrito na mesma operação atómica da cópia. Se faltar ou estiver corrompido, usa-se o rótulo genérico. **Não** pôr o rótulo no nome do ficheiro (acentos, comprimento, privacidade em sincronizações). Alternativa a avaliar: propriedade personalizada dentro do próprio `.xlsx` da cópia (mais lenta de ler).
2. **Privacidade:** os rótulos contêm valores e categorias. Ficam na pasta do utilizador, como os dados; nunca vão para os servidores (frase de privacidade mantém-se verdadeira).
3. **Repor = escrita normal:** passa pelo mesmo caminho (cópia antes, `clear_redo`, deteção de "alterado fora da app", bloqueio de outras janelas).
4. **Rodar as 20 cópias:** a reposição cria uma cópia; se já houver 20, a mais antiga sai. A confirmação não precisa de o dizer (o rodapé já explica), mas o teste tem de o cobrir.
5. **Testes:** repor antes da mais antiga; repor e desfazer; repor com desfeitas pendentes; falha a meio; rótulos em falta; 20 cópias + 1; teclado completo; leitor de ecrã anuncia sucesso uma só vez.

## 9. Teclado e leitores de ecrã

- `Tab` percorre as linhas pelos botões "Repor para antes disto"/"Refazer" (o resto da linha é texto).
- `Ctrl`+`Z` / `Ctrl`+`Shift`+`Z` (fora de campos): Desfazer / Refazer a última alteração, em qualquer página (proposta; hoje o protótipo só liga `Ctrl`+`Z` ao toast).
- Depois de fechar a confirmação, o foco volta ao botão que a abriu (ou ao título da secção, se a linha mudou).
- Mensagens de sucesso via toast (`role="status"`); falhas via `role="alert"`.

## 10. Movimento (resumo; detalhe em movimento.md)

| O quê | Completo | Reduzido |
|---|---|---|
| Linha nova no topo | entra de cima (10 px) + realce 1,8 s; as outras descem (FLIP) | aparece; realce estático 1,6 s |
| Confirmação | diálogo B (escala .92→1, mola curta) | só opacidade |
| Botão "Repor ficheiro" | "A repor…" → visto desenhado "Reposto" | troca de texto; visto já desenhado |
| Esqueleto | brilho lento 1,6 s | estático |
| Estado vazio | entra 8 px; o ponteiro do relógio dá ¼ de volta, 1 vez | aparece |

## 11. Métricas sugeridas (sem dados financeiros)

Contagens anónimas, se e quando houver telemetria aprovada (DW-12): aberturas da página, reposições confirmadas vs. canceladas, reposições desfeitas em menos de 1 min (sinal de confusão), falhas. Nunca rótulos nem valores.

## 12. Perguntas abertas

1. ~~Rótulos em `backups/alteracoes.json` ou dentro de cada cópia?~~ **Decidido (2026-12-15): `backups/alteracoes.json`.**
2. Mostrar também um botão "Descarregar esta cópia" por linha? Útil para suporte; aumenta a densidade. Proposta: só num menu "…" numa fase seguinte.
3. `Ctrl`+`Z` global (fora do toast) — confirmar que não colide com atalhos do navegador nas grelhas editáveis.
