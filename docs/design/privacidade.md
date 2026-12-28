# Promessa de privacidade — Pé-de-meia (DW-1)

> Para: dono do produto (aprovação), jurista (revisão) e frontend (aplicação).
> Base: ADR-001 (a app e o motor vêm dos servidores e correm no navegador; só os dados ficam na pasta do utilizador) e P0-9 / P0-11 (a garantia é **operacional**).
> **⚖** = afirmação que precisa de revisão jurídica antes de publicar.

---

## 1. Frase principal (para aprovação)

**Proposta final:**

> **Os teus dados financeiros ficam guardados na pasta que escolheres e não são enviados para os servidores do Pé-de-meia.** ⚖

| Mudança face ao ponto de partida | Porquê |
|---|---|
| + "guardados" | Diz o que acontece aos dados (ficam *guardados*), não só onde estão. Lê-se melhor em voz alta. |
| Mantém "na pasta que escolheres" | É verdade também quando a pasta está no OneDrive/iCloud. "Nunca saem do teu computador" seria **falso** nesse caso. |
| Mantém "servidores do Pé-de-meia" | Promete só o que controlamos. Não promete nada sobre o navegador, extensões, sincronização ou o próprio computador. |
| **"não são enviados"** (decidido em 2026-12-15) ⚖ | Promessa factual e verificável, mais segura juridicamente do que "nunca". Continua a exigir P0-9 cumprido (CSP estrita, sem scripts de terceiros, teste automático que falha se algum pedido levar dados financeiros). |
| Mantém "dados financeiros" | O email e o plano **são** enviados; dizer só "os teus dados" seria falso. Ver §4 para a lista exata. |

Onde usar: landing, ecrã de boas-vindas, priming da pasta (§5), rodapé de Definições › Ficheiro e cópias, topo de "O que o Pé-de-meia vê".

