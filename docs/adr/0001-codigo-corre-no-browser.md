# ADR-0001 — Onde corre o código: app web no browser, servida pelo SaaS

**Estado:** decidido (2026-12-15). Substitui a opção anterior de uma app local instalada.

## Contexto
O dono quer correções over the air (cada deploy chega a todos no próximo carregamento) e nada instalado além dos dados. O livro `.xlsx` continua a ser a fonte de verdade e tem de continuar utilizável como folha de cálculo.

## Decisão
- **Interface + motor** são ficheiros estáticos com versão, servidos pelo SaaS (CDN). O motor corre num **Web Worker** no browser.
- **Ficheiros locais** pela **File System Access API**: o utilizador escolhe uma pasta uma vez (`showDirectoryPicker`); a app lê e grava `data.xlsx` e `backups/` lá. O acesso fica no IndexedDB; a permissão renova-se por sessão ou fica permanente (Chrome 122+).
- **Browsers:** modo completo no Chrome e no Edge (desktop). Safari e Firefox ficam num **modo limitado**: abrir o ficheiro, editar em memória, «Descarregar» para guardar; sem backups automáticos. No iPhone e no iPad, modo limitado; no Android, ver a [ADR-0011](0011-telemoveis.md).
- Sem servidor local, sem instalador, sem auto-atualização.

| | SaaS | Computador do utilizador |
|---|---|---|
| Guarda | app estática, conteúdo (tabelas de IRS, perfis de bancos, templates); contas e faturação só na fase de monetização | `data.xlsx`, `backups/`, definições que pertencem aos dados |
| Corre | serve o código | **todo o processamento**, no browser |
| Dados | o código desce | os dados financeiros **nunca sobem** |

## Consequências
- **Compromisso aceite:** o código que lê os dados é servido a cada carregamento. Um servidor comprometido, alguém de dentro ou um deploy errado podiam ler e enviar os dados. «Os dados não são enviados» é uma **garantia operacional**, não só técnica. Mitigações P0: CSP estrita, sem `dangerouslySetInnerHTML`/`eval`, Pyodide e pacotes servidos pela própria origem, nenhum pedido de rede além da própria origem (P0-9, P0-11).
- **Raio de impacto:** um deploy errado pode gravar no livro de todos ao mesmo tempo. Exige lançamento gradual, reversão rápida e versão do template no livro (P0-8).
- ~~Telemóveis não têm File System Access: a app exige ≥ 768 px; nos telemóveis há uma mensagem e a demo.~~ Substituída pela [ADR-0011](0011-telemoveis.md) (2026-12-24): a app funciona nos telemóveis, em modo limitado no iOS.
- `workspaces/` e `workspaces.json` são do harness de desenvolvimento, não do modelo final.
