# Catálogo de mensagens a mudar — Pé-de-meia (DW-1)

> Para: frontend (FE-0, FE-1, FE-7) e backend/motor. Estado: **aprovado (2026-12-15)**; alterações seguintes entram como decisões datadas no topo; linhas lidas em `main` a 2026-12-15 (o frontend está a ser refeito em paralelo — procurar pelo texto, não só pela linha).
> Termos: [glossario.md](glossario.md) · Regras: [voz.md](voz.md) · Privacidade e estados de armazenamento: [privacidade.md](privacidade.md).

**Prioridade**
- **P0** — engana o utilizador, contraria a promessa de privacidade, ou bloqueia quem é novo.
- **P1** — jargão ou interior do ficheiro no texto por omissão.
- **P2** — polimento (plurais, verbo dos botões, consistência).

Convenção: `{x}` = valor dinâmico. "Avançado" = mover para a área Avançado › Onde fica no ficheiro (pode manter detalhe técnico, em pt-PT).

---


> **Decisão do dono do produto (2026-12-29, passagem de ano, #120)**:
> - **«Adicionar» de janeiro a março:** escolher outubro, novembro ou dezembro sem mexer no ano passa para o ano anterior, com o texto «Fica em {mês} de {ano}. Se queres {mês} de {ano + 1}, muda o ano.» Desaparece quando a pessoa escolhe o ano.
> - **Sem aviso em dezembro e sem pré-visualização do que transita:** o ano novo aparece sozinho e não há nada a preparar (ADR-0010).
> - **Quando o dia muda com a app aberta**, os dados são lidos outra vez, sem texto. Um formulário aberto fica no mês em que foi aberto.

> **Decisão do dono do produto (2026-12-29, ficheiros e cópias danificados, #362)**:
> - **Desfazer salta uma cópia danificada** e volta à anterior: «Uma cópia de segurança está danificada e voltámos à anterior. Podem ter sido desfeitas várias alterações.» Fica no ecrã até a pessoa o fechar.
> - **Ficheiro danificado escolhido no modo limitado ou para uma pasta vazia** (`file_invalid`, `reason: damaged`): «Este ficheiro está danificado e não o conseguimos abrir. Não o alterámos. Se tiveres outra cópia dele, abre essa.» Um ficheiro que não é do Excel mantém o texto que tinha.

> **Decisão do dono do produto (2026-12-29, textos de «Abrir a cópia mais recente», #322)**:
> - **Ecrã 3d, com cópias:** «Encontrámos {n} cópias de segurança nesta pasta. A mais recente é de {quando} e pode não ter a tua última alteração.» · «Se a abrires, o ficheiro que não conseguimos ler fica guardado numa pasta chamada «danificados», dentro da pasta das cópias de segurança.» · **[Abrir a cópia mais recente]**
>   - Com uma só cópia: «Encontrámos 1 cópia de segurança nesta pasta. É de {quando} e pode não ter a tua última alteração.»
>   - Se as mais recentes não abrirem: «… A mais recente que conseguimos abrir é de {quando} e pode não ter as tuas últimas alterações.»
>   - Se nenhuma abrir: «Encontrámos {n} cópias de segurança nesta pasta, mas não conseguimos abrir nenhuma.» (1: «Encontrámos 1 cópia de segurança nesta pasta, mas não a conseguimos abrir.»), sem o botão.
>   - `{quando}`: «hoje às 09:12» · «ontem às 18:20» · «12 dez às 09:05» · «12 dez 2025 às 09:05».
> - **Aviso ao abrir:** «Abrimos a cópia de segurança de {quando}. Confirma se falta a tua última alteração.»
> - **Se não der:** «Não foi possível abrir a cópia. {Fecha o ficheiro no Excel e tenta outra vez. | O disco está cheio. | Tenta outra vez.}» · «O ficheiro ou as cópias mudaram entretanto. Confirma a data da cópia e tenta outra vez.» · com a pasta noutra janela, o texto de `locked_elsewhere`.

> **Botão «±» dos valores (2026-12-28, #328)**, confirmado pelo dono: o nome para os leitores de ecrã é «Trocar o sinal: {campo}», com o nome do campo ao lado, por exemplo «Trocar o sinal: Valor». Só aparece no toque (telemovel.md §4.3).

> **Decisão do dono do produto (2026-12-28, textos do modo pasta, #142)**:
> - Pasta com outros ficheiros e sem ficheiro de dados: fica o texto que a app já mostra, «Podemos guardar aqui o ficheiro de dados. …», com **Escolher outra pasta** e «Usar esta pasta mesmo assim» (era «Podemos criar o ficheiro de dados aqui. …», com «Criar pasta nova»). Está na §3, em `folder_empty`.
> - `write_failed` com o ficheiro bloqueado por outro programa: «Fecha o ficheiro no Excel e tenta outra vez.» (§3).

> **Textos de uma receita que era outra coisa (2026-12-28, #348)**, confirmados pelo dono:
> - **Painel da receita:** «O que é», com «Receita», as contas («Veio da conta»; «Passou para a conta» num valor negativo) e «Vencimento de {pessoa}». Em «Editar», no extrato, são as mesmas escolhas, na lista das categorias.
> - **Efeito**, por baixo da escolha: os textos da #335. Se o dinheiro ainda não chegou, «… fica com {valor} e por receber.»
> - **Aviso ao guardar:** «A receita passou a ser um movimento com «{conta}».» · «A receita passou a ser o vencimento de {pessoa} em {mês}.»
> - **Erros:** «Esta receita já está ligada a um movimento em Contas. Altera ou apaga primeiro esse movimento» (`conflict`) · «O vencimento tem de ser maior do que 0» (`validation`).

> **Textos do extrato de qualquer conta (2026-12-28, #344)**, confirmados pelo dono:
> - **Formulário:** «Conta do extrato» · «Escolhe a conta, o período e o PDF do extrato. …» · [Mudar conta ou período] · «Ao mudar a conta ou o período, voltamos a ler o PDF e as escolhas feitas na lista perdem-se.»
> - **Por cima da lista:** «Se não escolheres outra conta, o dinheiro de cada movimento veio de fora das contas ou foi para fora delas. Muda só o saldo de «{conta}», e não conta como receita nem como despesa.»
> - **Efeito**, por baixo da escolha: «Despesa paga por «{conta}». O saldo da conta principal não muda.» · «Rendimento de «{conta}». Não conta como receita.» · «De «{conta}» para «{outra}». Não conta como despesa.» · «Da conta principal para «{conta}». Não conta como receita.»
> - **Pistas:** «Parece um rendimento. Se for, escolhe «Rendimento».» · «Parece uma transferência. Se o dinheiro veio de outra conta tua, escolhe essa conta.» · «Já há um movimento igual em Contas, de {dd/mm}. Se for o mesmo, não o adiciones.» · «Já há um movimento igual em «{conta}», de {dd/mm}, que veio de fora das contas.» ou «… que foi para fora das contas.», com [É o mesmo movimento] · «Há uma despesa igual na conta principal, de {dd/mm}. Se for este dinheiro, apaga-a em Despesas antes de adicionares o movimento.» (ou «uma receita», em Receitas)
> - **Saldo do fim do mês:** «Último saldo de cada mês no PDF, comparado com o de «{conta}» na app. Podes gravá-lo como saldo do banco no fim do mês. Num mês incompleto no extrato, não é o saldo de fim de mês.» A coluna «Saldo na folha» passa a «Saldo na app».
> - **Aviso ao guardar:** «{n} despesas, {n} movimentos e {n} rendimentos do extrato de «{conta}» adicionados.»
> - **Contas, em «De»:** «Fora das contas», com «{conta} sobe com dinheiro que veio de fora. O Disponível não muda e não conta como receita.»
> - **Erros** (`validation`): «Um vencimento só se regista num extrato da conta principal» · «Uma receita só se regista num extrato da conta principal» · «O dinheiro que entra de fora na conta principal regista-se em Receitas».

> **Textos da revisão do extrato com contas e vencimentos (2026-12-28, #335)**, confirmados pelo dono:
> - **Efeito**, por baixo da escolha: «Da conta principal para «{conta}». Não conta como despesa.» · «De «{conta}» para a conta principal. Não conta como receita.» · «O vencimento de {pessoa} em {mês} passa de {valor} para {valor} e fica como recebido.» · «… fica com {valor} e como recebido.» · «… fica como recebido.», e, quando os há, «Inclui outros valores do recibo ({valor}), que não mudam.»
> - **Pistas:** «Parece uma transferência. Se o dinheiro foi para outra conta tua, escolhe essa conta.» · «Parece dinheiro que voltou de uma poupança. Se foi, escolhe a conta de onde veio.» · «Parece um vencimento. Se for, escolhe de quem é.» · «Parece um vencimento. Confirma se é o deste mês antes de o adicionares.»
> - **Correspondência provável:** [Não é este movimento] desbloqueia a linha, para a registar.
> - **Repetido** (`validation`): «Há mais do que um movimento para o mesmo vencimento. Deixa só um.»; em cada linha, «Escolheste outro movimento para este vencimento. Deixa só um.»
> - **Aviso ao guardar:** «{n} movimentos entre contas do extrato adicionados.» · «{n} vencimentos ficaram como recebidos.»

> **Decisões do dono do produto (2026-12-28, movimentos entre contas, #334)**: prevalecem sobre as linhas de `Accounts.tsx`, `AccountsExtra.tsx` e `accounts.py` das tabelas abaixo:
> - **Avisos:** «Movimento de {valor} adicionado em {mês}» · «Movimento de {valor} adicionado em cada mês, de {mês} a {mês}» · «… alterado em {mês}» · «Movimento apagado», e o mesmo com «Rendimento».
> - **Efeito**, por baixo de «De» e «Para»: «O Disponível desce e «{conta}» sobe.» · ««{conta}» desce e o Disponível sobe.» · ««{conta}» desce e «{conta}» sobe. O Disponível não muda.» · «Gastaste ou levantaste este dinheiro diretamente. «{conta}» desce e o Disponível não muda.» · ««{conta}» desce. O Disponível não volta a subir, porque o dinheiro já está nas receitas.»
> - **Apagar:** «Apagar este movimento?» · [Apagar movimento]; entre duas contas, com o texto «O saldo das duas contas é acertado.»
> - **`conflict`** ao editar ou apagar: o texto de sempre, na lista, que já mostra a versão mais recente.

> **Decisão do dono do produto (2026-12-28, #311)**: prevalece sobre o resto deste documento:
> - O saldo com que a conta principal começou muda-se na app, em dois sítios e com o mesmo diálogo: no cartão «Conta principal» da página Contas (**Alterar saldo inicial**) e na primeira linha de Definições › Contas (**Editar**). O valor aparece com o mês a que diz respeito: «Saldo no início de {mês} de {ano}».
> - Diálogo: título «Saldo inicial da conta principal»; corpo «O Disponível e os totais de todos os meses sobem ou descem o mesmo. As outras contas, os vencimentos e as despesas ficam como estão.»; campo «Saldo no início de {mês} de {ano}», com a ajuda «O que tinhas na conta antes do vencimento e das despesas desse mês. Se deixares vazio, fica 0,00 €.»; botões **Cancelar** e **Guardar**. Depois de guardar: «Saldo inicial da conta principal alterado».
> - `cell_not_editable` neste saldo (o ficheiro tem um cálculo que o motor não consegue mudar com segurança): «Não dá para mudar este saldo na app, porque o ficheiro calcula-o de uma forma que a app não reconhece.» Aparece no lugar do botão, e nada é escrito.
> - «“Disponível” do Sumário», no cartão, passa a «O saldo dela é o Disponível.». O texto de Definições › Contas passa a «A conta principal é onde recebes o vencimento; o saldo dela é o Disponível. Renomear outra conta atualiza os movimentos dela; apagar uma conta apaga também os movimentos.»
> - No assistente de início, «Não podes mudar este valor depois na app.» passa a «Podes mudar este valor depois na app.»

> **Decisão do dono do produto (2026-12-23, [ADR-0010](../adr/0010-anos-e-livro-em-branco-pelo-motor.md); textos de 2026-12-24, #195)**: prevalece sobre o resto deste documento:
> - O utilizador nunca prepara um ano: o motor cria-o na primeira escrita. Saem a ação **Preparar {ano}** e os textos «{ano} ainda não está preparado», «Prepara {ano} para continuar.» e «Ano ainda não preparado», incluindo a decisão STMT-1 sobre `year_missing` no passo do período.
> - `year_missing` fica para os anos que o motor não cria: antes do primeiro ano do ficheiro, no meio de dois anos (só num ficheiro alterado à mão) ou depois do limite de anos. Textos do motor: «O ficheiro não tem o ano {ano}» e, se só faltar uma das partes, «O ficheiro não tem despesas de {ano}» ou «O ficheiro não tem receitas de {ano}».
> - **Ficheiro que começa depois de hoje** (o assistente de início aceita até ao fim do ano seguinte): nas páginas por ano e na Visão geral, «Os teus dados começam em {primeiro ano}.»; em «Adicionar», «**Os teus dados começam em {primeiro ano}.** Não dá para registar em {ano}.», com o botão **Registar em {primeiro ano}**, que passa para janeiro desse ano. Na lista de anos, o ano atual aparece como «{ano} (sem dados)».
> - **Falta um ano no meio** (ficheiro alterado à mão): «O ficheiro não tem o ano {ano}.», seguido de «Estás a ver {ano}.» ou de «Para registares noutro ano, escolhe-o acima.»
> - **Importar extrato:** um ano que deixa de estar na lista conta como não escolhido («Escolhe o ano do extrato para continuar.»). O estado «Ano sem separador» passa a «Ano sem categorias», com «o ficheiro não tem categorias de despesa em {ano}».

> **Decisões do dono do produto (2026-12-28, cópia neste navegador, #294, [ADR-0011](../adr/0011-telemoveis.md))**: prevalecem sobre o resto deste documento:
> - O modo limitado deixa uma cópia do ficheiro neste navegador até a pessoa o descarregar. Os textos estão na §5.
> - No modo limitado, a frase de privacidade é «Os teus dados financeiros ficam neste navegador e no ficheiro que descarregares, e não são enviados para os servidores do Pé-de-meia.» (⚖, [privacidade.md](privacidade.md) §1).
> - Saem «O ficheiro novo só existe nesta janela.», «As alterações ficam só nesta janela até descarregares o ficheiro.» e «O ficheiro abre só nesta janela.»: já não são verdade.

> **Decisão do dono do produto (2026-12-24, #304)**: prevalece sobre o resto deste documento:
> - `external_change` com uma alteração feita na app que ainda não está guardada: o corpo passa a «Para não perderes nada, a tua versão vai para uma cópia de segurança. Depois de usares a versão do ficheiro, «Desfazer» volta à tua.» Aparece no indicador e num toast persistente. Sem alterações por guardar, o texto fica igual («… vamos usar a versão do ficheiro.»).

> **Decisões do dono do produto (2026-12-24, assistente de início, #276, [assistente/assistente.md](assistente/assistente.md) §15–16)**: prevalecem sobre o resto deste documento:
> - **Erros de validação com campo e regra:** o motor envia `params.field` (o caminho do campo, com pontos e índices a partir de 0, por exemplo `groups.2.categories.1`) e `params.rule` em cada erro de validação; a app escolhe o texto neste catálogo (§3.1) e o `detail` fica só em **Detalhes para o suporte**, como para os outros códigos. Vale para o assistente e para o motor em geral. Não há código de erro novo.
> - **Tipos de conta** (`accounts.py`, procurar «'Agrega em' tem de ser um de»): os tipos que aparecem são os do ficheiro, «Conta à ordem», «Conta poupança» e «Investimento» (glossário §4). O texto passa a «Escolhe o tipo da conta: Conta à ordem, Conta poupança ou Investimento.» (era «Escolhe em que total entra: Poupança, Investimento ou Outra.»).
> - **Textos novos do assistente de início** (§4): entradas 3a e L1, aviso das cópias de um ficheiro anterior (no 3a e no «Pronto»), «Respostas apagadas. [Desfazer]», linhas de desfazer, erros ao criar, «Ficheiro descarregado. …» e os estados do indicador «Ficheiro por criar» e «Modo limitado · ficheiro por criar / por descarregar». Usam os códigos que já existem (`validation`, `conflict`, `permission_lost`, `write_failed`, `engine_crash`).

> **Decisão do dono do produto (2026-12-23, #231, [ADR-0008](../adr/0008-livro-deixa-de-funcionar-sozinho.md) S6)**: prevalece sobre o resto deste documento:
> - Saem da Autonomia as linhas «Outras poupanças» e «Outros investimentos» e a nota ««Outras poupanças» e «Outros investimentos» são dinheiro que o ficheiro conta mas que não está em nenhuma conta…» (ver o bloco de 2026-12-19). Com contas, a reserva é o Disponível mais o saldo das contas.
> - O script de conversão avisa, só com contagens: «Aviso: o Sumário não bate com as contas (a poupança em {n} meses e o investimento em {m} meses). A Autonomia conta só o dinheiro das contas, por isso essa diferença deixa de contar na reserva». Sem diferença: «Contas: a poupança e o investimento do Sumário batem com as contas em todos os meses». É texto do script, para quem o corre, não da app.

> **Decisão do dono do produto (2026-12-19, #212, ADR-0007)**: prevalece sobre o texto abaixo. Textos propostos, a rever pelo copywriter.
> - A app abre só o formato atual do livro e nunca converte. Há dois códigos novos (§3):
>   - `file_old_format`: o livro não tem versão ou tem uma versão antiga. Motor: «Este ficheiro está num formato antigo que o Pé-de-meia já não abre. Converte-o primeiro para o formato atual. Não alterámos nada.» No ecrã de entrada da pasta: título **O ficheiro de dados desta pasta está num formato antigo**, com o corpo «O Pé-de-meia já não abre este formato. Converte o ficheiro para o formato atual e volta a escolher a pasta. Não alterámos nada.» e o botão **Escolher outra pasta**.
>   - `file_newer_format`: o livro foi escrito por uma versão mais recente da app. Motor: «Este ficheiro precisa de uma versão mais recente da app. Recarrega a página para a atualizar.» No ecrã de entrada: título **Este ficheiro precisa de uma versão mais recente da app**, com o corpo «Recarrega a página para atualizar a app. Não alterámos nada.»
> - Desfazer ou Refazer sobre uma cópia de outro formato: «Esta cópia de segurança está num formato antigo e não pode ser reposta. Não alterámos nada.» (ou «… precisa de uma versão mais recente da app. …»), com o mesmo código.
> - Saem do produto «Ativar contas» (Accounts.tsx:27/36), os nomes de contas fixos (accounts.py:230, resolvido: as contas criam-se no script, com nomes dados por quem o corre) e a caixa «Desligar passagem automática» das Definições.
> - Autonomia: «Para ver cada conta à parte, acrescenta as tuas contas em Contas.» (era «… ativa as contas em Contas.») e ««Outras poupanças» e «Outros investimentos» são dinheiro que o ficheiro conta mas que não está em nenhuma conta, como um valor escrito à mão.» (deixa de falar da passagem automática).

> **Decisões do dono do produto (2026-12-21, o ficheiro deixa de funcionar sozinho no Excel, #227, [ADR-0008](../adr/0008-livro-deixa-de-funcionar-sozinho.md))**: prevalecem sobre o resto deste documento:
> - Nenhuma mensagem promete que o ficheiro funciona no Excel ou no Google Sheets, nem manda o utilizador editá-lo lá. O caminho de saída é repor uma cópia de segurança ou resolver dentro da app.
> - Pastas (`Workspaces.tsx`): «Cada pasta guarda os dados de uma casa. Podes descarregar o ficheiro de dados e abri-lo no Excel para o consultares.»
> - `file_damaged` (§2 e §3): «Se o alteraste fora da app, por exemplo no Excel, repõe uma cópia de segurança.» (era «Se o alteraste no Excel, …»).
> - Ficam as mensagens que só falam do Excel como o programa que bloqueia ou alterou o ficheiro: «Fecha o ficheiro no Excel e tenta outra vez», «Alterado fora da app», `conflict`.
> - `cell_not_editable` e o texto de Despesas «Para o mudar, abre o ficheiro no Excel…» mudam na #229 (ver abaixo).
> - #229: um valor escrito à mão que a app não consegue dividir passa a ter a ação **Transformar em despesa**. O valor mantém-se e passa a ser uma despesa sem descrição, o cálculo escrito à mão perde-se, e a ação pode ser desfeita. Pede confirmação: título «Transformar este valor numa despesa?», texto «O valor fica igual, {valor}, mas passa a ser uma despesa sem descrição. O cálculo escrito à mão perde-se. Podes desfazer logo a seguir.», botão **Transformar em despesa**. Painel: «Este valor foi escrito à mão no ficheiro e a app não o consegue alterar. Transforma-o numa despesa para o poderes editar, mover ou apagar.» Aviso: «Valor de {valor} transformado numa despesa em {categoria} · {mês}.» Nas Outras receitas, onde não há esta ação, `cell_not_editable` diz só «Este valor foi escrito à mão no ficheiro e a app não o consegue alterar. Não alterámos nada.» Se o valor mudou entretanto, `conflict` como está. O texto do painel e `cell_not_editable` deixam de mandar abrir o ficheiro no Excel.

> **Decisões do dono do produto (2026-12-20, só vencimento líquido, #225, [ADR-0009](../adr/0009-so-vencimento-liquido.md))**: prevalecem sobre o resto deste documento:
> - Saem o IRS e o vencimento bruto. As linhas deste catálogo sobre o IRS, a situação familiar, as tabelas de IRS, o modo de vencimento e o cálculo a partir do bruto (`IrsSituation.tsx`, `IrsTables.tsx`, `IrsAdjust.tsx`, `irs_situation.py`, partes de `AddEntry.tsx`) ficam só como histórico: esses ecrãs e mensagens já não existem.
> - Sai o código de erro `irs_table_missing` (§3).

> **Decisão do dono do produto (2026-12-16, M3)** — prevalece sobre o texto abaixo:
> - Novo código `engine_load_failed` (§3): o motor não chegou a carregar ao abrir a app. Texto: «Não foi possível preparar a app. Recarrega a página para tentar outra vez.», com o botão **Recarregar**. Aparece no ecrã de arranque e no ecrã de entrada da pasta e, quando nenhum JS chega a correr, no ecrã de arranque estático (`index.html`, ao fim de 20 s).
> - Percentagens sem espaço antes de `%` («60%»), como em [voz.md](voz.md): «A preparar a app… 60%».

> **Decisões de 2026-12-16 (STMT-1)** — prevalecem sobre o texto abaixo:
> - `year_missing` na importação de extratos (STMT-1): aparece **inline, no passo do período** (logo ao escolher um ano ainda não preparado), e não num diálogo. O botão de leitura fica desativado com «Prepara {ano} para continuar.». A ação **Preparar {ano}** só aparece quando existir a ação de preparar o ano (P0-2); até lá, mostra-se só a mensagem.
> - Abertura da importação de extratos (§1.4, Statement.tsx): «… O PDF é lido no teu navegador e não é guardado nem enviado para os servidores do Pé-de-meia.» Só prometemos o que controlamos (privacidade.md).

> **Decisões do dono do produto (2026-12-15)** — prevalecem sobre as propostas abaixo:
> - Frase de privacidade com **"não são enviados"** (não "nunca").
> - Categorias temporárias passam a **"Extraordinária"** ("despesa extraordinária", "categorias extraordinárias").
> - Mantém-se **"Vencimento"** (não "Salário") no menu, nos formulários e nas mensagens.
> - As duas formas de tirar dinheiro de uma conta (valor "Posto" negativo e saída/liquidação) **juntam-se numa só** (DW-10).
> - A situação familiar de IRS inclui **"união de facto"** junto de "casado(a)".
> - Nova opção permanente nas Definições: **vencimento bruto** (com tabelas de IRS) ou **vencimento líquido** (sem cálculo de IRS; o valor do vencimento é o que cai na conta).

## 1. Frontend (`frontend/src`)

### 1.1 Toasts de sucesso

Regra geral: **retirar sempre** `· {n} fórmulas recalculadas` e `→ {cell}`. O toast diz o que mudou em linguagem da casa e oferece **Desfazer** dessa ação.

| Ficheiro:linha | Texto atual | Proposta | Motivo | P |
|---|---|---|---|---|
| AddEntry.tsx:40 | `{msg} · {n} fórmulas recalculadas` (sufixo em todas as escritas do diálogo Adicionar) | `{msg}` | Detalhe de engenharia; não ajuda a decidir nada | P1 |
| AddEntry.tsx:87 | `Despesa de {valor} adicionada a {categoria} ({mês} {ano}) → {cell}` | `Despesa de {valor} adicionada a {categoria}, {mês} de {ano}.` | Referência de célula | P1 |
| AddEntry.tsx:215 | `Vencimento de {pessoa} {quando} gravado: líquido {valor}` | `Vencimento de {pessoa} guardado: {valor} líquido {quando}.` | Glossário (vencimento, guardar) | P2 |
| AddEntry.tsx:338 | `Receita de {valor} adicionada ({mês} {ano})` | `Receita de {valor} adicionada a {mês} de {ano}.` | Formato de data | P2 |
| AddEntry.tsx:361 | `Evento “{texto}” em {mês} {ano}` / `Evento de … removido` | `Acontecimento «{texto}» adicionado a {mês} de {ano}.` / `Acontecimento de {mês} de {ano} apagado.` | Glossário | P2 |
| Expenses.tsx:117 | `{msg} · {n} fórmulas recalculadas` | `{msg}` | idem AddEntry:40 | P1 |
| Accounts.tsx:27 | `Contas ativadas · {n} fórmulas recalculadas` | `Pronto. Agora acompanhas cada conta em separado. Os totais não mudaram.` | Jargão + tranquiliza | P1 |
| Accounts.tsx:55 | `{n} movimento(s) gravados em “Movimentos contas” · {n} fórmulas recalculadas` | `{n} alterações guardadas nas contas.` (plural correto) | Nome de separador + fórmulas | P1 |
| AccountsExtra.tsx:175 | `Liquidação removida` | `Saída apagada.` | Glossário (liquidação) | P1 |
| AccountsExtra.tsx:264-265 | `Liquidação atualizada: {valor} de {conta} ({tipo}) em {mês} {ano}` | `Saída de {valor} de {conta} guardada ({mês} de {ano}).` | idem | P1 |
| Statement.tsx:70 | `{n} despesa(s) do extrato adicionadas · {n} fórmulas recalculadas` | `{n} despesas do extrato adicionadas.` | Fórmulas + plural | P1 |
| Statement.tsx:83 | `Descrição adicionada a {n} despesa(s) · {k} ignorada(s) porque mudaram na folha` | `Descrição adicionada a {n} despesas. {k} não foram alteradas porque mudaram entretanto.` | "folha" + plural | P1 |
| Statement.tsx:102 | `{n} receita(s) adicionada(s) a “Outras receitas” · {k} categorizada(s)` | `{n} receitas adicionadas. {k} ficaram com categoria.` | Plural | P2 |
| Statement.tsx:122 | `{categoria} de {mês}: {antes} → {depois}` | `{categoria}, {mês}: valor corrigido de {antes} para {depois}.` | Seta é código, não frase | P2 |
| Statement.tsx:240 | `{n} valor(es) passaram de despesa negativa para “Outras receitas” · total de despesas e de receitas sobem o mesmo, a poupança não muda` | `{n} reembolsos passaram a receitas. A tua poupança não muda.` | Longo, jargão | P1 |
| Payslips.tsx:27 | `{pessoa} · {mês} {ano}: marcado como recebido (y)` / `por receber (n)` | `Vencimento de {pessoa} de {mês} marcado como recebido.` / `…como por receber.` | `y`/`n` são da folha | P1 |
| Payslips.tsx:40 | `{n} vencimento(s) futuros marcados como por receber (n) — as projeções não mudam` | `{n} vencimentos futuros marcados como por receber. A previsão não muda.` | idem | P1 |
| IrsSituation.tsx:34 | `Situação IRS gravada no separador “Situação IRS”` | `Situação familiar guardada.` | Nome de separador | P1 |
| IrsSituation.tsx:109-110 | `Acerto registado em {n} mês(es): a retenção e o líquido ficaram iguais` / `{n} mês(es) com a retenção da tabela; o líquido acompanha` | `Diferenças registadas em {n} meses. O IRS descontado e o líquido não mudaram.` / `IRS de {n} meses atualizado pela tabela oficial. O líquido foi ajustado.` | Jargão fiscal + plural | P1 |
| IrsTables.tsx:47 | `Tabela “{nome}” criada: … Usa “Aplicar aos vencimentos” para a escrever na folha.` | `Tabela «{nome}» criada. Para a usar nos vencimentos, escolhe Aplicar aos vencimentos.` | "folha" | P1 |
| IrsTables.tsx:146 | `Escalões de “{nome}” gravados … — usa “Aplicar aos vencimentos” para os escrever na folha` | `Escalões de «{nome}» guardados. Para os usar, escolhe Aplicar aos vencimentos.` | idem | P1 |
| IrsTables.tsx:173 | `“{nome}” aplicada a {n} vencimento(s) · {k} com retenção e líquido diferentes` / `· valores da folha iguais` | `Tabela aplicada a {n} vencimentos. {k} mudaram de valor líquido.` / `…Nenhum valor mudou.` | idem | P1 |
| SettingsMore.tsx:29 | `“{nome}” adicionada aos separadores de receitas` | `{nome} faz agora parte do agregado.` | Separadores; evita género | P1 |
| SettingsMore.tsx:123 | `Regra da poupança atualizada (Configurações A5/B5/C5) — a projeção foi recalculada` | **Feito (#216):** `Limite do Disponível guardado.` · `Limite do Disponível retirado.` · `Passagem automática desligada.` | Referências de célula | P1 |
| Reconciliation.tsx:24 / :89 | `Saldo do banco gravado para {n} mês(es)` / `Saldo final de {n} mês(es) gravado como saldo real da conta principal` | `Saldo do banco guardado para {n} meses.` | Plural, glossário | P2 |
| App.tsx:127 | `Última alteração desfeita.` | `Desfeito: {descrição da ação}.` (quando FE-7 tiver undo por ação) | Nomeia a ação (DW-7) | P2 |

### 1.2 Erros e avisos

| Ficheiro:linha | Texto atual | Proposta | Motivo | P |
|---|---|---|---|---|
| App.tsx:290 | `Não foi possível ligar ao backend: {erro}` | Em produção não há backend. Mapear por código (§3): `engine_crash` → "A app teve um problema e foi reiniciada. As tuas alterações guardadas estão seguras. [Recarregar]" | Inglês + engenharia; erro bloqueante para todos | P0 |
| App.tsx:139 | estado de carregamento mostra `{error.message}` cru | `<QueryState>` (FE-0): "Não foi possível mostrar esta página. [Tentar outra vez]" + detalhes para o suporte | Mensagens técnicas cruas | P1 |
| App.tsx:293 | `Diferenças entre o total da folha e o calculado: {…}` | `Alguns totais do ficheiro não batem certo com a soma das despesas ({meses}). [Ver onde]` — e só em Avançado se for raro | "folha" | P1 |
| api.ts:331 | lança `detail` do servidor ou `res.statusText` (inglês: "Internal Server Error") | Transporte devolve `EngineError{code, params}` e o frontend mostra o texto de §3; `statusText` nunca chega ao ecrã | Inglês; sem códigos | P0 |
| Accounts.tsx:127 / Reconciliation.tsx:49 | `Há valores inválidos` | `Há valores que não são números. Corrige os campos assinalados.` + marcar campos | Diz o que fazer | P2 |
| IrsSituation.tsx:58 | `Há duas alterações da mesma pessoa no mesmo mês` | `{pessoa} tem duas alterações em {mês}. Apaga uma delas.` | Diz o que fazer | P2 |
| Income.tsx:104 | `Indica um valor diferente de 0` | `Escreve um valor diferente de 0.` | Consistência ("Escreve" para campos) | P2 |
| Expenses.tsx:132 | `a célula tem uma fórmula que não é =SUM(valores) — edita-a na folha` | `Este valor foi escrito à mão no ficheiro e não dá para dividir em compras. Para o alterar, abre o ficheiro de dados no Excel.` (Avançado: célula) | Sintaxe de fórmula | P1 |
| Dashboard.tsx:214-215 | `Ainda não há separador “Despesas <ano>” na fonte de dados. Exporta-o para a pasta data/ ou liga a app ao Google Sheets.` | `Ainda não há despesas em {ano}. [Adicionar despesa]` — se o ano não existir: `{ano} ainda não está preparado. [Preparar {ano}]` (P0-12) | Instruções erradas (não existe "ligar ao Google Sheets"); bloqueia novos utilizadores | P0 |
| Statement.tsx:18 | estado `Ano sem separador` | `Ano ainda não preparado` | Glossário | P1 |

### 1.3 Pastas (antes Workspaces) — `Workspaces.tsx`

O diálogo é substituído pelo fluxo de pastas (DW-3). Textos de referência:

| Ficheiro:linha | Texto atual | Proposta | Motivo | P |
|---|---|---|---|---|
| Workspaces.tsx:47 / App.tsx:217,221 | `Workspaces` · `Gerir workspaces` · `Workspaces: criar, renomear, descarregar ou substituir ficheiros` | `Pastas` · `Mudar de pasta` · tooltip: `Mudar de pasta ou adicionar outra casa` | Inglês | P0 |
| Workspaces.tsx:48 | `Cada workspace é um ficheiro .xlsx com o template do “Balanço financeiro”. A app lê e escreve nesse ficheiro; descarrega-o para o abrires no Excel ou importares no Google Sheets.` | `Cada pasta guarda os dados de uma casa. Podes descarregar o ficheiro de dados e abri-lo no Excel para o consultares.` | Inglês, "template", nome interno | P0 |
| Workspaces.tsx:61 | badge `ativo` | `aberta` | Concordância (pasta) | P2 |
| Workspaces.tsx:63 | `{original_filename ?? 'xlsx'} · atualizado {data}` | `Guardado {tempo relativo}` (ver voz §3) | "xlsx" | P1 |
| Workspaces.tsx:70-73 | `Substituir ficheiro` + confirm `Substituir o ficheiro de “X” por Y? As alterações feitas na app que não estejam nesse ficheiro deixam de aparecer (fica uma cópia de segurança).` | *(remover)* — substituído pelo estado **Alterado fora da app** (privacidade §7, estado 8) | ADR-001: o ficheiro já está na pasta | P0 |
| Workspaces.tsx:77 | `Apagar` + confirm `Apagar o workspace “X”? O ficheiro vai para a pasta .trash.` | `Esquecer esta pasta` + diálogo: **Esquecer «X»?** "A pasta deixa de aparecer no Pé-de-meia. Os ficheiros continuam no teu computador." [Esquecer pasta] [Cancelar] | Nunca apagar ficheiros do utilizador; ".trash" é interno | P0 |
| Workspaces.tsx:86,95 | `Novo workspace` · `Criar workspace` · `A validar…` | `Adicionar outra casa` · `Escolher pasta` · `A abrir…` | Inglês | P0 |
| Workspaces.tsx:88 | placeholder `ex.: Casa, Empresa, Simulação 2027` | `ex.: Casa Silva` | "Empresa" foge ao público; simulação = futuro | P2 |
| Workspaces.tsx:89 | `Ficheiro .xlsx` · `Tem de seguir o template (Sumário, Receitas AA, Despesas AA).` | Primeira vez: **Começar do zero** (modelo vazio, P0-1) ou **Já tenho um ficheiro do Pé-de-meia**. Erro de ficheiro: ver §3 `file_invalid` | Bloqueia novos utilizadores (não têm template) | P0 |
| Workspaces.tsx:22-23 | `Criado “X”: anos …; pessoas …. Avisos: …` | `Pasta «X» pronta: dados de {ano inicial} a {ano final}, {n} pessoas.` Avisos → lista legível | Formato de sistema | P2 |
| Workspaces.tsx:33 | `Ficheiro de “X” substituído (o anterior ficou numa cópia de segurança).` | *(remover com a função)* | — | — |

### 1.4 Formulários e dicas (texto por omissão)

| Ficheiro:linha | Texto atual | Proposta | Motivo | P |
|---|---|---|---|---|
| AddEntry.tsx:108 | `Nota (opcional)` · dica `Fica na folha como +N("nota"), sem mudar o total.` | `Descrição (opcional)` · dica `Ex.: Pingo Doce. Ajuda-te a lembrar o que foi.` | Sintaxe de fórmula | P1 |
| AddEntry.tsx:93 | `Tipo: Regular / Temporária` | `Categoria habitual` / `Despesa extraordinária` + Dica "Extraordinárias são gastos que não se repetem (ex.: obras). Ficam fora das médias." | Jargão | P1 |
| AddEntry.tsx:102 | `+ Nova categoria temporária…` | `Nova categoria extraordinária…` | idem | P1 |
| AddEntry.tsx:95 | `Já registado neste mês: {valor} ({n} movimento(s))` | `Já tens {valor} neste mês ({n} compras).` | Plural, "movimento" | P2 |
| AddEntry.tsx:107 | `Negativo para reembolsos.` | `Se for um reembolso, escreve com sinal menos (ex.: −20).` | Clareza | P2 |
| AddEntry.tsx:228 | `Introduzir: Bruto (IRS Portugal) / Só o líquido` (bruto por omissão) | Por omissão: campo **Vencimento líquido (o que recebes)**; link `Calcular a partir do bruto` abre o resto (DW-10) | Mostra IRS a quem não precisa | P0 |
| AddEntry.tsx:246 | `Até dezembro de {ano} (último separador de Receitas).` | `Até dezembro de {ano} (o último ano preparado).` | Separador | P1 |
| AddEntry.tsx:263 | `Escreve o mesmo vencimento em cada mês do intervalo nos separadores “Receitas” (…). O “Já recebido” só se aplica ao primeiro mês. As colunas “Salário base” do Sumário não são alteradas.` | `Guarda o mesmo vencimento em todos os meses escolhidos. O IRS é calculado mês a mês. Só o primeiro mês fica marcado como recebido.` | Separadores, Sumário | P1 |
| AddEntry.tsx:266 | `Vencimento líquido (€)` · `Substitui o “Vencimento líquido” na folha.` | `Vencimento líquido (€)` · `Substitui o valor deste mês.` | "folha" | P1 |
| AddEntry.tsx:272 | `Vencimento base bruto (€)` | `Vencimento bruto (€)` + Dica "O valor do contrato, antes de IRS e Segurança Social." | Glossário | P1 |
| AddEntry.tsx:273 | dica `Tabela {I-VII} — {nome} · {período} · fator {x}` | Esconder; mostrar só em Avançado | Interno fiscal | P1 |
| AddEntry.tsx:122-124 | `Não casado(a)` · `Casado(a), dois titulares` · `Casado(a), único titular` | Ver glossário §5 ("…os dois têm salário ou pensão") ⚖ validar | Jargão IRS; falta "união de facto" | P1 |
| AddEntry.tsx:280 | `Abate à retenção por cada dependente; 3 ou mais baixa a taxa 1 p.p.` | `Cada dependente baixa o IRS descontado.` (o resto em "Saber mais") | Jargão | P1 |
| AddEntry.tsx:284 | `Dependentes com deficiência` · `Incapacidade ≥ 60%.` | `Dependentes com incapacidade de 60% ou mais` | Linguagem respeitosa e clara | P2 |
| AddEntry.tsx:288 | `Taxa SS (%)` | `Segurança Social (%)` · Dica "Normalmente 11%." | Sigla | P1 |
| AddEntry.tsx:302 | `Valores extra no vencimento` · `… Somam ao líquido e ficam com a descrição na fórmula da folha.` | `Outros valores do recibo` · `Ex.: subsídio de refeição, prémios. Negativo para descontos.` | Fórmula | P1 |
| AddEntry.tsx:311 | `Retenção IRS` | `IRS descontado` | Glossário | P1 |
| AddEntry.tsx:319 | `Grava na folha o bruto, a taxa, a retenção, a SS e os duodécimos desse mês, e o líquido como fórmula. As opções ficam guardadas para {pessoa}.` | `Guardamos o bruto, os descontos e o líquido deste mês. Da próxima vez, os dados de {pessoa} já aparecem preenchidos.` | Fórmula, jargão | P1 |
| AddEntry.tsx:350 | `Junta-se à linha “Outras receitas” do mês como valor+N("[Categoria] descrição").` | *(remover)* | Sintaxe de fórmula | P1 |
| AddEntry.tsx:365 | label `Evento` · `Grava na coluna “Eventos” do Sumário; aparece nos gráficos. Deixa vazio para remover.` | `Acontecimento` · `Aparece nos gráficos, neste mês. Ex.: Carro novo.` (apagar com botão próprio) | Sumário; "vazio para remover" é escondido | P1 |
| Accounts.tsx:32-34 | `Hoje tudo o que está fora da conta principal entra no Sumário como “Investimento” e “Poupança”. Ativar as contas cria os separadores “Tipos de conta”, “Contas” e “Movimentos contas”, passa os reforços/juros já escritos para movimentos (investimento → Trade Republic, poupança → conta “Poupança”) e põe o Sumário a somá-los. …` | **Acompanhar cada conta em separado?** "Hoje vês um total para Poupança e outro para Investimento. Se quiseres, passas a ver o saldo de cada conta. Primeiro diz-nos que contas tens; os totais não mudam e podes desfazer." [Escolher as minhas contas] | Nomeia corretoras do autor (P0-7), separadores, Sumário | P0 |
| Accounts.tsx:10-12 | `coluna “Investimento” do Sumário` (e Poupança, Outras contas) | `Conta para o total de Investimento` (etc.) | Sumário | P1 |
| Accounts.tsx:36 | `A migrar…` / `Ativar contas` | `A preparar…` / `Escolher as minhas contas` | Jargão | P1 |
| Accounts.tsx:113-116 | `Reforço = dinheiro que sai da conta principal … Cada célula é uma linha do separador “Movimentos contas”; o Sumário soma-as por tipo de conta.` | `Reforço: dinheiro que passaste da conta principal para esta conta. Rendimento: juros, dividendos ou valorização (negativo se perdeu valor).` | Separador, célula | P1 |
| Accounts.tsx:97 | aria-label `Reforço/Rendimento {conta} {mês}` | `Reforço/Rendimento em {conta}, {mês}` | Glossário (leitores de ecrã também leem) | P2 |
| Accounts.tsx:178-179 | `… Na Poupança o Sumário soma ainda a transferência automática configurada em “Configurações” (A5/B5), que não aparece aqui.` | `A poupança automática não aparece nesta lista, mas conta para o total de Poupança.` | Célula | P1 |
| Accounts.tsx:207 | `Cada tipo agrega numa coluna do Sumário: … Separador “Tipos de conta”.` | `O tipo diz em que total entra a conta: Poupança, Investimento ou Outra.` | idem | P1 |
| Accounts.tsx:242 / :322 | `A conta principal é o “Disponível” do Sumário …` / `“Disponível” do Sumário` | `A conta principal é onde recebes o vencimento; o saldo dela é o Disponível.` / `Conta principal` | Sumário | P1 |
| AccountsExtra.tsx:150 | `Receita recebida` · `Reforço noutra conta` · `Levantamento direto` · `Conta principal` | `Já o registei como receita` · `Passou para outra conta` · `Gastei-o ou levantei-o diretamente` · `Voltou para a conta principal` | Glossário (liquidação) | P1 |
| AccountsExtra.tsx:152-156 | dicas com "reforço negativo", "Disponível não volta a subir" | Uma frase de efeito por destino, ex.: `Passou para outra conta`: "O total não muda: sai desta e entra na outra." | Jargão | P1 |
| AccountsExtra.tsx:194 | `Dinheiro que sai de uma conta … Cada liquidação é uma linha própria em “Movimentos contas” (colunas “Liquidação” e “Ligado a”).` | `Tiraste dinheiro desta conta? Diz para onde foi, para os totais ficarem certos.` | Separador, colunas | P1 |
| Statement.tsx:137 | `Lê os movimentos de um extrato em PDF e compara cada débito com as despesas já registadas na folha (mesmo valor, … “dd/mm” dá confiança alta). O PDF é lido em memória e não fica guardado.` | `Escolhe o PDF do extrato. Mostramos o que já está registado e o que falta. O PDF é lido no teu navegador e não é guardado nem enviado.` ⚖ — **2026-12-16 (STMT-1):** `Escolhe o período e o PDF do extrato. Mostramos o que já está registado e o que falta. O PDF é lido no teu navegador e não é guardado nem enviado para os servidores do Pé-de-meia.` (só prometemos o que controlamos, como em privacidade.md) | Algoritmo no ecrã; reforçar privacidade | P1 |
| Statement.tsx:196 / :203 / :210 / :283 | `… como valor+N("[Categoria] dd/mm descrição") …`, `Tira o −X da despesa e junta X+N(…)…` | Remover a sintaxe; ficar só a frase de efeito, ex.: `A categoria fica memorizada para a próxima vez.` | Sintaxe de fórmula | P1 |
| Statement.tsx:193 | `… ou valor próximo mas diferente (≤ 1 € ou 3%). Só combina despesas do mesmo mês.` | `Movimentos que correspondem a mais do que uma compra, a devoluções ou a valores quase iguais.` | Algoritmo | P2 |
| Statement.tsx:250-252 | `Estes créditos estão na folha como despesa negativa …` | `Estas entradas estão registadas como reembolsos, mas parecem receitas (transferências de amigos, vendas…). Passá-las para receitas não muda a tua poupança.` | "folha", "crédito" | P1 |
| Statement.tsx:298-299 | `Na folha sem movimento neste extrato ({n})` | `Registadas, mas não aparecem neste extrato ({n})` | "folha" | P1 |
| Statement.tsx:13-24 | estados `Em falta` · `Dividida na folha` · `Ano sem separador` | `Por registar` · `Dividido em várias compras` · `Ano ainda não preparado` | Glossário | P1 |
| Payslips.tsx:45-47 | `Recibo de vencimento mês a mês, tal como está no separador “{tab}”. O estado alterna entre recebido (y) e por receber (n) …` | `Os teus vencimentos, mês a mês. Carrega no estado para marcar como recebido ou por receber. Os meses futuros contam sempre para a previsão.` | Separador, y/n | P1 |
| Payslips.tsx:51 | `{n} vencimento(s) de meses futuros estão marcados como recebidos (“y” na folha). …` | `{n} vencimentos de meses futuros estão marcados como recebidos. Marca-os como por receber; continuam a contar para a previsão.` | y/n, folha | P1 |
| Payslips.tsx:89 / :126 | títulos `(na folha {valor})` · `Na folha: y — clica para marcar como recebido (y)` | `(no recibo: {valor})` · `Recebido. Carrega para marcar como por receber.` | idem | P1 |
| Payslips.tsx:156-157 | `Tabela de retenção no separador` · `Lida do fundo do separador “{tab}”.` | Mover para Avançado | Separador | P1 |
| Expenses.tsx:75 | `Clica num valor para ver, editar, mover ou remover as compras que o compõem (os argumentos de =SUM(…) na folha) …` | `Carrega num valor para ver as compras desse mês, ou num espaço vazio para adicionar.` | Fórmula; também deve funcionar por teclado (FE-0) | P1 |
| Expenses.tsx:82 | `Espelho do separador “{tab}”, valores em €.` | *(remover)* | Separador | P1 |
| Expenses.tsx:133 | `{n} movimento(s) lidos da fórmula da célula` | `{n} compras` | Fórmula, célula | P1 |
| Expenses.tsx:154 | confirm `Remover {valor} ({nota}) de {onde}?` | Sem confirmação; toast `Compra de {valor} apagada. Desfazer` (voz §6) | Confirmação desnecessária | P2 |
| Dashboard.tsx:72 | `Do separador Sumário; depois de “hoje” é a projeção da própria folha (despesa = média dos últimos 12 meses) …` | `Depois de hoje é uma previsão, com base nos últimos 12 meses.` | Sumário | P1 |
| Dashboard.tsx:80 | `{mês} {ano}, colunas do Sumário.` | `Em {mês} de {ano}.` | idem | P1 |
| Dashboard.tsx:205 | `Todos os anos da folha … os meses futuros do Sumário …` | `Todos os anos registados. A parte às riscas é previsão.` | idem | P1 |
| Dashboard.tsx:305 / :320 | KPI `Temporárias` · `Fora do “Total” da folha` | `Extraordinárias` · `Não entram nas médias` | Glossário, folha | P1 |
| Settings.tsx:76 | `… Definidas no separador “Template despesas” e usadas por todos os separadores “Despesas AA”. …` | **Feito (#183):** `As categorias valem para todos os anos. Renomear muda o nome em todos.` Quando os anos diferem: `Nem todos os anos têm as mesmas categorias. Renomear uma muda o nome em todos os anos que a têm.`, e `só em {anos}` ao lado de cada categoria que não é de todos | Separadores, template | P1 |
| Settings.tsx:121 | `Fora do “Total” da folha; cada ano tem as suas.` | **Feito (#183):** `Cada ano tem as suas categorias pontuais.` | idem | P1 |
| Settings.tsx (avisos depois de gravar) | `“{a}” passou a “{b}” ({n} célula(s))` · `“{nome}” adicionada a {grupo} em todos os anos` | **Feito (#183):** `«{a}» passou a «{b}»` · `«{nome}» adicionada a «{grupo}» em todos os anos` · `Grupo «{grupo}» criado com «{nome}» em todos os anos`; quando não é em todos, os anos por extenso: `… em 2026 e 2027` | Célula, plural `(s)`, aspas | P1 |
| SettingsMore.tsx:24 | `Titulares de vencimento. Adicionar insere uma coluna em cada mês de todos os separadores “Receitas AA” …` | `Pessoas do agregado que recebem salário ou pensão.` | Titulares, separadores | P1 |
| SettingsMore.tsx:50 | confirm `Remover “X”? A coluna de X é apagada em todos os separadores de receitas (dá para desfazer).` | **Apagar {X}?** "Os vencimentos de {X} em todos os anos deixam de contar. Podes desfazer logo a seguir." [Apagar {X}] [Cancelar] | Coluna/separador | P1 |
| SettingsMore.tsx:57 | `A reorganizar as colunas e a recalcular a folha…` | `A atualizar…` | Interno | P1 |
| SettingsMore.tsx:143-144 | `Na projeção do Sumário … Fica no separador “Configurações” (A5, B5 e C5 = ativa).` | **Feito (#216):** a secção passou a «Limite do Disponível» (ver glossário, 2026-12-19); sem células nem «Sumário» | Células | P1 |
| SettingsMore.tsx:158 / :165-166 | `… (n até ao fim do Sumário)` · `Essas transferências estão na Poupança do Sumário mas em nenhuma conta …` | **Feito (#216):** a secção passou a «Limite do Disponível» (ver glossário, 2026-12-19); sem células nem «Sumário» | Sumário | P1 |
| IrsTables.tsx:58-63 | `… As oficiais vêm dos despachos. … Ficam guardadas no workspace, não no ficheiro; na folha fica o resultado (“tabela + acerto”).` | (Avançado) `As tabelas oficiais vêm dos despachos publicados. Se alterares uma, guardamos uma cópia tua; podes voltar à oficial.` | workspace, folha | P1 |
| IrsTables.tsx:124 | `Repor a tabela oficial “X”? As tuas alterações perdem-se.` | Manter (bom) com diálogo próprio: **Voltar à tabela oficial?** [Voltar à oficial] | Já segue a voz; trocar o `confirm()` | P2 |
| IrsTables.tsx:193 / :207 | `Manter os valores da folha …` · `Nenhum valor da folha muda.` | `Manter os valores dos recibos …` · `Nenhum valor muda.` | folha | P1 |
| IrsSituation.tsx:50 | `… Fica no separador “Situação IRS” da folha …` | `Uma linha por mudança (casamento, filho…). Vale a partir desse mês.` | Separador | P1 |
| IrsSituation.tsx:126 | `Compara a retenção de cada mês na folha com a das tabelas em vigor …` | `Confirma se o IRS descontado em cada recibo bate certo com a tabela oficial.` | Jargão | P1 |
| IrsAdjust.tsx:56 / :62 | `na folha hoje: {valor}` · `Valor da folha ({x})` | `no recibo: {valor}` · `Valor do recibo ({x})` | folha | P1 |
| Goals.tsx:56 | `Guardados no separador “Objetivos” do ficheiro. O ritmo é quanto o valor subiu em média nos últimos 12 meses.` | `O ritmo é quanto juntaste, em média, por mês nos últimos 12 meses.` | Separador | P1 |
| Income.tsx:32 / :67 / :144 | `… em todos os separadores “Receitas” …` · `A categoria fica na nota de cada valor na folha` · `Cada valor da linha “Outras receitas” da folha …` | `Vencimentos e outras receitas de todos os anos.` · *(remover)* · `Tudo o que entrou além dos vencimentos, mês a mês.` | Separadores, folha | P1 |
| Projection.tsx:27 / :64-66 / :74 / :90 | `fim da folha ({ano})` · `O Sumário projeta até … sem escrever nada no ficheiro: os últimos 12 meses da folha repetem-se …` | `até onde vão os teus dados ({ano})` · `Depois de {mês} de {ano}, a previsão repete os últimos 12 meses. Podes acrescentar subidas abaixo.` | Sumário, folha | P1 |
| charts.tsx:260 / :276 / :329 / :465 | `(projeção da app)` / `(projeção da folha)` · `tracejado: projeção da folha` · `fim da folha` · `Projeção (folha e app)` | `(previsão)` · `tracejado: previsão` · `fim dos dados` · `Previsão` | A distinção folha/app não interessa ao utilizador | P1 |
| Analysis.tsx:206 / :239 / :263 | `… meses futuros com a projeção do Sumário` · `sem Sumário` · `… despesa projetada pelo Sumário` | `… meses futuros com a previsão` · `sem dados` · `… despesa prevista` | Sumário | P1 |
| Reconciliation.tsx:40 / :53 / :98 / :103 | `… se bate com o “Disponível” da folha` · `Disponível na folha` · `… (separador Contas)` · `Saldo na folha` | `… se bate com o Disponível` · `Disponível no Pé-de-meia` · *(remover)* · `Saldo no Pé-de-meia` | folha, separador | P1 |
| App.tsx:46 | `Lê o PDF do banco, compara-o com a folha e lança o que falta.` | `Lê o extrato do banco e mostra o que falta registar.` | folha | P1 |
| App.tsx:195 | `… Fica guardado neste browser.` | `… Fica guardado neste navegador.` | Inglês | P1 |
| App.tsx:260 / :263 | tooltips `Desfazer: repor o ficheiro como estava antes da última alteração` · `Voltar a ler o ficheiro` (aria `Atualizar`) | `Desfazer {ação}` · `Ler o ficheiro outra vez` (aria igual ao texto) | Undo por ação; aria ≠ título | P2 |
| (vários) | botões `Gravar …` (AddEntry:114,325,369; Accounts; IrsTables…) | `Guardar …` | Consistência (voz §5) | P2 |
| (vários) | `+ Nova tabela`, `+ Nova categoria…` | `Adicionar tabela`, `Adicionar categoria` | voz §5 | P2 |
| (vários) | plurais `(s)` / `(es)` / `(a)` em ~25 sítios | `plural()` | voz §3 | P2 |
| index.html:2 | `<html lang="pt">` | `lang="pt-PT"` (leitores de ecrã, hifenização) | Acessibilidade | P2 |

## 2. Motor (`backend/app`) — mensagens que chegam ao ecrã

Hoje `main.py:57-60` devolve `str(exc)` de `OpError`/`WorkspaceError` como `detail` (HTTP 400) e o frontend mostra-o tal e qual. Proposta: cada `raise` passa a levar um **código** (§3) e parâmetros; o texto abaixo é o que o frontend mostra.

| Ficheiro:linha | Texto atual | Código | Proposta (ecrã) | P |
|---|---|---|---|---|
| statement.py:283-284 | `Não encontrei movimentos no PDF (formato não reconhecido). Envia-me um exemplo do teu banco para afinar o leitor.` | `pdf_unrecognized` | `Não encontrámos movimentos neste PDF. O formato do teu banco pode ainda não ser reconhecido. [Diz-nos qual é o teu banco]` — **o formulário não aceita anexos** | **P0** — convida a enviar um extrato, contra a promessa de privacidade |
| statement.py:175 | `O PDF está protegido: indica a palavra-passe` | `pdf_protected` | `Este PDF tem palavra-passe. Escreve-a no campo Palavra-passe e tenta outra vez.` | P2 |
| statement.py:176 | `Não consegui ler o PDF: {msg}` | `pdf_unreadable` | `Não foi possível ler este PDF. Confirma que é o extrato original do banco.` (msg só em detalhes) | P1 |
| statement.py:182 | `O PDF não tem texto (é uma digitalização?). Usa o PDF original do banco.` | `pdf_no_text` | `Este PDF parece ser uma digitalização. Descarrega o extrato original no site do teu banco.` | P2 |
| statement.py:287 | `{n} movimento(s) sem sinal claro foram tratados como débitos — confirma-os.` | (aviso) | `Em {n} movimentos não deu para saber se eram entradas ou saídas. Considerámo-los saídas; confirma-os.` | P2 |
| statement.py:524 | `Transferência — confirma se é despesa ou movimento entre contas` | (dica) | `Transferência: confirma se foi uma despesa ou se passaste dinheiro entre as tuas contas.` | P2 |
| main.py:950 | `O ficheiro não é um PDF` | `validation` (`file_type`) | `Escolhe um ficheiro PDF.` | P2 |
| workspaces.py:34 | `Não é um ficheiro .xlsx válido ({ExceptionClass})` | `file_invalid` | `Este ficheiro não é um ficheiro de dados do Pé-de-meia nem do Excel.` | P0 (nome de classe Python no ecrã) |
| workspaces.py:59 + 41-53 | `O ficheiro não segue o template: falta o separador 'Sumário'; não há separadores 'Receitas AA'…` | `file_invalid` (`reason: not_template`) | `Este ficheiro do Excel não foi criado pelo Pé-de-meia. Começa do zero ou abre um ficheiro de dados do Pé-de-meia.` [Começar do zero] (detalhe em Avançado) | P0 (bloqueia novos) |
| workspaces.py:91 (e 129,143,166,175) | `Workspace '{id}' não existe` | `not_found` (`entity: folder`) | `Esta pasta já não está disponível. Escolhe-a outra vez.` | P1 |
| workspaces.py:102 / :106 | `Dá um nome ao workspace` / `Já existe um workspace chamado 'X'` | `validation` (`name_empty` / `name_duplicate`) | `Dá um nome a esta casa.` / `Já tens uma pasta chamada «X».` | P1 |
| main.py:90 | `Escolhe um ficheiro .xlsx` | `validation` | *(desaparece com a escolha de pasta)* | — |
| workbook_ops.py:156 | `Não há alterações para desfazer` | `nothing_to_undo` | `Não há nada para desfazer.` | P2 |
| workbook_ops.py:174 | `O ficheiro não tem o separador '{Despesas} {26}'` | `year_missing` | `{ano} ainda não está preparado. [Preparar {ano}]` | P0 (P0-12) |
| workbook_ops.py:180 / :184 / :256 / :373 / :552 / :677 / :708 / :731 / :736 | `'{sheet}' não tem cabeçalho de meses` · `… não tem linha 'Total'` · `O Sumário não tem a coluna 'Eventos'` … | `file_damaged` | `O ficheiro de dados tem uma parte que o Pé-de-meia não reconhece ({o quê, em palavras}). Se o alteraste fora da app, por exemplo no Excel, repõe uma cópia de segurança. [Ver cópias]` | P1 |
| workbook_ops.py:189 / xlsx_writer.py:69 | `Valor inválido: {x}` / `Valor numérico inválido para a folha: {x}` | `validation` (`amount_invalid`) | `Escreve um número, por exemplo 12,50.` | P1 |
| workbook_ops.py:208 | `A célula {sheet}!{F12} tem uma fórmula que não é =SUM(valores): {fórmula}` | `cell_not_editable` | `Este valor foi escrito à mão no ficheiro. Abre {categoria} · {mês} em Despesas e usa «Transformar em despesa» para o poderes alterar. Não alterámos nada.` (feito na #229) | P1 |
| workbook_ops.py:262 | `Categoria 'X' não existe em {sheet}` | `not_found` (`category`) | `A categoria «X» não existe em {ano}. Escolhe outra ou cria-a nas Definições.` | P1 |
| workbook_ops.py:275 / :379 / main.py:291 | `O valor não pode ser 0` | `validation` (`amount_zero`) | `Escreve um valor diferente de 0.` | P2 |
| workbook_ops.py:325 / :454 | `O valor não pode ser 0 (usa Remover)` | `validation` (`amount_zero_use_delete`) | `Escreve um valor diferente de 0. Para tirar esta compra, usa Apagar.` | P2 |
| workbook_ops.py:312 / :417 / :446 | `A despesa mudou entretanto na folha — atualiza a página e tenta de novo` | `conflict` | `Esta despesa foi alterada entretanto (noutra janela ou no Excel). Mostramos agora a versão mais recente; tenta outra vez.` (o frontend recarrega sozinho) | P1 |
| workbook_ops.py:290 / :340 / :430 / :471 / main.py:847,940 | `Nada para adicionar` / `Nada para gravar` | `validation` (`nothing_selected`) | `Escolhe pelo menos um item.` (melhor: botão desativado com esta razão) | P2 |
| workbook_ops.py:500 | `Âmbito inválido (usa 'mes' ou 'a_partir')` | `engine_bug` | (nunca devia chegar ao ecrã) → texto de `engine_crash` | P1 |
| workbook_ops.py:546 / :681 / :712 | `Pessoa {n} não existe em {sheet}` | `not_found` (`person`) | `Esta pessoa não está registada em {ano}.` | P1 |
| workbook_ops.py:666 | `Os vencimentos líquidos já estão arredondados ao cêntimo` | (informação) | `Os vencimentos já estão arredondados ao cêntimo. Não há nada a mudar.` | P2 |
| workbook_ops.py:763 | `Data do objetivo deve ser AAAA, AAAA-MM ou AAAA-MM-DD` | `validation` (`date_format`) | `Escolhe uma data.` (usar seletor de mês/ano, não texto livre) | P1 |
| workbook_ops.py:794 / :821 | `Métrica desconhecida: {x}` | `engine_bug` | → `engine_crash` | P1 |
| workbook_ops.py:927 | `A folha não tem 'Template despesas' e separadores 'Despesas AA' — não é possível gerir categorias` | `file_damaged` | ver linha `file_damaged` acima | P1 |
| workbook_ops.py:983 / :1068 / :1110 etc. | `Já existe 'X'` / `Já existe 'X' em {tab}` | `validation` (`name_duplicate`) | `Já existe uma categoria chamada «X».` | P2 |
| accounts.py:230 | (por omissão) `investment_accounts=("Trade Republic", "Scrambleup", "Revolut", "XTB")` | — | Remover; perguntar as contas ao utilizador (P0-7). Texto do UI em §1.4 Accounts.tsx:32-34 | P0 |
| accounts.py:236 | `As contas já estão ativas neste ficheiro` | `conflict` | `Já acompanhas cada conta em separado.` | P2 |
| accounts.py:367 | `As contas ainda não estão ativas — ativa-as nas Definições` | `precondition` | `Primeiro escolhe as tuas contas. [Escolher contas]` | P1 |
| accounts.py:382 (hoje :200) | `'Agrega em' tem de ser um de: Investimento, Poupança, Outras contas` | `validation` (`invalid`) | `Escolhe o tipo da conta: Conta à ordem, Conta poupança ou Investimento.` (2026-12-24; era `Escolhe em que total entra: Poupança, Investimento ou Outra.`) | P1 |
| accounts.py:433 | `O tipo 'X' está em uso por: A, B` | `validation` (`in_use`) | `Não dá para apagar o tipo «X»: as contas A e B usam-no. Muda-lhes o tipo primeiro.` | P2 |
| accounts.py:606 / :616 / :654 | `Indica o valor a liquidar` · `Escolhe a receita recebida a que a liquidação corresponde` · `Liquidação não encontrada` | `validation` / `not_found` | `Escreve quanto tiraste.` · `Escolhe a receita onde já registaste este dinheiro.` · `Esta saída já não existe.` | P1 |
| people.py:121 / :197 | `'{tab}' tem {w} colunas por mês mas o Sumário tem {n} pessoas` | `file_damaged` | ver `file_damaged` | P1 |
| people.py:190 | `Tem de ficar pelo menos uma pessoa` | `validation` | `O agregado precisa de pelo menos uma pessoa.` | P2 |
| savings_rule.py:109 | `A folha não tem o separador 'Configurações'` | `file_damaged` | ver `file_damaged` | P1 |
| irs_situation.py:178 | `Não há tabelas de IRS para {mm/aaaa}: cria uma em Definições → Tabelas de IRS` | `irs_table_missing` | `Ainda não temos as tabelas de IRS de {mês} de {ano}. Escreve o vencimento líquido ou cria uma tabela em Definições › Avançado.` | P1 |
| main.py:1079-1087 | `Tabela {id}: o último escalão tem de ser 'sem limite'` … | `validation` | (Avançado; manter, em pt-PT, com o nome da tabela) | P2 |
| xlsx_writer.py:294 | `Gravação recusada: a parte {name} do ficheiro ficaria inválida ({e})` | `write_refused` | `Não guardámos esta alteração porque podia estragar o ficheiro de dados. Nada foi alterado. [Detalhes para o suporte]` | P1 |
| main.py:63-68 (422) | mensagens de validação do FastAPI em inglês (`field required`…) | `validation` | Texto genérico: `Falta preencher um campo.` (só no harness; em produção não existe FastAPI) | P2 |

## 3. Códigos de erro do motor

Contrato proposto para FE-1 (`EngineError`): `{ code, params?, field?, detail? }`. O frontend escolhe o texto pelo `code`; `detail` (técnico, pt-PT ou inglês) só aparece em **Detalhes para o suporte**, junto com a versão. O motor **nunca** devolve nomes de classes, caminhos, células ou fórmulas fora de `detail`.

| Código | Quando | Texto no ecrã (título · corpo) | Ação principal | Onde aparece | Desfazer? |
|---|---|---|---|---|---|
| `validation` | Dados do formulário inválidos (`params.rule`: `amount_zero`, `amount_invalid`, `name_empty`, `name_duplicate`, `date_format`, `nothing_selected`, `in_use`, `file_type`…; no ficheiro novo, as regras da §3.1, com `params.field`) | Texto por regra, junto ao campo (ver §2 e §3.1). Genérico: "Há um campo por corrigir." | Foco no campo | Inline no formulário | — |
| `conflict` | O item mudou desde que o ecrã foi lido (outra janela, Excel) | **Isto mudou entretanto.** Mostramos agora a versão mais recente. Tenta outra vez. | (recarrega sozinho) | Toast | — |
| `not_found` | Item, conta, categoria, pessoa ou pasta já não existe (`params.entity`) | **«{nome}» já não existe.** Pode ter sido apagado noutra janela. | Fechar | Toast / inline | — |
| `precondition` | Falta um passo antes (ex.: contas não escolhidas) | **Falta um passo.** {o quê} | Botão para o passo | Inline | — |
| `year_missing` | Escrever num ano que o motor não cria: antes do primeiro, no meio de dois anos ou depois do limite (P0-12, ADR-0010) | **Os teus dados começam em {primeiro ano}.** Não dá para registar em {ano}. · Nos outros casos: **O ficheiro não tem o ano {ano}.** Para registares noutro ano, escolhe-o acima. | **Registar em {primeiro ano}** (só no primeiro caso) | Inline, no formulário | — |
| `permission_lost` | O navegador perdeu acesso à pasta | **Sem acesso à pasta «{pasta}».** As alterações que ainda não foram guardadas continuam aqui. | **Dar acesso outra vez** | Estado de armazenamento (7) + toast | — |
| `external_change` | O ficheiro foi alterado fora da app desde a última leitura | **O ficheiro foi alterado noutro programa.** Para não perderes nada, vamos usar a versão do ficheiro. · Com alterações por guardar: Para não perderes nada, a tua versão vai para uma cópia de segurança. Depois de usares a versão do ficheiro, «Desfazer» volta à tua. | **Usar a versão do ficheiro** | Estado (8); com alterações por guardar, também toast persistente | — |
| `locked_elsewhere` | Outra janela/separador tem a pasta aberta para escrita | **Esta pasta está aberta noutra janela.** Só uma janela pode guardar de cada vez. Com uma alteração por guardar nesta janela, em vez da segunda frase: As alterações que ainda não foram guardadas continuam aqui. Para as guardares, carrega em «Usar aqui». (#305) | **Usar aqui** | Estado (9) | — |
| `read_only` | Subscrição terminada (`params.reason: subscription`) ou ficheiro mais recente que a app (`reason: newer_file`) | Subscrição: **Só leitura.** A tua subscrição terminou; podes ver e descarregar tudo. · Ficheiro: **Este ficheiro precisa de uma versão mais recente da app.** | **Renovar subscrição** / **Recarregar** | Estado (12/13); botão de escrita desativado com a razão | — |
| `writes_paused` | Kill switch remoto (P0-8) | **Alterações em pausa.** Estamos a corrigir um problema; os teus dados estão como estavam. Tenta daqui a pouco. ⚖ | — | Banner | — |
| `write_failed` | Erro ao gravar (`params.reason`: `disk_full`, `busy` (ficheiro bloqueado por outro programa), `io`, `unknown`) | **Não foi possível guardar.** {O disco está cheio. \| Fecha o ficheiro no Excel e tenta outra vez. \| —} As tuas alterações continuam aqui. | **Tentar outra vez** · Descarregar ficheiro | Estado (6) + toast persistente | — |
| `write_refused` | O motor recusou gravar porque o ficheiro ficaria inválido | **Não guardámos esta alteração.** Podia estragar o ficheiro de dados; nada foi alterado. | Detalhes para o suporte | Toast persistente | — |
| `file_invalid` | Ficheiro escolhido não é xlsx ou não é do Pé-de-meia (`reason`: `not_xlsx`, `not_template`, `damaged`, #362) | **Este ficheiro não é do Pé-de-meia.** Começa do zero ou abre um ficheiro de dados do Pé-de-meia. | **Começar do zero** | Onboarding / diálogo | — |
| `file_damaged` | Falta uma parte esperada (separador, linha Total, cabeçalho de meses…) | **Há uma parte do ficheiro que não reconhecemos.** Se o alteraste fora da app, por exemplo no Excel, repõe uma cópia de segurança. | **Ver cópias de segurança** | Banner na página afetada | — |
| `cell_not_editable` | Valor escrito à mão que a app não consegue dividir em despesas | **Este valor foi escrito à mão no ficheiro.** Abre {categoria} · {mês} em Despesas e usa «Transformar em despesa» para o poderes alterar. Não alterámos nada. | Transformar em despesa (no painel) | Painel do item / toast | Sim |
| `too_large` | Ficheiro ou PDF acima do limite (`params.limit`) | **Este ficheiro é demasiado grande ({tamanho}).** O máximo é {limite}. | — | Inline | — |
| `pdf_protected` / `pdf_no_text` / `pdf_unreadable` / `pdf_unrecognized` | Importar extrato | Ver §2 (statement.py) | — | Inline | — |
| ~~`irs_table_missing`~~ | Removido em 2026-12-20 (ADR-0009) | — | — | — | — |
| `nothing_to_undo` | Desfazer sem histórico | **Não há nada para desfazer.** | — | Toast | — |
| `offline` | Pedido aos servidores (conta, subscrição) sem rede | **Sem ligação à internet.** Continuas a poder trabalhar; os dados são guardados na pasta. | — | Estado (11) | — |
| `session_expired` | Sessão da conta expirou | **A tua sessão terminou.** Entra outra vez; os teus dados continuam na pasta. | **Entrar** | Diálogo | — |
| `unsupported_browser` | Sem File System Access | Ver privacidade §6 (modo limitado) | **Continuar em modo limitado** | Ecrã de entrada | — |
| `folder_empty` | A pasta escolhida não tem ficheiro de dados (ou só tem um vazio, de uma criação interrompida, sem cópias). `params.other_files`: há ficheiros que não são da app; `params.backups`: cópias de um ficheiro anterior | Não é um erro: abre o ecrã de início. Sem outros ficheiros: **Pasta pronta para começar**, com o texto da §4 (3a) e, se `backups` > 0, o aviso das cópias. · Com outros ficheiros: **Esta pasta já tem outros ficheiros.** Podemos guardar aqui o ficheiro de dados. Não mexemos nos outros ficheiros. Para manter tudo arrumado, sugerimos uma pasta só para o Pé-de-meia. Dica: na janela do navegador, usa «Nova pasta». | **Começar do zero** · Abrir ficheiro de dados · Escolher outra pasta. Com outros ficheiros: **Escolher outra pasta** · Usar esta pasta mesmo assim (passa ao primeiro ecrã) | Ecrã de entrada da pasta | — |
| `file_old_format` | O livro não tem versão do formato ou tem uma antiga (ADR-0007). A app nunca o converte | **O ficheiro de dados desta pasta está num formato antigo.** O Pé-de-meia já não abre este formato. Converte o ficheiro para o formato atual e volta a escolher a pasta. Não alterámos nada. | **Escolher outra pasta** | Ecrã de entrada da pasta; inline ao escolher um ficheiro | — |
| `file_newer_format` | O livro tem uma versão do formato mais recente do que a app | **Este ficheiro precisa de uma versão mais recente da app.** Recarrega a página para atualizar a app. Não alterámos nada. | **Escolher outra pasta** | Ecrã de entrada da pasta; inline ao escolher um ficheiro | — |
| `engine_load_failed` | O motor não carregou ao abrir a app (worker recusado, ficheiros do motor em falta ou corrompidos, sem rede na primeira visita) | Não foi possível preparar a app. Recarrega a página para tentar outra vez. | **Recarregar** | Ecrã de arranque e ecrã de entrada da pasta | — |
| `engine_crash` | O worker/motor terminou ou rebentou (inclui `engine_bug`: erros "impossíveis") | **A app teve um problema e foi reiniciada.** O que já estava guardado está seguro. Se a última alteração não aparecer, volta a fazê-la. | **Recarregar** · Detalhes para o suporte | Banner (FE-1) | — |
| `unknown` | Qualquer erro sem código (fallback) | **Algo correu mal.** Tenta outra vez. Se continuar, envia-nos os detalhes para o suporte. | **Tentar outra vez** | Toast | — |

**Detalhes para o suporte** (texto copiável, nunca com dados financeiros): `Código: {code} · Versão: {versão} · {data/hora}`. ⚖ confirmar que `detail` nunca inclui valores, nomes ou descrições antes de o tornar copiável.

### 3.1 Regras de `validation` com campo (2026-12-24, #276)

O motor envia `params.rule` e `params.field` (o caminho do campo nas respostas, com pontos e índices a partir de 0: `household`, `people.0.name`, `people.0.net`, `start_year`, `start_month`, `groups.2.name`, `groups.2.categories.1`, `groups.2.categories` (grupo sem categorias), `accounts.0.name`, `accounts.0.type`, `accounts.0.balance`, `opening_available` (o saldo da conta principal, #298), ou a lista: `people`, `groups`, `accounts`). Em `too_many`, `params.max` dá o limite e, em `groups`, `params.items` diz se são grupos ou categorias. A app escolhe o texto por regra e pelo tipo de campo. Os nomes e números entre chavetas vêm das respostas que a app já tem, nunca do `detail`. Os textos são os da validação no navegador ([assistente.md](assistente/assistente.md) §6): o erro do motor é só a rede de segurança.

| `params.rule` | Campo | Texto junto ao campo |
|---|---|---|
| `required` | nome da casa · pessoa · grupo · categoria · conta | «Escreve o nome da casa.» · «Escreve o nome da pessoa.» · «Escreve o nome do grupo.» · «Escreve o nome da categoria.» · «Escreve o nome da conta.» |
| `required` | `people` (nenhuma pessoa) | «Escreve o nome da pessoa.» (na primeira linha) |
| `required` | `groups` (nenhum grupo) | «Precisas de pelo menos um grupo com uma categoria.» |
| `required` | grupo sem categorias | «Acrescenta uma categoria ou remove o grupo.» |
| `not_text` | qualquer nome | Genérico: «Há um campo por corrigir.» (só por erro da app; a pessoa não o consegue provocar) |
| `invalid_chars` | qualquer nome | «Este nome tem um carácter invisível que não se pode guardar. Apaga o nome e escreve-o outra vez.» |
| `too_long` | qualquer nome | «Usa até 60 caracteres. Tens {n}.» |
| `leading_char` | qualquer nome | «O nome não pode começar por «{carácter}».» |
| `parentheses` | pessoa | «O nome não pode ter parênteses.» |
| `not_number` | vencimento · saldo da conta principal · saldo | «Escreve um número, por exemplo 12,50.» |
| `negative` | vencimento | «O vencimento não pode ser negativo.» |
| `duplicate` | pessoa | «Já há uma pessoa com este nome.» |
| `duplicate` | grupo · categoria | «Já existe «{nome}» no grupo «{grupo}».» · «Já existe «{nome}» como nome de grupo.» |
| `duplicate` | conta | «Já tens uma conta com este nome.» |
| `reserved` | grupo · categoria | «A app já usa «{nome}» para outra coisa. Escolhe outro nome.» |
| `too_many` | `people` · `groups` · categorias · `accounts` | «Podes ter até 6 pessoas.» · «Podes ter até 30 grupos.» · «Podes ter até 200 categorias.» · «Podes ter até 100 contas.» |
| `out_of_range` | `start_year` · `start_month` | «Escolhe um ano entre 2000 e {ano atual + 1}.» · «Escolhe um mês de janeiro a dezembro.» |
| `invalid` | tipo de conta | «Escolhe o tipo da conta: Conta à ordem, Conta poupança ou Investimento.» |
| `invalid` | outro campo, ou regra desconhecida | Genérico: «Há um campo por corrigir.» |

- Com campo conhecido, o aviso do motor no passo «Rever» leva a ligação «Ir para {passo}» (assistente.md §4.7). Sem campo, ou com uma regra que a app não conhece, só o genérico.
- Hoje o motor devolve os nomes repetidos com o código `conflict`, não `validation`. A app escolhe o texto pela regra `duplicate`, seja qual for o código; o `conflict` sem regra continua a ser «A pasta já tem um ficheiro de dados» (§4).

## 4. Assistente de início (2026-12-24, #276)

Texto completo e contexto em [assistente/assistente.md](assistente/assistente.md). Nenhum código de erro novo. Exemplos com a casa inventada «Casa Ferreira».

**Entradas**

| Onde | Texto |
|---|---|
| 3a, título e corpo | **Pasta pronta para começar** · «A pasta «{pasta}» ainda não tem um ficheiro de dados. Podes começar do zero, respondendo a umas perguntas, ou abrir um ficheiro de dados que já tenhas.» |
| 3a, ações | **Começar do zero** · Abrir ficheiro de dados («O ficheiro original fica como está.») · Escolher outra pasta. Com respostas em memória: **Continuar onde ficaste** · Recomeçar |
| 3a, nota | «Só criamos o ficheiro de dados no fim. Até lá, não mudamos nada na pasta.» |
| 3a, pasta só com cópias de um ficheiro anterior (`Notice` info) | «Esta pasta tem {n} cópias de segurança de um ficheiro anterior. Se começares do zero, ficam guardadas à parte.» (1: «Esta pasta tem 1 cópia de segurança de um ficheiro anterior. Se começares do zero, fica guardada à parte.») |
| 3a e L1, depois de «Recomeçar» | «Respostas apagadas. [Desfazer]»; ao desfazer, anúncio «Respostas repostas.» |
| L1, ações | **Abrir ficheiro de dados** · Começar do zero (ou Continuar onde ficaste · Recomeçar) · Ver os dados de exemplo |
| L1, nota | «Se começares do zero, respondes a umas perguntas e criamos o ficheiro nesta janela. No fim, descarrega-o para o guardares.» |

**Remover e desfazer** (linha no sítio do item, sem tempo): «Pessoa «{nome}» removida.» · «Categoria «{nome}» removida.» · «Grupo «{nome}» removido, com {n} categorias.» (1: «com 1 categoria») · «Conta «{nome}» removida.» · sem nome: «Categoria sem nome removida.», «Grupo «sem nome» removido, …», «Pessoa sem nome removida.», «Conta sem nome removida.» · «Lista sugerida reposta.» Ao desfazer: «Categoria «{nome}» reposta.» · «Grupo «{nome}» reposto.» · «Pessoa «{nome}» reposta.» · «Conta «{nome}» reposta.» · «A tua lista voltou.»

**Validação**: §3.1. Resumo com 2 erros ou mais: «Há {n} campos por corrigir.»

**Erros ao criar**

| Caso | Código | Texto |
|---|---|---|
| A pasta já tem um ficheiro de dados | `conflict` | **Esta pasta já tem um ficheiro de dados** · «Foi criado entretanto, talvez noutra janela. Não alterámos nada.» · [Abrir o ficheiro desta pasta] · [Escolher outra pasta] · «Se escolheres outra pasta, as tuas respostas continuam aqui.» |
| Sem acesso à pasta | `permission_lost` | **Sem acesso à pasta «{pasta}»** · «Não criámos nada. As tuas respostas continuam aqui.» · [Dar acesso outra vez] · [Escolher outra pasta] |
| Falha do motor | `engine_crash` | **Não foi possível criar o ficheiro de dados** · «Não ficou nada na pasta. As tuas respostas continuam aqui.» (modo limitado: «As tuas respostas continuam aqui.») · [Tentar outra vez] · Detalhes para o suporte |
| Erro ao gravar na pasta | `write_failed` | **Não foi possível criar o ficheiro de dados** · «{O disco está cheio. \| —} As tuas respostas continuam aqui.» · [Tentar outra vez] |
| Motor ainda a carregar | — | Botão «A preparar a app… {n}%» |
| Motor não carregou | `engine_load_failed` | o texto do código, e por cima: «As tuas respostas perdem-se ao recarregar.» |
| Criação demorada (> 5 s) | — | «Ainda a criar. Não feches esta janela.» |

**Pronto**

| Onde | Texto |
|---|---|
| Modo pasta | **Está tudo pronto** · «O ficheiro de dados está na pasta «{pasta}». A partir de agora, cada alteração fica guardada lá, com uma cópia de segurança.» · [Começar a usar] |
| Cópias de um ficheiro anterior (n > 0) | **Cópias de um ficheiro anterior** · «Esta pasta tinha {n} cópias de segurança de um ficheiro anterior. Guardámo-las à parte, numa pasta chamada «anteriores», dentro da pasta das cópias de segurança. Não apagámos nada.» (1: «tinha 1 cópia de segurança … Guardámo-la à parte …») |
| Modo limitado | **O ficheiro de dados está criado** · «Por agora, só existe neste navegador, que o pode apagar sem avisar. Descarrega-o e guarda-o numa pasta tua para não o perderes.» (2026-12-28; sem cópia no navegador: «Por agora, só existe nesta janela. …») · [Descarregar ficheiro] · Continuar sem descarregar |
| Depois de descarregar | «Ficheiro descarregado. Da próxima vez, escolhe «Abrir ficheiro de dados» e abre este ficheiro. Se o navegador lhe juntar «(1)» ao nome, é este o mais recente.» |

Sem toast ao entrar na app depois do assistente: o toast «Pasta «{pasta}» pronta. …» de ligar-pasta §3 é só para quem abre um ficheiro que já tinha (3b).

**Indicador** (ligar-pasta §7, linha 1c): «Ficheiro por criar» · «Modo limitado · ficheiro por criar» · «Modo limitado · ficheiro por descarregar», com os popovers da tabela de ligar-pasta.

## 5. Cópia neste navegador (2026-12-28, #294)

Contexto em [ligar-pasta/ligar-pasta.md](ligar-pasta/ligar-pasta.md) §5. Nenhum código de erro novo. {quando} segue o indicador: «agora mesmo», «há 3 min», «às 14:05», «ontem às 18:20», «a 12/12 às 09:05».

**Entrada do modo limitado**

| Onde | Texto |
|---|---|
| L0 | «Neste navegador, abres ou crias um ficheiro de dados e, no fim, **descarregas** esse ficheiro. Só conta o que descarregares.» · «Entre visitas, pode ficar uma cópia neste navegador, que a pode apagar sem avisar. Não há cópias de segurança automáticas.» · a frase de privacidade do modo limitado · só em ecrãs de computador: «Para guardar diretamente na tua pasta, usa o Chrome ou o Edge num computador.» |
| L1, nota | «O ficheiro abre só neste navegador. Quando acabares, descarrega-o para guardares as alterações.» |
| L1, com cópias por descarregar (`Notice` aviso) | «Tens um ficheiro por descarregar: «{ficheiro}».» · [Voltar a este ficheiro] (n > 1: «Tens {n} ficheiros por descarregar.» · [Ver estes ficheiros]) |
| L1, com a última cópia descarregada (`Notice` info) | «Descarregaste «{ficheiro}» {quando}. Não encontras o ficheiro?» · [Descarregar outra vez] · Apagar a cópia |
| L1, confirmar | **Apagar a cópia de «{ficheiro}»?** · «Confirma primeiro que tens o ficheiro. Sem ele, perdes estes dados.» · [Apagar a cópia] · Cancelar |

**Retomar** (antes de qualquer outro ecrã)

| Caso | Texto |
|---|---|
| Alterações por descarregar | **Tens {n} alterações por descarregar** (1: «Tens 1 alteração por descarregar») · ««{ficheiro}» · última alteração {quando}» · «O que fizeste está só neste navegador, que o pode apagar sem avisar. Descarrega o ficheiro para não o perderes.» |
| Ficheiro novo, nunca descarregado | **Tens um ficheiro novo por descarregar** · ««{ficheiro}» · criado {quando}» (com alterações: «última alteração {quando}») · o mesmo corpo |
| Ações | **Continuar com este ficheiro** · Descarregar ficheiro · Abrir outro ficheiro · Apagar estas alterações (1: «Apagar esta alteração»; ficheiro novo: «Apagar este ficheiro») |
| Nota, com alterações | «Se continuares, já não podes desfazer o que fizeste antes.» |
| Confirmar apagar | **{ação}?** · «Perdes o que não descarregaste e não podes voltar atrás. Os ficheiros que já tens ficam como estão.» · ficheiro novo: «Nunca o descarregaste. Se o apagares, perdes tudo o que tem e não podes voltar atrás.» |
| Não foi possível apagar | «Não foi possível apagar. Tenta outra vez.» |
| O motor parou ao abrir | «Não foi possível abrir. Tenta outra vez.» (o título e as ações ficam) |
| Depois de descarregar | **Confirma que o ficheiro ficou guardado** · «O navegador não confirma se a descarga terminou. Procura «{ficheiro}» nos teus ficheiros; se houver vários, é o mais recente. Se não o encontrares, descarrega outra vez. Quando confirmares, apagamos a cópia deste navegador.» · Descarregar outra vez · Já tenho o ficheiro |
| Leitor de ecrã, ao descarregar | «Descarga pedida ao navegador. Confirma que o ficheiro ficou guardado.» · a partir da segunda vez: «Descarga pedida outra vez.» · em L1: «Descarga pedida ao navegador.» |
| Leitor de ecrã, ao apagar a cópia em L1 | «Cópia apagada.» |
| Não abre (danificado ou formato antigo) | **Não conseguimos abrir este ficheiro** · «A cópia neste navegador pode estar danificada ou num formato antigo. Não apagámos nada: podes descarregá-la ou abrir outro ficheiro.» |
| Não abre (`file_newer_format`) | **Este ficheiro precisa de uma versão mais recente da app** · «Recarrega a página para atualizar a app. Não apagámos nada.» · [Recarregar] |
| Várias cópias | «Há mais {n} ficheiros por descarregar.» (1: «Há mais 1 ficheiro por descarregar.»; só conta os que ainda não foram descarregados) · Ver o ficheiro seguinte |

**Na app**

| Onde | Texto |
|---|---|
| Popover, tudo descarregado | «As próximas alterações ficam só neste navegador até descarregares o ficheiro.» |
| Popover, por descarregar | «O que fizeste está só neste navegador, que o pode apagar sem avisar. Descarrega o ficheiro para não o perderes.» |
| Popover e faixa, sem cópia no navegador | «Não conseguimos deixar uma cópia neste navegador. Descarrega o ficheiro antes de fechares esta janela, para não perderes nada.» · [Descarregar ficheiro] |
