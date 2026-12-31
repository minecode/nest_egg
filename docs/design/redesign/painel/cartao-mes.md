# Visão geral › Geral: o cartão do mês (#200)

> Para: dono (decisão), frontend, copywriter. Estado: **decidido pelo dono, 2026-12-18 (opção B)**. Implementado na #200.
> Maqueta: [cartao-mes.html](cartao-mes.html), autónoma (tokens e letra embutidos, sem rede). Os botões mudam o tema (claro/escuro) e o tamanho do cartão (janela 1280 × 650 ou 1920 × 960); `?opt=A|B|C` mostra só uma opção. Fonte: `src/cartao-mes.src.html`; gera-se com `python3 src/build_cartao.py`.
> Base: o pedido do dono («não está muito boa»), as decisões do `painel.md` (§3.4 grelha, decisões 14 e 20, nota de 2026-12-18 na §7.3), o resumo do UX research do mesmo dia (perguntas 1–5, critérios C1–C8, testes T1–T3), o `MonthBody` atual (`Overview.tsx`) e a captura a 1280 × 650.
> **Só valores sintéticos.**

> **Só a despesa prevista (2026-12-18, #211; [ADR-0006](../../../adr/0006-datas-nos-itens-e-fundo-de-emergencia.md), decisão 13), prevalece sobre o que está abaixo:** o mês habitual deixa de existir. O cartão compara o **total** do mês com a despesa prevista («Total face ao previsto de X», «X acima/abaixo do previsto», «Dentro do previsto»); cada categoria tem a sua previsão pela mesma regra do total (média dos 12 meses anteriores, extraordinárias incluídas; desde 2026-12-29 os meses que faltam contam com a sua previsão, ADR-0006, decisão 15), e as linhas «acima/abaixo» usam o limiar máx.(10 €, 5 % da despesa prevista). No painel do mês, a coluna «Habitual» passa a «Previsto» e as extraordinárias entram na previsão. Sem previsão, o estado é «Sem previsão» e a explicação «Ainda não há despesa prevista para comparar.», sem barra nem linhas. Onde abaixo se lê «habitual» ou «mês habitual», lê-se «previsto».
>
> **Decisões do dono (2026-12-18)**: prevalecem sobre tudo o que está abaixo.
> 0. **Mais recente (2026-12-18, #201), prevalece sobre a decisão 4:** o estado tem cor de acordo com a situação: **abaixo do habitual a verde** (positivo, seta para baixo, `--color-positive-on-sunken`), **acima a vermelho** (negativo, seta para cima, `--color-negative`); «Dentro do habitual» mantém o visto. O estado mostra a diferença em euros: «108,28 € abaixo do habitual» / «38,20 € acima do habitual» (`paceText`). Por baixo da barra, «Mais acima: {categoria} +X €» e «Mais abaixo: {categoria} −X €», cada uma a partir do limiar da R4 e em qualquer estado; a explicação «O mês ainda não acabou…» sai do cartão e fica no painel do mês. O título do cartão passa a «DESPESAS MENSAIS». A cor nunca vai sozinha: há sempre a palavra e o ícone.
> 1. **Opção B «Conta e comparação».**
>    - Coluna da esquerda: «Despesas regulares» com o número; «+ X € de extraordinárias» ou «+ 0,00 € de extraordinárias»; um traço; «Total» com o número. Os dois números têm o mesmo tamanho.
>    - Coluna da direita: uma caixa «Regulares face ao mês habitual de X», com o estado, a barra e a explicação.
> 2. **Nomes:** exatamente **«Total»** (não «Total do mês») e **«Despesas regulares»**. «habitual» só na referência. O painel do mês usa os mesmos nomes nas linhas: «Despesas regulares» / «Extraordinárias» / «Total». Substitui a R1 e o «Total do mês» da opção B.
> 3. **Limiar da frase da categoria (R4): máx.(10 €, 5 % do mês habitual)**, nunca com «Abaixo».
> 4. **Ícone de «Abaixo» (R5):** relógio, na cor do texto secundário.
>
> Sem histórico, o estado é «Sem comparação» e a explicação «Ainda não há meses anteriores para comparar.». Implementado na #200.

## 1. O que está mal hoje (Confirmado na captura e no código)
1. **Dois «habitual» com sentidos diferentes.** «Despesa habitual 575 €», «Abaixo do habitual», «mês habitual 683 €»: o valor gasto e a referência têm o mesmo nome. A decisão 20 reserva «habitual» para a referência.
2. **«Abaixo» lê-se como boa notícia.** A meio do mês, o estado é quase sempre «Abaixo», porque a referência é o mês inteiro. A nota que o explica fica duas linhas abaixo, em letra pequena, depois da frase da categoria.
3. **Não se percebe de que número é a barra.** A barra está só debaixo do número da esquerda, e a coluna da direita fica vazia por baixo do número. O cartão fica desequilibrado e a barra pode ler-se contra o total.
4. **A frase da categoria contradiz o estado.** «Mais do que o habitual: X, +6,62 €» aparece ao lado de «Abaixo». O limiar de 0,50 € é ruído.
5. **Densidade:** 7 elementos de texto, 3 em letra pequena, sem uma ordem de leitura clara.

## 2. Regras comuns às três opções
Vêm do resumo do UX research. As opções só diferem na disposição, e cada regra pode adotar-se sozinha.

| # | Regra | Porquê |
|---|---|---|
| R1 | **Nomes: «Despesas regulares» e «Total do mês».** «habitual» só na referência («mês habitual: 683,38 €»). **Decisão do dono**, porque o copywriter propôs «Despesa habitual» / «Despesa total». | C1, C8, decisão 20. «Total do mês» já existe (Despesas, §3.4) |
| R2 | **A barra é só das regulares**: preenchimento = despesas regulares, marca = mês habitual, escala = máx.(habitual, regulares) × 1,1 (como hoje). O total **não tem barra**, por isso a barra não se lê contra ele. | C2, T3; a comparação continua só com as regulares (dono) |
| R3 | **Um só lugar para a explicação, sempre presente, junto ao estado.** O conteúdo segue o estado: «Abaixo» → «O mês ainda não acabou e o mês habitual é um mês completo.»; «Acima» ou «Dentro» → «Mais do que o habitual: {categoria}, +X €» se uma categoria passar a R4, senão fica vazio; sem histórico → «Ainda não há meses anteriores para comparar.» A altura fica reservada, por isso nada se mexe. | C3, C4, C5 |
| R4 | **Limiar da frase da categoria: diferença ≥ máx.(10 €, 5 % do mês habitual)**, e **nunca com «Abaixo»**. Os 5 % repetem a tolerância da decisão 14 (±5 %). Com 683,38 €, o limiar é 34,17 €. | C5: com «Abaixo», o lugar é da ressalva, e uma categoria a subir não contradiz o todo |
| R5 | **Ícone de «Abaixo»: relógio, na cor do texto secundário** (hoje: seta para baixo, na cor principal). Diz «ainda a decorrer», não «bom». «Acima» mantém a seta na cor de aviso e «Dentro» o visto na cor positiva. O estado é sempre palavra + ícone, nunca só cor. | C3 |
| R6 | **As extraordinárias numa linha de texto**: «inclui 410,00 € de extraordinárias» / «+ 0,00 € de extraordinárias». Nunca têm número grande nem contagem. | A pergunta 4 é hipótese; C6 |
| R7 | **Duas contagens a partir de 0** (regulares e total), como hoje: a página continua com 5 de 6. | C6 |
| R8 | **O detalhe fica no painel** (categorias, extraordinárias, últimas despesas), aberto por «Ver categorias e últimas despesas» ou pela ligação da categoria (que abre o painel da categoria, como hoje). | C7 |

O título continua «Dezembro até agora». As despesas ainda não têm datas (#189), por isso o cartão não diz «despesas até …». Quando a #189 chegar, a data entra no cabeçalho do cartão, ao lado do título, e não no corpo.

## 3. As opções
Cada uma aparece em 5 estados: «Abaixo» sem extraordinárias, «Acima» com extraordinárias, primeiro mês, «Dentro» com a explicação vazia e valores longos.

### A · Colunas gémeas
A menor mudança face a hoje. Há duas colunas iguais. À esquerda ficam as regulares, a barra e o «mês habitual»; à direita, o total e a linha «inclui … de extraordinárias». Por baixo, uma faixa a toda a largura, com fundo rebaixado, leva o estado e a explicação.
- **A favor:** é a mais barata (a mesma grelha do `MonthBody`); os números são os maiores (37 px a 1280 × 650, 57 px a 1920 × 960); o cartão fica equilibrado.
- **Contra:** a faixa fica debaixo **dos dois** números, e o estado só pertence às regulares por convenção (C2 e T3 mais fracos). Também se lê «Abaixo do habitual» por baixo do total.

### B · Conta e comparação
À esquerda está a conta, como num talão: «Despesas regulares», depois «+ 410,00 € de extraordinárias» com um traço, e por fim «Total do mês». À direita, uma caixa rebaixada com o nome «Regulares face ao mês habitual de 683,38 €» leva o estado em letra grande (lê-se de longe), a barra e a explicação.
- **A favor:** a relação total = regulares + extraordinárias fica explícita (pergunta 4); a comparação tem um sítio próprio com nome; o estado é o maior das três opções.
- **Contra:** a barra fica noutra coluna, longe do seu número, ligada só pelo nome da caixa; os números são os mais pequenos (28 px, o mínimo do `clamp`, a 1280 × 650); o total fica **em último**, embora seja a pergunta 1; a caixa acrescenta uma superfície.

### C · Total em cima, regulares com a régua (**recomendada**)
As linhas seguem a ordem das perguntas:
- **Linha 1:** «Total do mês», com «inclui … de extraordinárias» por baixo do rótulo e o número à direita.
- **Linha 2:** «Despesas regulares», com «mês habitual: 683,38 €» por baixo do rótulo e o número à direita.
- **Logo abaixo da linha 2:** a barra, e depois o estado e a explicação.

Os dois números alinham à direita, do mesmo tamanho: os cêntimos ficam alinhados e a diferença vê-se logo.
- **A favor:**
  - responde de cima para baixo às perguntas 1, 2, 3 e 5;
  - a barra, a referência e o estado tocam no número das regulares (C2 e T3 mais fortes);
  - a ressalva fica logo debaixo de «Abaixo» (C3);
  - o destaque é igual, sem colunas a competir;
  - o número tem a largura toda do cartão e sobra espaço nos valores longos (13 580,23 € a 33 px ocupa menos de metade).
- **Contra:**
  - os números têm 33 px a 1280 × 650, menos 4 px do que em A, mas acima do mínimo de 30 px;
  - muda a estrutura do `MonthBody`, não só o CSS;
  - a 1920 × 960 sobra altura no fundo do cartão, porque o estado fica junto à barra de propósito.

## 4. Avaliação contra o resumo (✓ cumpre, ~ em parte, ✗ não cumpre)

| Critério | A | B | C |
|---|---|---|---|
| C1 destaque igual, nomes sem choque (com R1) | ✓ | ✓ (ambos 28 px) | ✓ |
| C2 é óbvio de quem são o estado, a barra e a referência | ~ a faixa cobre as duas colunas | ~ ligados pelo nome da caixa | ✓ a barra fica debaixo do número |
| C3 ressalva junto a «Abaixo», nunca só cor | ✓ na mesma faixa | ✓ na mesma caixa | ✓ na linha debaixo do estado |
| C4 nada muda de lugar (medido, §6) | ✓ | ✓ | ✓ |
| C5 limiar, sem contradição (R4) | ✓ | ✓ | ✓ |
| C6 cabe a 1280 × 650 com cêntimos, ≤ 2 contagens | ✓ 37 px | ✓ 28 px (no mínimo) | ✓ 33 px |
| C7 detalhe no painel | ✓ | ✓ | ✓ |
| C8 só termos do glossário | ✓ | ✓ | ✓ |
| T1 total em 5 s | ✓ | ~ o total vem no fim | ✓ primeira linha |
| T2 melhor ou pior, porquê, «o mês não acabou» | ✓ | ✓ | ✓ |
| T3 de que número é a barra | ~ | ~ | ✓ |
| Custo | baixo | médio | médio |

**Hipótese:** estas notas são o juízo do designer, não resultados de testes. T1–T3 ficam para os testes de 5 segundos do dono.

## 5. Recomendação
**C**, com as regras R1–R8. É a única em que a ordem de leitura segue a prioridade das perguntas e em que não há dúvida sobre o número a que a barra pertence. Se o dono preferir manter a estrutura de hoje, a alternativa é **A**: com R1–R5, já resolve o choque de nomes, a contradição e a ressalva escondida. B é a que melhor explica a soma, mas põe o total no fim e tem os números mais pequenos.

## 6. Verificação feita
Script Playwright (de `e2e/node_modules`) sobre `cartao-mes.html`: 3 opções × 5 estados × 2 temas × 2 tamanhos = 60 cartões.
- **Nada transborda:** nenhum elemento sai do corpo de um cartão de 600 × 228 (1280 × 650) nem de um de 920 × 396 (1920 × 960), e nenhum texto fica cortado, incluindo 12 345,67 € / 13 580,23 € e «Educação e formação, +1 102,35 €».
- **Nada se mexe:** em cada opção e tamanho, o topo dos números, da barra, do estado e da explicação é o mesmo nos 5 estados.
- **Sem pedidos de rede e sem erros na página.**
- **Contraste** (luminância relativa WCAG, claro / escuro):
  - texto secundário sobre a faixa ou caixa rebaixada: 6,05 / 6,89;
  - ligação sobre o rebaixado: 6,37 / 6,59;
  - preenchimento da barra sobre o trilho da caixa (superfície): 7,42 / 7,46;
  - ícone de aviso sobre a superfície: 5,73 / 11,43;
  - ícone secundário de «Abaixo»: 7,05;
  - trilho vazio tracejado (primeiro mês): 3,91 / 3,66.

  Os pares que já existiam (preenchimento sobre o trilho 5,44, marca sobre o trilho 12,75) não mudam.
- **Por validar:** teclado e leitor de ecrã no componente real, a densidade grande (≥ 2000 px) e a leitura de longe (§6.1, ainda hipótese).

## 7. Para a implementação (se for C)
- `MonthBody`: duas linhas (`rótulo + linha secundária | MoneyDisplay`), depois o `Meter` e depois o bloco do veredicto (`estado` + um lugar para a explicação). O número usa `clamp(30px, min(7.4vh, 17cqh, 9cqw), 88px)` sobre o contentor do cartão, ou seja, uma variante de `--text-hero-sm-num` própria deste cartão (token novo em `tokens.json`).
- `overviewData.ts`:
  - o limiar da subida passa a `max(10, 0.05 * habitual)` e não se aplica quando o estado é «abaixo»;
  - teste de regressão: «Abaixo» com uma categoria a +6,62 € não mostra a frase;
  - `PACE_ICON.abaixo` passa a `clock`, na cor secundária.
- O nome acessível da barra passa a «Despesas regulares: X, face ao mês habitual de Y». A explicação vazia leva `aria-hidden`.
- O teste e2e sem scroll cobre o cartão a 1280 × 650.

## 8. Em aberto
1. **Dono:** «Despesas regulares» / «Total do mês» (R1) em vez de «Despesa habitual» / «Despesa total», que o copywriter propôs?
2. **Copywriter:** textos novos: «Total do mês», «inclui {X} de extraordinárias», «+ 0,00 € de extraordinárias», «Sem comparação», «Regulares face ao mês habitual de {X}» (só em B). «mês habitual: {X}» já existe.
3. **Dono:** o limiar da R4 (10 € ou 5 %). E se, em «Acima», sem nenhuma categoria acima do limiar, o cartão deve dizer alguma coisa (hoje o lugar fica vazio, sem texto novo).
4. **Dono:** o ícone de relógio para «Abaixo» (R5).
