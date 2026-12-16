# ADR-0004 — Lançar primeiro grátis e sem contas; monetizar no fim

**Estado:** decidido (2026-12-15).

## Decisão
- A primeira versão pública é **gratuita e sem contas**: app estática numa CDN, motor no browser, dados na pasta do utilizador. **Nada sobe para o servidor**, nem uma sessão de conta. A promessa de privacidade fica mais simples e mais fácil de verificar.
- Antes do lançamento grátis continua a ser preciso: alojamento estático e CDN, a base de segurança (P0-9, P0-11), lançamento gradual com reversão rápida (P0-8, P1-7), operação básica, conteúdo servido como ficheiros versionados (P1-5), termos e política de privacidade (P0-10).
- **Passa para a última fase (monetização):** contas, pagamentos, direitos de utilização e o modo só de leitura com a subscrição caducada, faturação, faturas com IVA, apagar e exportar a conta.

## Consequências (para a monetização sair barata mais tarde)
- Manter uma única porta de gravação (`useCanWrite`, FE-6) e a costura do transporte (ADR-0003).
- **Não prometer «grátis para sempre»** em nenhum texto.
- A página de apresentação fica noutra origem.
