# Ligar a pasta, estado do armazenamento e modo limitado — DW-3

> Para: frontend (FE-2, Fase 2.2), dono do produto e testes com utilizadores. Estado: **proposta para implementação**. Direção visual: **B — Aurora** ([../redesign/tokens-proposta.md](../redesign/tokens-proposta.md)).
> Protótipo: [ligar-pasta.html](ligar-pasta.html) (abrir no Chrome/Edge; a barra preta muda de ecrã/estado e não faz parte do produto).
> Texto: [glossário](../glossario.md), [voz](../voz.md), [mensagens](../mensagens.md), [privacidade](../privacidade.md) (§6 priming e §7 estados, que este documento **substitui na parte visual** e completa). Coerente com [../redesign/direcao-b.html](../redesign/direcao-b.html) e [../redesign/ultimas-alteracoes.md](../redesign/ultimas-alteracoes.md).
> Critério de sucesso (plano, DW-3): **≥ 4 em 5** pessoas de teste ligam uma pasta sem ajuda **e** sabem dizer onde estão os dados.

> **Decisões do dono (2026-12-28): abrir a cópia mais recente** (#322). Fecham a pergunta 2 da §10 e completam o 3d.
> - O ficheiro que não se consegue ler vai para `backups/danificados/`, com a data no nome, e a app nunca o apaga.
> - A cópia que se abre continua em `backups/`. O primeiro «Desfazer» depois disso volta à cópia anterior a essa, nunca ao ficheiro danificado.
> - Na prática: se as cópias mais recentes também não abrirem, abre-se a seguinte, e o «Desfazer» salta as que não abrem (#362). Ficam onde estão: a app não apaga nada. Com uma alteração que só existe nesta janela (4.4), a ação não aparece: a cópia ocupava o lugar dela.
> - **2026-12-29 (#362):** um ficheiro com uma só parte danificada (por exemplo, uma folha) também conta como ficheiro que não se consegue ler. Antes abria, falhavam páginas e nada se conseguia guardar.

> **Decisão do dono (2026-12-28): um só ecrã de carregamento** (#351). Prevalece sobre o resto deste documento. Do primeiro instante até à app há sempre o mesmo ecrã: o logótipo, uma barra e «A preparar a app… {n}%», no mesmo sítio e sem voltar atrás. Sai o cartão «A abrir «{pasta}»», também quando se muda de pasta. Os cartões ficam só para quando a app precisa de uma resposta.

> **Decisões do dono (2026-12-28): cópia neste navegador** (#294, [ADR-0011](../../adr/0011-telemoveis.md) decisão 3). Prevalecem sobre o resto deste documento. Textos em [../mensagens.md](../mensagens.md) §5.
> - A cópia faz-se em **todo o modo limitado**, também no Safari e no Firefox do computador (§5.5).
> - Depois de descarregar, a cópia fica **7 dias** (apaga-se na primeira visita a seguir), com forma de a apagar antes (§5.6).
> - O modo limitado tem a sua própria frase de privacidade ([../privacidade.md](../privacidade.md) §1), em L0, no popover do indicador e no assistente.
> - O protótipo `ligar-pasta.html` não foi atualizado com estas decisões.

> **Decisões do dono (2026-12-24): assistente de início** (#276, [../assistente/assistente.md](../assistente/assistente.md)). Prevalecem sobre o resto deste documento.
> - **3a «Pasta pronta para começar»** passa a ter **[Começar do zero]** (abre o assistente) e [Abrir ficheiro de dados]. O campo «Nome desta casa» sai do 3a e passa para o primeiro passo do assistente. Se a pasta só tem cópias de um ficheiro anterior (o motor conta-as), o 3a avisa logo, sem ação para as repor nesta versão.
> - **L1**: [Começar um ficheiro novo] passa a **[Começar do zero]**, o mesmo nome nos dois modos.
> - **Indicador** (§7): o rótulo mostra o **nome da casa** quando o ficheiro de dados o tem, e o nome da pasta quando não tem (ou ainda não há ficheiro). O popover mostra também o nome da pasta. Linha nova **1c** com os estados «Ficheiro por criar», «Modo limitado · ficheiro por criar» e «Modo limitado · ficheiro por descarregar».
> - **Toast** «Pasta «X» pronta. …» (§3): só para quem abre um ficheiro que já tinha (3b). Depois do assistente não há toast: o ecrã «Pronto» já diz onde está o ficheiro.
> - O protótipo `ligar-pasta.html` não foi atualizado com estas decisões; o do assistente é `../assistente/assistente.html`.

> **Decisão do dono (2026-12-24): a app funciona nos telemóveis** ([ADR-0011](../../adr/0011-telemoveis.md), layouts em [../telemovel/telemovel.md](../telemovel/telemovel.md)). Prevalece sobre o resto deste documento. Sai o ecrã [T]. O modo depende do browser, não da largura: iPhone e iPad em modo limitado; Android em modo de pasta se a verificação num aparelho o confirmar. No telemóvel, o modo limitado ganha uma cópia de recuperação local das alterações por descarregar. O protótipo `ligar-pasta.html` ainda mostra o ecrã [T] e não foi atualizado.

> **Decisões do dono do produto (2026-12-16), barra de topo (#173, #175)**: prevalecem sobre o resto deste documento. Detalhe em [../redesign/barra-topo.md](../redesign/barra-topo.md) §2–4.
> - O indicador passa a viver na **barra de topo fixa** (`position: sticky`), sempre visível, e deixa a faixa própria da `FolderGate`. **Nunca fica só com o ícone**: mostra sempre o nome da pasta e o rótulo do estado, cortados com «…» quando não cabem.
> - O **popover** ganha os **nomes das pessoas** da casa por baixo do nome da pasta (a linha desaparece quando não há pessoas) e a secção **«Mudar de pasta»**, com as pastas recentes (a atual marcada como «aberta») e «Escolher outra pasta». Na demonstração e no modo limitado essa secção não aparece. Com alterações por guardar, mudar de pasta pede confirmação com o `Confirm`, nunca com `confirm()`.
> - Modo limitado (§5): **«Descarregar ficheiro»** fica na barra, mas abaixo de 1280 px mostra só o ícone, com o nome acessível e uma dica visível.
> - Demonstração (§2 [D]): a faixa fica **acima** da barra e sai com o scroll. O indicador continua a dizer «Dados de exemplo».

## 0. Factos em que assenta

| Facto | Consequência |
|---|---|
| A app corre toda no navegador; motor Pyodide num Web Worker: ~1,5 s até pronto com cache, cerca de 8,5 MB na primeira visita (medido na #280); no telemóvel, de 8 a 35 s na primeira visita, conforme a rede | O ecrã de boas-vindas e o pedido de pasta acontecem **enquanto o motor carrega** (não esperar por ele para mostrar o priming). Só "Abrir" a pasta precisa do motor pronto; até lá, o botão mostra "A preparar a app… 60%". |
| Dados numa pasta escolhida com a File System Access API: `data.xlsx` + `backups/` | Uma pasta = uma casa. A app nunca escreve fora dessa pasta. |
| O *handle* fica em IndexedDB; a autorização tem de ser pedida **em cada sessão**, ou fica permanente no Chrome 122+ ("Permitir em todas as visitas") | Visita seguinte: um ecrã de um clique ("Continuar com «Casa Ferreira»?"). O pedido do navegador **exige um gesto** do utilizador: nunca abrir automaticamente. |
| Modo completo: Chrome/Edge em computador; Chrome para Android depois de verificado num aparelho. iPhone, iPad, Safari e Firefox: **modo limitado** (abrir ficheiro → editar em memória → **Descarregar ficheiro**), sem cópias automáticas | Verificação do navegador antes de tudo; o modo limitado tem o seu próprio indicador e aviso ao sair. |
| App em telemóveis, tablets e computadores (ADR-0011, layouts da #281) | O modo depende de haver `showDirectoryPicker`, nunca da largura do ecrã nem do user agent. |
| Frase de privacidade decidida | Aparece no priming, no popover do indicador e no modo limitado. |

## 1. Mapa dos fluxos

```
Abrir o Pé-de-meia
 ├─ sem File System Access (Safari, Firefox, iPhone, iPad) ─► [L0] Modo limitado: explicação → [L1] Abrir ficheiro / dados de exemplo
 └─ Chrome/Edge
     ├─ sem pasta guardada ─────────────────► [P1] Boas-vindas + priming ─► seletor do navegador ─► §3 (o que há na pasta)
     │                                          └─ "Experimentar com dados de exemplo" ─► [D] Demonstração
     └─ com pasta guardada
         ├─ autorização permanente ──────────► abre direto (estado Guardado)
         ├─ autorização por sessão ──────────► [P4] "Continuar com «Casa Ferreira»?" ─► Abrir pasta
         └─ pasta já não existe ─────────────► estado Sem acesso à pasta (§4.1)
```

## 2. Primeira visita (sem pasta)

**[P1] Boas-vindas — "Onde queres guardar os teus dados?"** (texto de privacidade §6, Ecrã 1)
- Título, a frase de privacidade, sugestão *Documentos › Pé-de-meia*, e as **duas perguntas** que o navegador vai fazer (qual a pasta; se pode ver e guardar ficheiros → **Permitir** ou **Permitir em todas as visitas**).
- Ações: **[Escolher pasta]** (primária) · **[Já tenho um ficheiro de dados → Abrir pasta existente]** (secundária; abre o mesmo seletor, mas o texto prepara para escolher uma pasta com `data.xlsx`) · **[Experimentar com dados de exemplo]** (ligação).
- Nota pequena: "Se a pasta estiver no OneDrive, iCloud ou Google Drive, esse serviço também guarda uma cópia."
- Enquanto o motor carrega: o botão primário funciona (o seletor não precisa do motor); depois de escolher, aparece o ecrã de carregamento, "A preparar a app…" com progresso.

**[D] Demonstração** — dados inventados de uma casa de exemplo, em memória, sem pasta. Faixa permanente no topo, **acima da barra, que sai com o scroll** (2026-12-16): "Estás a ver dados de exemplo. Nada é guardado. **[Começar com os meus dados]**". O indicador mostra **Dados de exemplo** (neutro). Fechar o separador não pergunta nada.

**Seletor do navegador** (não controlamos). Resultados possíveis:

| Resultado | Ecrã seguinte |
|---|---|
| Cancelou o seletor | Volta a [P1], sem mensagem de erro (cancelar não é um erro) |
| Recusou a autorização | **[P2]** "Sem acesso à pasta, não conseguimos guardar os teus dados." [**Tentar outra vez**] [Experimentar com dados de exemplo] |
| Pasta de sistema bloqueada | **[P3]** "O navegador não deixa usar esta pasta." [**Escolher outra pasta**] |
| Autorizou | §3 |

## 3. O que há na pasta escolhida

A app lê a pasta (só nomes de ficheiros e, se existir, o `data.xlsx`). Nunca apaga nem muda ficheiros que não são seus.

| Caso | Como se deteta | Ecrã | Ações |
|---|---|---|---|
| **3a Pasta vazia** | sem ficheiros (ou só ficheiros ocultos do sistema, ou só `backups/` com cópias de um ficheiro anterior) | **«Pasta pronta para começar»**: «A pasta «Casa Ferreira» ainda não tem um ficheiro de dados. Podes começar do zero, respondendo a umas perguntas, ou abrir um ficheiro de dados que já tenhas.» Nota: «Só criamos o ficheiro de dados no fim. Até lá, não mudamos nada na pasta.» Só com cópias de um ficheiro anterior, aviso: «Esta pasta tem 7 cópias de segurança de um ficheiro anterior. Se começares do zero, ficam guardadas à parte.» (1: «tem 1 cópia … fica guardada à parte»). O nome da casa pergunta-se no assistente (2026-12-24, [../assistente/assistente.md](../assistente/assistente.md) §4.0) | **[Começar do zero]** (assistente) · [Abrir ficheiro de dados] · [Escolher outra pasta] |
| **3b Tem um ficheiro de dados** | `data.xlsx` legível e reconhecido | **"Encontrámos os teus dados"** — resumo: «Casa Ferreira» · dados de 2024 a 2026 · 2 pessoas · última alteração a 12 dez às 09:05 · 7 cópias de segurança | **[Abrir]** · [Escolher outra pasta] |
| **3c Tem outros ficheiros** (sem `data.xlsx`) | há ficheiros que não são da app | **"Esta pasta já tem outros ficheiros"** — "Podemos guardar aqui o ficheiro de dados. Não mexemos nos outros ficheiros. Para manter tudo arrumado, sugerimos uma pasta só para o Pé-de-meia." (2026-12-28, #142) | **[Escolher outra pasta]** (abre o seletor; "Dica: na janela do navegador, usa «Nova pasta».") · [Usar esta pasta mesmo assim] |
| **3d Não se consegue ler** | `data.xlsx` danificado, protegido por palavra-passe, de outra app, ou erro de leitura | **"Não conseguimos ler o ficheiro de dados desta pasta"** — "O ficheiro pode estar danificado ou ter sido criado por outro programa. Não alterámos nada." + se houver cópias (#322): "Encontrámos 7 cópias de segurança nesta pasta. A mais recente é de 12 dez às 09:05 e pode não ter a tua última alteração." e "Se a abrires, o ficheiro que não conseguimos ler fica guardado numa pasta chamada «danificados», dentro da pasta das cópias de segurança." Variantes em [../mensagens.md](../mensagens.md) §3 | **[Abrir a cópia mais recente]** (se houver uma que abra, #322) · [Tentar outra vez] (o ficheiro pode só estar a ser escrito por outro programa, #306) · [Escolher outra pasta] |
| **3e Ficheiro de versão mais recente** | `data.xlsx` preparado por versão nova da app | Abre em **Só leitura** (§4.6, motivo "ficheiro mais recente") | [Recarregar] |

Depois de 3b (ou de 3a com «Abrir ficheiro de dados»): entra na app com o estado **Guardado agora mesmo** e um toast único: "Pasta «Casa Ferreira» pronta. Os teus dados ficam guardados nesta pasta." (critério de sucesso: a pessoa sabe onde estão os dados). Depois do assistente («Começar do zero») não há toast: o ecrã «Pronto» já o diz (2026-12-24).

## 4. Visitas seguintes e problemas

**[P4] Pedir acesso outra vez** (autorização por sessão): "Continuar com «Casa Ferreira»? O navegador precisa da tua autorização para abrir a pasta outra vez." [**Abrir pasta**] [Usar outra pasta]. Se houver várias casas, lista de pastas recentes, cada uma com "Abrir" e um menu com **Esquecer esta pasta**. Dica (Chrome 122+): "Para não teres de autorizar sempre, escolhe **Permitir em todas as visitas**."

| # | Situação | O que a pessoa vê | O que pode fazer | Regras |
|---|---|---|---|---|
| 4.1 | **Pasta movida, apagada ou disco desligado** (`lost`) | Indicador **Sem acesso à pasta** (erro, persistente) + popover com explicação | **Dar acesso outra vez** · Escolher outra pasta · Descarregar ficheiro | As alterações não guardadas continuam em memória. Escrita bloqueada; os botões de escrita dizem o motivo. |
| 4.2 | **Mesma pasta aberta noutro separador** (`locked-elsewhere`, Web Locks + BroadcastChannel) | Indicador **Aberto noutra janela** (aviso, persistente) + faixa: "Esta pasta está aberta noutra janela. Só uma pode guardar de cada vez." | **Usar aqui** (a outra janela passa a só ver e mostra "Aberto noutra janela") · Fechar | Nunca duas janelas a escrever, mesmo que uma mude de pasta, ou a esqueça, e volte à primeira (#320): cada janela diz que tem a pasta aberta com um Web Lock partilhado, que o browser larga quando ela fecha. Ao "Usar aqui", a janela que passa a guardar recarrega os dados antes de mostrar. **Se a janela que perde a pasta tiver uma alteração por guardar (#305):** a faixa diz «Esta pasta está aberta noutra janela. As alterações que ainda não foram guardadas continuam aqui. Para as guardares, carrega em «Usar aqui».»; fechar o separador, mudar de pasta ou esquecê-la pergunta primeiro. «Usar aqui» nessa janela guarda a alteração em vez de reler o ficheiro; se a outra janela tiver guardado entretanto, passa a 4.3, que conserva as duas versões. Sem a pasta, a janela não escreve nada nela: um guardar que esteja a meio para antes de substituir o ficheiro. |
| 4.3 | **Ficheiro alterado fora da app** (Excel) (`external-change`, verificado antes de cada escrita e ao voltar ao separador) | Indicador **Alterado fora da app** (aviso, persistente) | **Usar a versão do ficheiro** (antes faz-se uma cópia de segurança do que estava na app) | Escrita bloqueada até escolher. Se o Excel ainda tiver o ficheiro aberto e bloqueado: "Fecha o ficheiro no Excel e tenta outra vez." Se o ficheiro não se conseguir ler, aparece o ecrã de entrada da situação (3d, sem acesso, pasta vazia), com a versão da app já guardada numa cópia de segurança. Se nem essa cópia se conseguir guardar, a pasta continua aberta com a versão da app, o estado mantém-se e diz porquê, e o mesmo botão tenta outra vez (#306). |
| 4.4 | **Erro ao guardar** (disco cheio, E/S) | **Erro ao guardar** (erro, persistente, `role="alert"`) | **Tentar outra vez** · Descarregar ficheiro | As alterações continuam em memória; motivo se conhecido. Fechar o separador com uma alteração que ainda não está na pasta mostra a pergunta genérica do navegador, também em 4.1 e 4.3 (#307). Com tudo guardado, nunca pergunta. Se o motor parar, a página ainda tem essa alteração e o motor seguinte volta a tentar guardá-la (#164). Se nem o motor seguinte conseguir abrir o ficheiro com ela, aparece o ecrã 3d com «As alterações que ainda não foram guardadas continuam aqui.», **Tentar outra vez** e **Descarregar ficheiro** (sem «Escolher outra pasta», que as perdia). Uma alteração que ainda não tinha resposta não se repete sozinha: o formulário fica aberto, com o texto de `engine_crash`. |
| 4.5 | **Sem internet** | **Sem ligação à internet** (neutro, enquanto durar) | — | Os dados continuam a ser guardados na pasta. Só conta/atualizações esperam. Ao voltar a ligação: volta a **Guardado…**, sem toast. |
| 4.6 | **Só leitura** — subscrição terminada **ou** ficheiro mais recente que a app | **Só leitura** (aviso, persistente) | **Renovar subscrição** · Descarregar ficheiro / **Recarregar** | Pode ver e descarregar tudo; escrita desativada com o motivo. |
| 4.7 | **Alterações em pausa** (paragem remota P0-8) | **Alterações em pausa** (aviso, persistente) | — | Só se a paragem impedir mesmo a escrita (⚖ J7). |
| 4.8 | **Esquecer esta pasta** (Definições › Ficheiro e cópias, ou lista de pastas) | Diálogo: **Esquecer «Casa Ferreira»?** "A pasta deixa de aparecer no Pé-de-meia. **Os ficheiros continuam no teu computador** — não apagamos nada." | [**Esquecer pasta**] [Cancelar] | Só remove o *handle* do IndexedDB. Se outra janela ainda tiver a pasta aberta, o *handle* fica guardado para essa janela, sem a pasta aparecer na visita seguinte, e sai quando já ninguém a tiver aberta e a app voltar a abrir, ou alguém escolher ou esquecer uma pasta (#320). Botão **não** vermelho (nada se perde). Depois: volta a [P1] ou à lista de pastas. |

## 5. Modo limitado (Safari, Firefox, iPhone, iPad)

1. **[L0] Explicação** (antes de entrar; texto de 2026-12-28): «Neste navegador, abres ou crias um ficheiro de dados e, no fim, **descarregas** esse ficheiro. Só conta o que descarregares.» · «Entre visitas, pode ficar uma cópia neste navegador, que a pode apagar sem avisar. Não há cópias de segurança automáticas.» · a frase de privacidade do modo limitado · só em ecrãs de computador: «Para guardar diretamente na tua pasta, usa o Chrome ou o Edge num computador.» [**Continuar em modo limitado**] [Como instalar o Chrome] [Ver os dados de exemplo]
2. **[L1] Abrir**: [**Abrir ficheiro de dados**] (seletor de ficheiro `.xlsx`) · [Começar do zero] (assistente; 2026-12-24) · [Ver os dados de exemplo]. Por baixo: «Se começares do zero, respondes a umas perguntas e criamos o ficheiro nesta janela. No fim, descarrega-o para o guardares.» Por cima das ações, quando há cópias (2026-12-28): aviso «Tens um ficheiro por descarregar: «{ficheiro}».» [Voltar a este ficheiro], e «Descarregaste «{ficheiro}» {quando}. Não encontras o ficheiro?» [Descarregar outra vez] [Apagar a cópia] (com `Confirm`).
3. **Na app**: indicador **Modo limitado · tudo descarregado** (neutro) → depois da 1.ª alteração **Modo limitado · 3 alterações por descarregar** (aviso, persistente) + botão **Descarregar ficheiro** sempre visível na barra de topo (abaixo de 1280 px só com o ícone, o nome acessível e uma dica visível; 2026-12-16). O ficheiro descarregado tem o mesmo nome (`data.xlsx`); o navegador pode juntar "(1)" — a ajuda diz para substituir o antigo.
4. **Fechar o separador com alterações por descarregar**: `beforeunload` mostra a **pergunta genérica do navegador** ("Sair do site? As alterações que fizeste podem não ser guardadas.") — o texto não é personalizável. Por isso avisamos **antes**: aos 3 e aos 10 minutos sem descarregar, faixa "Tens 3 alterações por descarregar. [Descarregar ficheiro]"; e o indicador passa a **erro** se a pessoa tentar sair com alterações. Sem alterações por descarregar, fechar não pergunta nada.
5. **Se a pessoa sair na mesma, fica uma cópia neste navegador** (2026-12-28, #294; antes, só no telemóvel). Depois de cada alteração, o ficheiro em memória é copiado para o IndexedDB desta origem. No iOS é a única proteção, porque o ponto 4 não funciona lá. A cópia nunca substitui o ficheiro descarregado, e a app diz que o navegador a pode apagar sem avisar. Se a cópia não se conseguir fazer, a faixa aparece logo, sem esperar pelos 3 minutos: «Não conseguimos deixar uma cópia neste navegador. Descarrega o ficheiro antes de fechares esta janela, para não perderes nada.» [Descarregar ficheiro].
6. **[L2] Retomar, na visita seguinte** (2026-12-28, #294): se houver uma cópia por descarregar, este ecrã vem antes de qualquer outro. Título «Tens {n} alterações por descarregar» ou «Tens um ficheiro novo por descarregar»; o nome do ficheiro e a hora da última alteração; «O que fizeste está só neste navegador, que o pode apagar sem avisar. Descarrega o ficheiro para não o perderes.» [**Continuar com este ficheiro**] [Descarregar ficheiro] · Abrir outro ficheiro · Apagar estas alterações (com `Confirm`).
   - **Continuar** abre a cópia com as contagens que tinha. O Desfazer do que se fez antes não volta, e o ecrã diz isso antes.
   - **Descarregar** não apaga a cópia, porque o navegador não confirma se a descarga terminou. O ecrã passa a «Confirma que o ficheiro ficou guardado», com [Já tenho o ficheiro], que a apaga.
   - **Uma cópia já descarregada** não abre este ecrã: aparece em L1 e apaga-se na primeira visita passados 7 dias, ou antes, quando a pessoa a apaga ou abre o ficheiro descarregado.
   - **Uma cópia que não abre** (danificada ou de outro formato) não se apaga por isso: pode descarregar-se. O mesmo quando o motor não carrega. Se o motor parar a meio, o ecrã diz que não abriu e «Continuar» fica lá, para tentar outra vez.
   - **Várias cópias:** uma de cada vez, com «Há mais {n} ficheiros por descarregar.» [Ver o ficheiro seguinte]. A que está aberta noutra janela não aparece.
   - A demonstração e as respostas do assistente nunca deixam cópia.
7. **Partilha no iOS** (#295): além de «Descarregar ficheiro», partilha com ficheiro («Guardar em Ficheiros»), e a ajuda diz como substituir o antigo.

## 6. Telemóvel e ecrãs pequenos

Desde 2026-12-24 não há ecrã [T]: o telemóvel usa o modo de pasta ou o modo limitado como qualquer browser ([ADR-0011](../../adr/0011-telemoveis.md)). A demonstração no telemóvel tem as mesmas regras que no computador. Os layouts estão em [../telemovel/telemovel.md](../telemovel/telemovel.md).

## 7. Tabela de estados do indicador

Indicador = botão na **barra de topo fixa** (pílula em B), sempre visível e **nunca só com o ícone**, com **ícone + nome da casa + rótulo curto** (2026-12-24: o nome da casa que está no ficheiro de dados; sem ele, ou antes de haver ficheiro, o nome da pasta). Abre um popover com, por esta ordem: nome da casa, nome da pasta (quando é diferente) e nomes das pessoas; estado, detalhe e ações; as 3 últimas alterações; «Mudar de pasta» (pastas recentes e «Escolher outra pasta», sem esta secção na demonstração e no modo limitado, com `Confirm` quando há alterações por guardar); a frase curta de privacidade (2026-12-16, [../redesign/barra-topo.md](../redesign/barra-topo.md) §3–4). Cor nunca é o único sinal. Tokens de B ([tokens-proposta.md](../redesign/tokens-proposta.md)).

**Tons** (como em `direcao-b.html`):
- **ok** — ícone `--color-positive` sobre `--color-positive-soft`; contorno `--color-border`.
- **neutro** — ícone `--color-text-muted` sobre `--color-surface-sunken`.
- **aviso** — ícone `--color-warning` sobre `--color-warning-soft`; contorno 1 px `--color-warning`.
- **erro** — ícone `--color-on-primary` sobre `--color-negative`; contorno **2 px** `--color-negative`; fundo `--color-negative-soft`; rótulo a peso 600.

**Anúncio:** "polite" = região `aria-live="polite"` com o rótulo; "alert" = `role="alert"` com título + detalhe; "—" = não anunciado (evita ruído a cada gravação).

| # | Estado (FE-2) | Rótulo curto | Ícone | Tom | Ação principal (popover) | Outras ações | Persistente? | Leitor de ecrã | Escrita |
|---|---|---|---|---|---|---|---|---|---|
| 1 | `no-folder` | Sem pasta | pasta | neutro | **Escolher pasta** | Dados de exemplo | sim (até escolher) | polite | — |
| 1b | demonstração | Dados de exemplo | pasta | neutro | **Começar com os meus dados** | — | sim | — (a faixa diz) | em memória |
| 1c | assistente: ficheiro por criar (2026-12-24) | Ficheiro por criar · Modo limitado · ficheiro por criar · Modo limitado · ficheiro por descarregar | pasta / descarregar | neutro (por criar) / aviso (por descarregar) | Pasta: **Escolher outra pasta** (as respostas ficam). Limitado, por descarregar: **Descarregar ficheiro** | — | sim (até criar / descarregar) | — / polite ao passar a «por descarregar» | nenhuma até «Criar ficheiro de dados» |
| 2 | `needs-permission` | Pasta por autorizar | pasta com chave | aviso | **Abrir pasta** | Usar outra pasta | sim | polite | bloqueada (motivo no botão) |
| 3 | `ready` · a guardar | A guardar… | setas a rodar (estático em reduzido) | neutro | — | — | não | — | — |
| 4 | `ready` · guardado | Guardado agora mesmo → Guardado há 3 min → Guardado às 14:05 → Guardado ontem às 18:20 | pasta com visto (desenha-se) | ok | Ver cópias de segurança | Mostrar a pasta¹ | não (estado normal) | polite (só o 1.º "Guardado" depois de um erro ou de abrir) | ok |
| 5 | `ready` · cópia | Cópia às 14:05 | cópia | ok | Ver cópias de segurança | — | não (só no popover — **decidido** 2026-12-15) | — | ok |
| 6 | erro ao guardar | Erro ao guardar | triângulo | **erro** | **Tentar outra vez** | Descarregar ficheiro | **sim** | **alert** | em memória; nova tentativa |
| 7 | `lost` | Sem acesso à pasta | pasta com × | **erro** | **Dar acesso outra vez** | Escolher outra pasta · Descarregar ficheiro | **sim** | **alert** | bloqueada |
| 8 | `external-change` | Alterado fora da app | ficheiro com lápis | aviso | **Usar a versão do ficheiro** | — | sim (até escolher) | polite | bloqueada |
| 9 | `locked-elsewhere` | Aberto noutra janela | duas janelas | aviso | **Usar aqui** | Fechar | sim | polite | bloqueada |
| 10 | `limited` | Modo limitado · tudo descarregado / · 3 alterações por descarregar | descarregar | neutro (0) / aviso (≥ 1) / **erro** (≥ 1 e tentou sair). Ícone de aviso quando a cópia neste navegador falhou (2026-12-28) | **Descarregar ficheiro** | — | sim | polite ao passar a ≥ 1; alert ao tentar sair | em memória, com cópia neste navegador (2026-12-28) |
| 11 | offline | Sem ligação à internet | nuvem riscada | neutro | — | — | enquanto durar | polite | ok (na pasta) |
| 12 | `read-only` · subscrição | Só leitura | olho | aviso | **Renovar subscrição** | Descarregar ficheiro | sim | polite | desativada com motivo |
| 13 | `read-only` · ficheiro mais recente | Só leitura | olho | aviso | **Recarregar** | — | sim | polite | desativada com motivo |
| 14 | gravação em pausa | Alterações em pausa | pausa | aviso | — | — | sim | polite | desativada com motivo |

¹ Só se o navegador o permitir; senão omitir.

**Popovers da linha 1c** (2026-12-24, [../assistente/assistente.md](../assistente/assistente.md) §3.3 e §4.9):
- «Ficheiro por criar» (pasta): título «Ficheiro por criar»; detalhe «A pasta «{pasta}» ainda não tem um ficheiro de dados. Só o criamos no último passo, quando carregares em «Criar ficheiro de dados».»; ação «Escolher outra pasta»; a frase curta de privacidade. Sem «Últimas alterações».
- «Modo limitado · ficheiro por criar»: título «Ficheiro por criar»; detalhe «Criamos o ficheiro de dados nesta janela, no último passo. Depois, descarrega-o para o guardares.»
- «Modo limitado · ficheiro por descarregar»: título «Ficheiro por descarregar»; detalhe «O que fizeste está só neste navegador, que o pode apagar sem avisar. Descarrega o ficheiro para não o perderes.» (2026-12-28); ação «Descarregar ficheiro». Depois da primeira alteração, volta às contagens da linha 10.

**Popovers da linha 10** (2026-12-28, #294):
- Tudo descarregado: «As próximas alterações ficam só neste navegador até descarregares o ficheiro.»
- Com alterações por descarregar: «O que fizeste está só neste navegador, que o pode apagar sem avisar. Descarrega o ficheiro para não o perderes.»
- Sem cópia neste navegador (não se conseguiu fazer): «Não conseguimos deixar uma cópia neste navegador. Descarrega o ficheiro antes de fechares esta janela, para não perderes nada.»

**Regras comuns**
- Nunca um cadeado. Estado normal = pasta com visto.
- "Guardado há X" atualiza a cada minuto; depois de 1 h passa à hora exata.
- Estados 2 e 6–14 mostram o motivo nos botões de escrita desativados ("Adicionar despesa — Sem acesso à pasta") e no `aria-describedby` deles.
- Quando há vários problemas, mostra-se o **mais grave**: erro (7 > 6 > 10-sair) > aviso (9 > 8 > 2 > 12/13 > 14 > 10) > neutro (11 > 3) > ok.
- Movimento: ícone e rótulo trocam com 4 px + opacidade (≤ 260 ms); "Guardado" desenha o visto; **erros não piscam nem abanam**. Em reduzido: troca imediata ([../redesign/movimento.md](../redesign/movimento.md) #8).

## 8. Texto — o que não muda e o que é novo

- Termos: **pasta**, **ficheiro de dados**, **cópias de segurança**, **Escolher pasta**, **dar acesso / autorizar**, **Guardar/guardado**, **Descarregar ficheiro**, **modo limitado**, **só leitura**, **Esquecer esta pasta** (nunca "apagar", "remover", "workspace", "upload", "download").
- Novos textos deste documento (para juntar ao catálogo de [mensagens.md](../mensagens.md)): 3a "Pasta pronta para começar" (texto de 2026-12-24 no catálogo, §4); 3b "Encontrámos os teus dados"; 3c "Esta pasta já tem outros ficheiros" (no catálogo, §3, `folder_empty`); 3d "Não conseguimos ler o ficheiro de dados desta pasta"; toast "Pasta «X» pronta. Os teus dados ficam guardados nesta pasta."; faixa da demonstração; aviso periódico do modo limitado; "Fecha o ficheiro no Excel e tenta outra vez." (no catálogo, §3, `write_failed`); estado "Dados de exemplo".
- Tu, sem pontos de exclamação, sem alarmismo; consequência antes da ação.

## 9. Testes com utilizadores (DW-3)

Tarefas: (1) "Começa a usar o Pé-de-meia com os teus dados" (sem ajuda) → mede ligação sem ajuda; (2) "Onde estão guardados os teus números?" → resposta certa = "na pasta X do meu computador"; (3) fechar e voltar (P4); (4) abrir o mesmo no Firefox (modo limitado: percebe que tem de descarregar?); (5) com o ficheiro aberto no Excel, adicionar uma despesa (percebe "Alterado fora da app"?). Sucesso: ≥ 4/5 nas tarefas 1 e 2.

## 10. Perguntas abertas

> **Decididas pelo dono do produto (2026-12-15):** 1 — deixar "Usar esta pasta mesmo assim", com a sugestão; 3 — os lembretes aos 3 e 10 min chegam (sem lembrete por N alterações); 4 — "Cópia às…" só no popover. A pergunta 2 ficou com o motor e foi decidida a 2026-12-28 (#322).

1. 3c: preferimos **forçar** uma pasta só para o Pé-de-meia ou deixar "Usar esta pasta mesmo assim"? Proposta: deixar, com a sugestão.
2. ~~3d: "Abrir a cópia mais recente" repõe a cópia como ficheiro de dados (com cópia prévia do danificado) — confirmar com o motor.~~ **Decidida (dono, 2026-12-28, #322):** sim; ver as decisões no topo.
3. Modo limitado: lembrete aos 3 e 10 min é suficiente, ou também ao fim de N alterações?
4. Estado 5 ("Cópia às…") no indicador ou só no popover (pendente desde a proposta).
