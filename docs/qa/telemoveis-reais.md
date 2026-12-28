# Testes em telemóveis reais (#296, MOB-10)

Guião para confirmar em aparelhos reais o que a emulação não mede ([ADR-0011](../adr/0011-telemoveis.md)). O suporte a telemóveis só se anuncia (#336) depois de os resultados estarem na [#296](https://github.com/minecode/nest_egg/issues/296).

> Faz estes testes só depois de a #338 estar publicada. Antes dela, o assistente de início bloqueava no Safari no passo «As despesas da casa», e o teste 2 do iPhone passa por aí.

## Preparação

- **Usa só dados inventados.** Nunca abras o teu ficheiro verdadeiro nestes testes, e não o tenhas na pasta escolhida.
- **Endereço:** https://app.nestegg.minecode.io, num separador normal (não privado). Não adiciones a app ao ecrã principal.
- **Aparelhos:** o ideal são quatro. Se só tiveres um de cada, começa pelo mais antigo e escreve quais faltaram.

| | Com 4 GB de memória ou menos | Recente |
|---|---|---|
| **iPhone** (Safari) | por exemplo, iPhone 11, 12, 13 ou SE | por exemplo, iPhone 15 Pro ou mais novo |
| **Android** (Chrome) | gama média | qualquer modelo recente |

- **Para cada teste, anota:** passou, falhou ou não testado. Se falhou, o que viste e uma captura de ecrã. Confirma que a captura não mostra notificações nem dados teus: o repositório é público.
- Os nomes entre « » são os da app. Os textos do iOS e do Android podem variar com a versão.

**Como ler o indicador:** é o botão redondo na barra de cima. No modo limitado, o número ao lado é o que falta descarregar. Toca nele para veres o texto completo. O número também sobe quando desfazes uma alteração.

## Parte 1: iPhone (Safari)

Faz os testes por ordem: cada um continua o anterior.

### 1. Primeira abertura em 4G
1. Apaga os dados do site: Definições › Apps › Safari › Avançado › Dados dos sites (em versões antigas, Definições › Safari). Procura `minecode.io`.
2. Desliga o Wi-Fi. A primeira abertura gasta cerca de 8,5 MB.
3. Abre o endereço e conta os segundos até veres «Modo limitado».
4. Toca em «Ver os dados de exemplo» e conta os segundos até veres «Visão geral».
5. Percorre as cinco páginas da barra de baixo.

**Passa se** a app abre, a barra de progresso avança e o separador nunca recarrega sozinho. Anota os dois tempos. Proposta de limite para o segundo: 30 segundos.

### 2. Criar o ficheiro e descarregá-lo
1. Volta a ligar o Wi-Fi e recarrega a página.
2. «Continuar em modo limitado» › «Começar do zero».
3. Nome da casa: `Casa Teste`. Pessoa: `Ana`. Aceita as sugestões dos passos seguintes, com «Continuar sem vencimentos» e «Continuar sem preencher».
4. «Criar ficheiro de dados» › «Descarregar ficheiro». Aceita a descarga.
5. «Começar a usar».
6. Na app Ficheiros, procura o ficheiro em Descargas.

**Passa se** nenhum passo bloqueia, o ficheiro está em Descargas e abre na pré-visualização do iPhone. Anota o nome do ficheiro e a pasta.

### 3. Adicionar com o teclado e desfazer
1. Despesas › «Adicionar».
2. Toca em «Valor (€)» e escreve `12,34`. Preenche também a nota.
3. Toca duas vezes em «±», ao lado do valor: fica `-12,34` e volta a `12,34`, sem o teclado fechar.
4. Com o teclado aberto, procura o botão «Adicionar despesa».
5. Guarda. Depois toca em «Desfazer» e confirma que a despesa saiu.
6. Adiciona-a outra vez.

**Passa se** a página não faz zoom ao tocar nos campos, o teclado tem vírgula, o botão fica visível por cima do teclado, o «±» troca o sinal sem fechar o teclado e o Desfazer funciona.

### 4. Descarregar outra vez e reabrir
1. Descarrega o ficheiro no botão da barra de cima. Anota o nome que o iPhone lhe deu, porque já existe um igual.
2. Fecha o separador e abre o endereço de novo.
3. «Continuar em modo limitado». Deve aparecer «Descarregaste «Casa Teste»…».
4. «Abrir ficheiro de dados» e escolhe o ficheiro mais recente.

**Passa se** a despesa de 12,34 € está lá e o indicador diz «tudo descarregado».

### 5. Perder a janela sem descarregar
Faz as três variantes. Em cada uma, adiciona primeiro uma despesa com um valor diferente e **não descarregues**.

| Variante | O que fazer |
|---|---|
| a | Fecha o separador do Safari |
| b | Fecha o Safari (desliza-o para cima no seletor de apps) |
| c | Deixa a app aberta, grava um minuto de vídeo, abre umas dez apps pesadas e volta ao Safari |

Depois abre o endereço de novo (na variante c, vê só o que aparece). Toca em «Continuar com este ficheiro».

**Passa se** aparece «Tens … por descarregar» e a despesa está lá depois de continuares. Na variante c também passa se a app continuar aberta como estava. **É grave se** faltar uma despesa ou se a app abrir como se nada houvesse.

### 6. Dois separadores
1. No separador A, adiciona uma despesa e não descarregues.
2. Abre o endereço no separador B. Anota se te oferece as alterações do A.
3. Espera cinco minutos no B, recarrega-o e anota outra vez.
4. Volta ao A e adiciona outra despesa.
5. Fecha os dois e abre o endereço de novo.

**Passa se** as duas despesas do A estão lá no fim. O esperado é o B não oferecer nada, mas o iPhone pode deixar o A «largar» o ficheiro em segundo plano. Se o B oferecer, não é grave desde que nada se perca.

### 7. Guardar por cima do ficheiro antigo
Na app Ficheiros, tenta pôr o ficheiro novo no lugar do antigo, numa pasta à tua escolha.

**Só para anotar:** quantos toques foram precisos e onde te perdeste. Serve para a #295 (menu de partilha).

### 8. Ecrã e leitura
1. Roda o iPhone para a horizontal em Visão geral e em Despesas.
2. Abre e fecha «Adicionar» e o indicador.
3. Liga o VoiceOver e adiciona uma despesa só com ele.

**Passa se** nada fica debaixo do entalhe nem da barra do Safari, e o VoiceOver diz o nome de cada campo e que a despesa foi adicionada.

### 9. Oito dias sem visitar
1. Adiciona uma despesa e não descarregues. Anota o dia.
2. Usa o Safari normalmente durante oito dias, sem abrir a app.
3. Abre o endereço.

**Só para anotar:** se a cópia ainda lá está. O Safari pode apagá-la ao fim de 7 dias, e a app já avisa disso. Faz este teste em último lugar.

### Opcional: Chrome no iPhone
Repete os testes 2, 4 e 5a. O motor é o mesmo do Safari, mas a descarga é diferente.

## Parte 2: Android (Chrome)

O Chrome no Android consegue guardar diretamente numa pasta, mas a app fica em modo limitado até os testes 2 a 6 passarem (ADR-0011). Para os fazer, usa sempre este endereço, que liga o modo de pasta: `https://app.nestegg.minecode.io/?storage=folder`.

### 1. Primeira abertura em 4G
Como no iPhone, com o endereço normal. Os dados do site apagam-se nas definições do Chrome, em Definições de sites. Deve aparecer «Modo limitado».

Depois abre o endereço com `?storage=folder`. Deve aparecer «Onde queres guardar os teus dados?». Se continuar a aparecer «Modo limitado», anota a versão do Chrome e passa ao teste 7.

### 2. Escolher a pasta e criar o ficheiro
1. «Escolher pasta». Cria uma pasta nova, `Teste Nest Egg`, dentro de Documentos, e autoriza.
2. «Começar do zero», com as mesmas respostas do iPhone.
3. Na app de ficheiros do telemóvel, abre a pasta.

**Passa se** a pasta tem um `data.xlsx` que não está vazio.

### 3. Guardar e desfazer
1. Adiciona uma despesa de 12,34 €. O indicador deve dizer que está guardado.
2. Confirma na pasta: a hora do `data.xlsx` mudou e há uma cópia em `backups`.
3. Toca em «Desfazer», recarrega a página e abre a pasta outra vez.

**Passa se** a despesa saiu e continua fora depois de recarregar.

### 4. Acesso na visita seguinte
1. Adiciona uma despesa. Fecha o Chrome no seletor de apps e abre o endereço de novo.
2. Se aparecer «Continuar com «Teste Nest Egg»?», toca em «Abrir pasta».
3. Repete depois de reiniciar o telemóvel.

**Passa se** a despesa está lá, sem teres de procurar a pasta de novo. Anota o que o Chrome pergunta e se oferece «Permitir em todas as visitas».

### 5. Dois separadores na mesma pasta
1. Com a app aberta no separador A, abre o endereço no B.
2. O B deve dizer «Esta pasta está aberta noutra janela.» Toca em «Usar aqui».
3. Adiciona uma despesa no B. Volta ao A e tenta adicionar outra.

**Passa se** só um separador consegue guardar de cada vez e a despesa do B não se perde.

### 6. Fechar a meio
Repete cinco vezes: adiciona uma despesa com um valor diferente e fecha o Chrome logo a seguir, no seletor de apps. Abre a app de novo.

**Passa se** o ficheiro abre sempre. A última despesa pode estar lá ou não. **É grave se** o ficheiro não abrir ou se faltar uma despesa mais antiga.

### 7. Modo limitado no Android
Abre o endereço normal, sem `?storage=folder`, e faz os testes 2, 4 e 5 do iPhone. Este é o modo que as pessoas têm hoje no Android.

### 8. Teclado, «voltar» e leitura
1. Faz o teste 3 do iPhone.
2. Abre «Adicionar» e usa o gesto «voltar». Faz o mesmo com o indicador aberto.
3. Liga o TalkBack e adiciona uma despesa só com ele.

**Passa se** o «voltar» fecha o que está aberto sem sair da página e o TalkBack diz o nome de cada campo.

## Resultados

Copia uma tabela por aparelho.

```
Aparelho e memória:
Sistema e versão:            Navegador e versão:
Data:

| Teste | Resultado (passou / falhou / não testado) | Notas |
|---|---|---|
| 1. Primeira abertura | | até ao primeiro ecrã: __ s · até «Visão geral»: __ s |
| 2. | | |
| 3. | | |
| 4. | | |
| 5. | | |
| 6. | | |
| 7. | | |
| 8. | | |
| 9. (só iPhone) | | início: __ · fim: __ · a cópia ainda existia? |
```

No fim, apaga a pasta `Teste Nest Egg`, os ficheiros descarregados e os dados do site.

## O que os resultados decidem

| Resultado | Consequência |
|---|---|
| iPhone: testes 1 a 6 passam nos aparelhos testados | O site pode anunciar o iPhone em modo limitado (#336) |
| iPhone: o teste 5 ou o 6 perde uma despesa | Erro grave: corrige-se antes de anunciar |
| Android: testes 2 a 6 passam nos aparelhos testados | O Android passa a modo de pasta, e a ADR-0011 regista-o |
| Android: um dos testes 2 a 6 falha | O Android fica em modo limitado, e o site di-lo |
| Outra falha | Uma issue própria. Decide-se caso a caso se impede o anúncio |