**No modo limitado** (sem pasta; decisão do dono de 2026-12-28, #294):

> **Os teus dados financeiros ficam neste navegador e no ficheiro que descarregares, e não são enviados para os servidores do Pé-de-meia.** ⚖

Porquê: sem pasta, a frase principal não é verdade. A app deixa uma cópia do ficheiro neste navegador até a pessoa o descarregar, e apaga-a na primeira visita passados 7 dias ([ADR-0011](../adr/0011-telemoveis.md) decisão 3). Onde usar: L0, popover do indicador e assistente, só em modo limitado. A demonstração num browser com pastas mantém a frase principal.

## 2. Versão curta (≤ 90 caracteres)

> **Os teus números ficam na tua pasta e não chegam aos servidores do Pé-de-meia.** ⚖

Uso: indicador de estado (popover), rodapé da app, emails. Sempre com ligação "Como funciona" para a versão longa.

## 3. Versão longa (página "Privacidade em palavras simples")

> **Como o Pé-de-meia trata os teus dados**
>
> **Os teus dados financeiros ficam guardados na pasta que escolheres e não são enviados para os servidores do Pé-de-meia.** ⚖
>
> **Como funciona.** Quando abres o Pé-de-meia, o navegador descarrega a aplicação dos nossos servidores. A partir daí, tudo acontece no teu navegador: é lá que a app lê o teu ficheiro de dados, faz as contas e guarda as alterações na tua pasta. Os valores, as descrições, as categorias e os nomes nunca passam pelos nossos servidores. ⚖
>
> **O que os nossos servidores sabem.** Só o necessário para a tua conta funcionar: o teu email, o teu plano, a versão da app e o navegador que usas. Vê a lista completa em «O que o Pé-de-meia vê». ⚖
>
> **Se a tua pasta estiver no OneDrive, iCloud, Google Drive ou Dropbox**, esse serviço guarda uma cópia dos teus ficheiros, segundo as regras dele. Isso é entre ti e esse serviço: o Pé-de-meia não tem acesso a essa cópia.
>
> **Porque é que deves confiar.** A aplicação é carregada dos nossos servidores sempre que a abres. Por isso, o que garante a tua privacidade é a forma como a construímos e publicamos: ⚖
> - a app só pode comunicar com os servidores do Pé-de-meia, e não lhes envia dados financeiros;
> - não usamos ferramentas de terceiros dentro da app (publicidade, estatísticas, chat);
> - testamos automaticamente, em cada versão, que nenhum pedido leva dados financeiros;
> - publicamos uma impressão digital de cada versão, para quem quiser verificar; ⚖ (só quando existir)
> - a app é revista por uma empresa de segurança independente. ⚖ (só depois de feito)
>
> **Tu tens o controlo.** O ficheiro de dados é teu e fica na tua pasta. Podes abri-lo no Excel para consultares os teus dados.
>
> **O que deves saber.** Como não temos cópia dos teus dados, **não os conseguimos recuperar** se perderes a pasta. As cópias de segurança automáticas ficam na mesma pasta: guarda de vez em quando uma cópia noutro disco ou serviço.

*Nota (não é texto da página): só quando houver subscrições (ADR-0004, fase de monetização), acrescentar a «Tu tens o controlo»: «Se cancelares a subscrição, continuas a poder ver e descarregar tudo.» ⚖*

## 4. O que a promessa **não** cobre (dizer, não esconder)

| Não prometemos | Porquê | Onde dizer |
|---|---|---|
| Que os dados nunca saem do computador | A pasta pode estar sincronizada (OneDrive, iCloud, Google Drive, Dropbox) | Versão longa; priming da pasta (aviso se o caminho parecer de sincronização ⚠ só se for detetável) |
| Que é impossível tecnicamente o código ler os dados e enviá-los | A app é servida a cada visita; um servidor comprometido, um erro de publicação ou alguém de dentro poderia alterá-la. A garantia é **operacional** (P0-9) | Versão longa, "Porque é que deves confiar" ⚖ |
| Proteção contra extensões do navegador | Extensões com acesso a "todos os sites" conseguem ler o que a página mostra | Página de ajuda/segurança ⚖ |
| Proteção contra quem usa o teu computador ou contra vírus | O ficheiro de dados não é encriptado; qualquer pessoa ou programa com acesso à pasta o abre | Página de ajuda |
| Proteção contra quem usa o mesmo navegador, no modo limitado (2026-12-28) | A cópia neste navegador não é encriptada, e quem abrir a app nesse navegador pode continuar com ela | Política de privacidade do site (§4) ⚖ |
| Recuperar dados perdidos | Não temos cópia | Versão longa; Ficheiro e cópias |
| Cópias de segurança fora do computador | As cópias automáticas ficam na mesma pasta/disco | Ficheiro e cópias; DW-7 |
| Que os servidores não veem nada | Veem email, plano, versão, navegador; e, como qualquer site, o endereço IP no pedido (ver nota em §5) | "O que o Pé-de-meia vê" |
| Privacidade dos dados de pagamento | O cartão é tratado pelo processador de pagamentos (ex.: Stripe), não por nós | "O que o Pé-de-meia vê" ⚖ |

## 5. Página "O que o Pé-de-meia vê"

Local: Definições › Conta e subscrição › **O que o Pé-de-meia vê** (e link no rodapé). Texto final:

> **O que o Pé-de-meia vê**
>
> Os teus dados financeiros ficam guardados na pasta que escolheres e não são enviados para os servidores do Pé-de-meia. ⚖
>
> **Sabemos apenas isto:**
>
> | | O que é | Para quê |
> |---|---|---|
> | **Email da conta** | `ana@exemplo.pt` | Entrar na conta e enviar-te faturas e avisos importantes |
> | **Plano** | Anual · renova a 3 de março de 2027 | Saber se podes guardar alterações |
> | **Versão da app** | 2027.01.3 | Corrigir erros e atualizar a app |
> | **Navegador** | Chrome 131 no macOS | Saber se o teu navegador é compatível |
>
> **Nunca vemos:** valores, saldos, nomes de pessoas, categorias, descrições, contas, extratos ou o teu ficheiro de dados.
>
> [Ver como funciona] · [Descarregar os dados da minha conta] · [Apagar a minha conta]

Regras de implementação:
- A tabela mostra **os valores reais** do utilizador (não exemplos), lidos da sessão.
- "Descarregar os dados da minha conta" e "Apagar a minha conta" são obrigações RGPD (P0-10). ⚖
- **Nota para o jurista ⚖** (não entra no texto acima sem decisão): os servidores e a rede de distribuição recebem, como qualquer site, o **endereço IP e a hora** de cada pedido; o processador de pagamentos trata o cartão e a morada de faturação. A política de privacidade tem de o dizer. Proposta de linha extra, se o jurista o exigir nesta página: *"Como qualquer site, os nossos servidores registam o endereço IP e a hora de acesso durante X dias, para segurança. O pagamento é tratado pela Stripe."*

## 6. Priming antes do pedido de acesso à pasta (onboarding)

O Chrome/Edge mostra janelas próprias que não controlamos. O ecrã anterior prepara o utilizador.

**Ecrã 1 — Escolher onde guardar**

> **Onde queres guardar os teus dados?**
>
> O Pé-de-meia guarda tudo num ficheiro, numa pasta do teu computador. Os teus dados financeiros ficam guardados nessa pasta e não são enviados para os servidores do Pé-de-meia. ⚖
>
> **Sugestão:** cria uma pasta nova, por exemplo *Documentos › Pé-de-meia*.
>
> A seguir, o navegador vai fazer-te duas perguntas:
> 1. **Qual a pasta** → escolhe ou cria a pasta.
> 2. **Se o Pé-de-meia pode ver e guardar ficheiros nessa pasta** → carrega em **Permitir** (ou **Permitir em todas as visitas**, se aparecer, para não teres de autorizar sempre).
>
> [**Escolher pasta**]   Já tenho um ficheiro de dados → [Abrir pasta existente]
>
> <small>Se a pasta estiver no OneDrive, iCloud ou Google Drive, esse serviço também guarda uma cópia.</small>

**Ecrã 2 — Se o utilizador recusou**

> **Sem acesso à pasta, não conseguimos guardar os teus dados.**
> O navegador perguntou se o Pé-de-meia podia guardar ficheiros na pasta e a resposta foi não. Podes tentar outra vez quando quiseres.
> [**Tentar outra vez**]  [Experimentar com dados de exemplo]

**Ecrã 3 — Pasta não permitida pelo navegador** (pastas de sistema)

> **O navegador não deixa usar esta pasta.**
> Por segurança, algumas pastas do sistema estão bloqueadas. Escolhe ou cria outra, por exemplo dentro de *Documentos*.
> [**Escolher outra pasta**]

**Visitas seguintes — pedir acesso outra vez** (quando a autorização não é permanente)

> **Continuar com «Casa Silva»?**
> O navegador precisa da tua autorização para abrir a pasta outra vez.
> [**Abrir pasta**]  [Usar outra pasta]

**Navegador sem suporte** (Safari, Firefox) — antes de entrar na app

> **Modo limitado** (texto de 2026-12-28, #294)
> Neste navegador, abres ou crias um ficheiro de dados e, no fim, **descarregas** esse ficheiro. Só conta o que descarregares.
> Entre visitas, pode ficar uma cópia neste navegador, que a pode apagar sem avisar. Não há cópias de segurança automáticas.
> Os teus dados financeiros ficam neste navegador e no ficheiro que descarregares, e não são enviados para os servidores do Pé-de-meia. ⚖
> Para guardar diretamente na tua pasta, usa o Chrome ou o Edge num computador. *(só em ecrãs de computador)*
> [**Continuar em modo limitado**]  [Como instalar o Chrome]

**Telemóvel / tablet**

Desde 2026-12-24 a app funciona nos telemóveis ([ADR-0011](../adr/0011-telemoveis.md)) e este ecrã sai: o iPhone e o iPad entram pelo modo limitado. O texto do modo limitado é o de cima, sem a última linha (2026-12-28, #294).

## 7. Indicador de estado do armazenamento

Local: fixo no topo da barra lateral, junto ao nome da pasta. Formato: **ícone + rótulo curto**; clicar abre popover com detalhe e ação. Cor nunca é o único sinal (ícone + texto). `aria-live="polite"` para mudanças; `assertive` só para erros.

Relação com FE-2: cada linha indica o estado da máquina de estados.

| # | Estado (FE-2) | Rótulo curto | Detalhe (popover) | Ação | Tom |
|---|---|---|---|---|---|
| 1 | `no-folder` | Sem pasta | Escolhe a pasta onde queres guardar os teus dados. | **Escolher pasta** | neutro |
| 2 | `needs-permission` | Pasta por autorizar | O navegador precisa da tua autorização para abrir «Casa Silva». | **Abrir pasta** | aviso |
| 3 | `ready` · a guardar | A guardar… | A guardar na pasta «Casa Silva». | — | neutro |
| 4 | `ready` · guardado | Guardado agora mesmo · Guardado há 3 min · Guardado às 14:05 · Guardado ontem às 18:20 | Tudo guardado em «Casa Silva». Última cópia de segurança às 14:05. Os teus dados financeiros não são enviados para os servidores do Pé-de-meia. | [Ver cópias de segurança] [Mostrar a pasta]¹ | sucesso discreto (sem verde forte) |
| 5 | `ready` · cópia | Cópia às 14:05 | (sublinha no popover do estado 4; rótulo só aparece 3 s depois de criar uma cópia, depois volta a "Guardado…") | [Ver cópias de segurança] | neutro |
| 6 | erro ao guardar | Erro ao guardar | Não foi possível guardar a última alteração. As tuas alterações continuam aqui. *(motivo, se conhecido: "O disco está cheio.")* | **Tentar outra vez** · [Descarregar ficheiro] | erro |
| 7 | `lost` | Sem acesso à pasta | O navegador deixou de ter acesso a «Casa Silva» (a pasta pode ter sido movida, apagada ou o disco desligado). As alterações que ainda não foram guardadas continuam aqui. | **Dar acesso outra vez** · [Escolher outra pasta] · [Descarregar ficheiro] | erro |
| 8 | `external-change` | Alterado fora da app | O ficheiro de dados foi alterado noutro programa (por exemplo, no Excel) às 15:40. | **Usar a versão do ficheiro** · [Ver diferenças]² | aviso |
| 9 | `locked-elsewhere` | Aberto noutra janela | Esta pasta está aberta noutra janela ou separador do navegador. Para não haver alterações perdidas, só uma pode guardar. | **Usar aqui** · [Fechar] | aviso |
| 10 | `limited` | Modo limitado · 3 alterações por descarregar (0 → "Modo limitado · tudo descarregado") | O que fizeste está só neste navegador, que o pode apagar sem avisar. Descarrega o ficheiro para não o perderes. (2026-12-28; os outros casos em [mensagens.md](mensagens.md) §5) | **Descarregar ficheiro** | aviso (erro se ≥ 1 e o utilizador tentar sair) |
| 11 | offline | Sem ligação à internet | Continuas a poder trabalhar: os teus dados são guardados na pasta como sempre. Algumas funções (conta, atualizações) voltam quando houver ligação. ³ | — | neutro |
| 12 | `read-only` · subscrição terminada | Só leitura | A tua subscrição terminou a 3 de março de 2027. Podes ver e descarregar tudo, mas não fazer alterações. | **Renovar subscrição** · [Descarregar ficheiro] | aviso |
| 13 | `read-only` · ficheiro mais recente que a app | Só leitura | Este ficheiro foi preparado por uma versão mais recente do Pé-de-meia. Recarrega a página para atualizar a app. | **Recarregar** | aviso |
| 14 | gravação suspensa remotamente (P0-8) | Alterações em pausa | Estamos a corrigir um problema e, por precaução, as alterações estão em pausa. Os teus dados estão seguros. Tenta daqui a pouco. ⚖ | — | aviso |

¹ Só se o navegador o permitir; caso contrário omitir.
² "Ver diferenças" é futuro; no MVP, só **Usar a versão do ficheiro** (as alterações não guardadas da app são guardadas antes como cópia de segurança — confirmar com FE-2).
³ Depende da decisão sobre verificação de subscrição offline (ver Perguntas).

**Regras:**
- Nunca mostrar um cadeado. O ícone do estado normal é uma pasta com visto.
- "Guardado há X" atualiza a cada minuto; depois de 1 h passa a hora exata.
- Estados 6, 7, 10 (com alterações) e 12 são **persistentes** (não desaparecem sozinhos); os restantes são discretos.
- Com estados 6–10, as ações de escrita mostram o motivo no botão desativado ("Sem acesso à pasta").

## 8. Lista de verificação jurídica ⚖

| # | Afirmação | Condição para publicar |
|---|---|---|
| J1 | "não são enviados para os servidores do Pé-de-meia" (decidido: "não", não "nunca") | P0-9 implementado e teste de contrato em CI verde |
| J2 | "Sabemos apenas isto" (4 itens) | Confirmar que não há outros dados (logs de IP, erros, métricas DW-12) ou acrescentá-los |
| J3 | "não usamos ferramentas de terceiros dentro da app" | Inventário de scripts e domínios em CSP |
| J4 | "publicamos uma impressão digital de cada versão" | Só quando existir |
| J5 | "revista por uma empresa de segurança independente" | Só depois da auditoria |
| J6 | "Se cancelares, continuas a poder ver e descarregar tudo" | Compromisso contratual nos termos (FE-6) |
| J7 | "Alterações em pausa… os teus dados estão seguros" | Apenas se o kill switch impedir de facto qualquer escrita |
| J8 | Processador de pagamentos e IP | Política de privacidade RGPD (P0-10) |
| J9 | Rótulos de situação familiar ("união de facto") | Validação fiscal (ver glossário §5) |
| J10 | "ficam neste navegador e no ficheiro que descarregares" (modo limitado, 2026-12-28) e a §4 da política de privacidade do site | Revisão jurídica da frase, dos 7 dias e do aviso a quem partilha o navegador |
