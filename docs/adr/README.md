# Decisões de arquitetura (ADR)

Registo versionado das decisões que limitam o desenho do Pé-de-meia. O plano completo (fases, prioridades P0–P3, pacotes FE/DW, progresso) continua no roadmap do dono; aqui fica o que um agente ou programador precisa para não contrariar uma decisão.

| ADR | Decisão | Estado |
|---|---|---|
| [0001](0001-codigo-corre-no-browser.md) | O código corre no browser, servido pelo SaaS; só os dados ficam na pasta do utilizador | Decidido 2026-12-15 (ponto dos telemóveis substituído por 0011) |
| [0002](0002-motor-em-pyodide.md) | O motor Python corre em Pyodide | Decidido 2026-12-15 (spike confirmado) |
| [0003](0003-ponto-de-ligacao-da-api.md) | Uma só costura de transporte; rotas sem framework no worker | Decidido 2026-12-15 (implementado) |
| [0004](0004-gratis-primeiro.md) | Lançar primeiro grátis e sem contas; monetizar no fim | Decidido 2026-12-15 |
| [0005](0005-porta-de-armazenamento.md) | Porta de armazenamento: o motor usa caminhos; o adaptador sincroniza com a pasta | Decidido 2026-12-15 |
| [0006](0006-datas-nos-itens-e-fundo-de-emergencia.md) | Datas na nota «dd/mm» dos itens; fundo de emergência em `_app`; vista de crise no frontend | Aceite 2026-12-18 |
| [0007](0007-um-formato-de-livro.md) | Um só formato de livro (versão em `_app`); os livros antigos passam pelo script de migração; a app nunca converte | Aceite 2026-12-19 |
| [0008](0008-livro-deixa-de-funcionar-sozinho.md) | O livro deixa de ter de funcionar sozinho no Excel e no Google Sheets: é o armazenamento da app; o avaliador e a escrita cirúrgica ficam porque a app lê os valores em cache | Aceite 2026-12-20 |
| [0009](0009-so-vencimento-liquido.md) | Só vencimento líquido: saem o IRS, os vencimentos brutos e as tabelas de retenção; um livro com bruto continua a abrir e só se lê o líquido | Aceite 2026-12-20 |
| [0010](0010-anos-e-livro-em-branco-pelo-motor.md) | O motor cria os anos quando são precisos (até ao ano atual + um horizonte do livro, por omissão 10) e gera o livro em branco; o openpyxl só escreve ficheiros novos | Aceite 2026-12-23 |
| [0011](0011-telemoveis.md) | A app funciona nos telemóveis: o modo depende do browser e não da largura; iOS em modo limitado; cópia de recuperação local em todo o modo limitado (2026-12-28); Android em modo de pasta depois de verificado | Aceite 2026-12-24 |
| [0012](0012-movimentos-entre-contas.md) | Um movimento entre contas tem origem e destino e fica em linhas próprias, nunca somado aos do mesmo mês; o rendimento fica à parte; o formato do livro não muda | Aceite 2026-12-28 |

Nova decisão: copia o formato de uma existente (Contexto · Decisão · Consequências), numera a seguir e acrescenta-a a esta tabela. Uma decisão substituída não se apaga: marca-se «Substituída por NNNN».
