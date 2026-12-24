# ADR-0011 — A app funciona nos telemóveis

**Estado:** Aceite (2026-12-24). Decisão do dono registada na issue #280 (MOB-1). Substitui o ponto «Telemóveis» das consequências da [ADR-0001](0001-codigo-corre-no-browser.md) e o alvo da #174.

> **Decisão do dono (2026-12-24)**: prevalece sobre o resto deste documento.
> A app tem de funcionar por completo nos telemóveis. Deixa de haver uma largura mínima de 768 px e um ecrã que manda a pessoa para o computador.

## Contexto
A ADR-0001 dizia: «Telemóveis não têm File System Access: a app exige ≥ 768 px; nos telemóveis há uma mensagem e a demo.» A #174 ia fazer esse ecrã. O dono decidiu o contrário: a app tem de funcionar nos telemóveis.

Verificado na #280, com emulação no Playwright (Chromium com o perfil Pixel 7 e WebKit com o perfil iPhone 15):
- **O motor corre.** No WebKit, a demonstração abre, o modo limitado abre um ficheiro, grava, desfaz e descarrega um `data.xlsx` válido. Depois do Desfazer, o ficheiro tem os mesmos bytes que o original.
- **Download na primeira visita:** cerca de 8,5 MB comprimidos (15,7 MB sem compressão). Depois ficam em cache como `immutable`.
- **Memória:** a memória WebAssembly do motor tem 45 MB e o heap JS do worker 8,5 MB, depois de abrir o livro e depois de 25 gravações. Não cresceu.
- **iOS:** o Safari não tem `showDirectoryPicker`, por isso fica sempre em modo limitado.
- **Android:** o Chrome para Android publica a File System Access (o caniuse indica o `showDirectoryPicker` a partir do Chrome 159), por isso a app entra no modo de pasta. Ainda não foi verificado num aparelho.

A emulação não mede os limites de memória de um separador no iOS, a remoção de dados pelo browser, a persistência do OPFS entre sessões, o limite de 7 dias do Safari, o tempo de CPU de um telemóvel (a CDP não abranda workers) nem a interface de descarga do iOS. Ficam para a verificação em aparelhos reais (ver «Validação»).

## Decisão
1. **A app suporta telemóveis** no Safari para iOS e no Chrome para Android, nas duas últimas versões principais. A largura mínima e os layouts são da #281. A arquitetura não muda: a interface e o motor correm no browser e nada sobe para a rede.
2. **O modo depende do que o browser oferece, não do tamanho do ecrã.** Com `showDirectoryPicker`, há modo de pasta. Sem ele, há modo limitado. Deixa de haver um ecrã [T] e a regra «< 768 px ou tátil sem `showDirectoryPicker`».
   - **iPhone e iPad (Safari, e também Chrome e Firefox no iOS, que usam o WebKit):** modo limitado.
   - **Android (Chrome):** modo de pasta, se a verificação em aparelho real o confirmar: escrever na pasta, as cópias de segurança, o acesso na visita seguinte e o Web Lock. Até lá, ou se falhar, o Android fica em modo limitado. Para isso, o `appBoot` força o modo limitado com o mesmo mecanismo de `?storage=limited`, e não por deteção do user agent.
3. **No telemóvel, o modo limitado ganha uma cópia de recuperação local** (condição para lançar no iOS):
   - Depois de cada alteração, o `data.xlsx` em memória é copiado para o armazenamento do browser (OPFS ou IndexedDB, só desta origem). O mesmo acontece em `pagehide` e `visibilitychange`.
   - Na visita seguinte, se houver uma cópia com alterações por descarregar, a app oferece retomá-la ou descarregá-la.
   - A cópia de recuperação **não substitui o ficheiro**: o ficheiro descarregado continua a ser o que conta. A app diz-o, porque o Safari pode apagar esses dados ao fim de 7 dias sem visitas e o browser pode apagá-los quando falta espaço.
   - A escrita passa por um só módulo do frontend. Os dados nunca saem do aparelho.
4. **Guardar no iOS:** além de «Descarregar ficheiro», há partilha com ficheiro (`navigator.share({ files })`), que deixa escolher «Guardar em Ficheiros» e substituir o anterior. O texto da ajuda diz como substituir o ficheiro antigo.
5. **Sem PWA, sem service worker e sem modo offline nesta decisão.** A instalação no ecrã principal fica como opção futura: no iOS isenta o site do limite de 7 dias. Exige uma ADR própria porque mexe na CSP, na cache e nas atualizações (ADR-0001).

## Consequências
- O modo limitado deixa de ser um caso de margem (Safari e Firefox no computador) e passa a ser o modo de todos os iPhones. A perda de alterações por descarregar passa a ser o principal risco de dados. A cópia de recuperação (decisão 3) é obrigatória antes de anunciar o suporte a iOS.
- O iOS não pergunta nada ao sair da página (`beforeunload`). O aviso ao sair (§5.4 de `ligar-pasta.md`) não protege ninguém no iPhone. Os lembretes aos 3 e 10 minutos e a cópia de recuperação passam a ser a proteção.
- No telemóvel, o Desfazer funciona durante a sessão. As cópias ficam na memória do motor. Perdem-se ao recarregar, quando o browser descarta o separador ou quando o worker reinicia. Um worker reiniciado já recebe os bytes mais recentes (`client.ts`), por isso as alterações não se perdem, mas o histórico do Desfazer sim.
- **Primeira visita:** cerca de 8,5 MB. Medido com emulação no Chromium e um Apple M2: cerca de 8,5 s em «Fast 4G» e 35 s em «Slow 4G». A barra de carregamento atual tem de aparecer no telemóvel. Nas visitas seguintes vem da cache.
- O `ligar-pasta.md` (§0, §1, §5 e §6), `privacidade.md` (ecrã «Telemóvel / tablet»), `direcoes.md`, `barra-topo.md` e `fundacao-frontend.md` deixam de dizer «≥ 768 px». A #174 fecha-se, substituída por esta decisão.
- Os testes e2e ganham projetos com o perfil de telemóvel. As garantias de rede e de CSP mantêm-se. A cópia de recuperação precisa de testes de unidade (escrita, retoma e limpeza depois de descarregar) e de um teste e2e de «recarregar e retomar».

## Validação (aparelhos reais, antes de anunciar)
A lista fica num documento de QA (issue a criar): iPhone com 4 GB ou menos e um recente, Android de gama média com 4 GB ou menos e um recente. Mede-se o arranque frio, a memória, o Desfazer, a descarga, a partilha, a retoma depois de o separador ser descartado e, no Android, o modo de pasta.
