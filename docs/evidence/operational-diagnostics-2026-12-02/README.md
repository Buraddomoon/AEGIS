# Diagnóstico operacional do ÆGIS

Entrega da [issue #30](https://github.com/Buraddomoon/AEGIS/issues/30), com
métricas da [#122](https://github.com/Buraddomoon/AEGIS/issues/122), painel da
[#123](https://github.com/Buraddomoon/AEGIS/issues/123) e ensaio da
[#124](https://github.com/Buraddomoon/AEGIS/issues/124), em 02/12/2026.

## Implementação

- `3325977` — `feat(operations): add bounded read-only diagnostics`.
  O GET autenticado usa um snapshot de leitura no PostgreSQL e uma leitura
  do heartbeat no Redis. Os limites, a cardinalidade, os códigos e a
  interpretação operacional estão no [runbook](../../operations/troubleshooting.md).
- `fa6e672` — `feat(web): surface operational recovery guidance`. Operadores e
  administradores podem abrir o diagnóstico, atualizar a leitura e seguir o
  vínculo da execução. A reserva retida permanece visível e a tela oferece
  orientação de recuperação. Falha na atualização oculta os valores antigos.

## Validação local

- PostgreSQL 17 e Redis 8 próprios em containers descartáveis para
  `.venv/bin/pytest tests/test_operational_diagnostics.py tests/test_cleanup.py
  tests/test_security.py tests/test_flow.py tests/test_transactions.py -q`:
  35 aprovados, com o aviso conhecido do TestClient/Starlette. A fixture de
  pressão criou 101 registros para verificar teto de 100, indicação de
  truncamento e cinco detalhes. Os testes também conferem lock concorrente,
  transação somente leitura, permissão por papel e correlação sanitizada.
- `npm --prefix apps/web test`: 190 testes React em 25 arquivos e 21 testes
  glob. Os quatro novos testes passam isoladamente a partir de `apps/web`.
  `make lint`, `make build`, checks do índice e build Docker completo em
  etiqueta dedicada passaram.
- Limitações das tentativas iniciais. A URL padrão dos testes falhou na
  autenticação do PostgreSQL local, sem leitura de dados. A simulação inicial
  de Redis tinha um mock que suprimia a exceção. O Vitest invocado na raiz
  ficou sem a configuração jsdom. Ajustados o mock, o diretório de execução
  dos testes Web e o ambiente PostgreSQL/Redis descartável.

## Ensaio descartável da #124

`node apps/web/operational-diagnostics-assay.mjs aegis-observability30-review:ui`
passou no Firefox com a aplicação da fonte `fa6e672`, em uma rede Docker
própria. A API e o worker usaram o papel SQL de runtime. O banco teve
migrações, catálogo e conta próprios. A publicação HTTP foi em loopback.

| Condição | Resultado da rodada final |
|---|---|
| Worker encerrado por SIGKILL | O heartbeat sumiu e a execução permaneceu em `QUEUED`. O aviso exibiu 30 s de fila e foi observado após 30.634 ms na medição da rodada. |
| Dois workers e oito leituras concorrentes | Oito HTTP 200, oito IDs de solicitação distintos, maior duração observada de 101 ms. Houve um único claim e quatro testes sintéticos concluídos. |
| Coleta limitada e falha sintética de limpeza | A UI mostrou a coleta limitada. O único worker publicava heartbeat depois de 15 s na fase `COLLECTING`. A falha injetada de cleanup deixou uma reserva retida, sem ação de liberação no painel. |
| Redis interrompido | Prontidão HTTP 503. O diagnóstico respondeu HTTP 200 em 3.794 ms com Redis indisponível e a reserva persistida, depois voltou a mostrar heartbeat recente. |
| PostgreSQL interrompido | Prontidão e diagnóstico HTTP 503. Diagnóstico em 3.554 ms, sem contagens. O ID da resposta apareceu no log da API. O painel descartou o snapshot anterior e voltou a mostrar a reserva após a retomada. |
| Integridade e encerramento | Relatório original idêntico byte a byte após a retomada. SHA-256 `04787bc3ad3cd66f76dc06bfab5140eb902495e97f0dfb9bcd9b60fd4df70716`. Capturas em 1440 e 390 px, zero erros JavaScript, zero containers, volumes e rede do ensaio ao final. |

Os tempos são amostras locais de uma rodada controlada. A pressão de 101
registros foi medida na fixture de banco do teste de cardinalidade. A rodada
com Firefox valida concorrência e recuperação no Demo. Os registros de coleta
real usados pelo teste Python são fixtures persistidas. A inspeção dos logs
capturados no ensaio confirmou a correlação e a ausência das credenciais
efêmeras e da mensagem de exceção injetada.

Artefatos locais em `.local/aegis30-fbf5696f/`.

| Arquivo | SHA-256 |
|---|---|
| `resultado.json` | `3624f6304ed5c024dd668373aadb343e65e710370b6df047f84162c5baeaec0d` |
| `fila-1440.png` | `9a782720561272fc60cf95a0811193cffb7519f06b6dbd9e4138396ec2a2c1a8` |
| `banco-390.png` | `99629fcc51fbb0ba84d7d8b6997da837442f24cb6720f6c2ea72224a9b4b0eaf` |

Imagem da aplicação do ensaio
`sha256:5d718b3aedc65088ba1d5f41c32391b83881138bc23ad9a1a34dfd446c215fa1`.
As primeiras tentativas do harness falharam na espera pelo formulário e
na localização do botão de atualização. Ambas encerraram os recursos
próprios. Duas rodadas completas passaram após o ajuste dos seletores e
da duração da fixture de execução.

O Demo existente continuou com os mesmos containers, horário de partida e
imagem `b8abe5e44af4`. A entrega teve implantação limitada ao ensaio sintético
descartável. As operações Linux, Wazuh e SIEM ficaram fora do ensaio.

## Gate de CI

O [workflow da revisão `fd60b23`](https://github.com/Buraddomoon/AEGIS/actions/runs/46908267575)
terminou com as quatro partições Python aprovadas. Foram 4.349 testes aprovados
e nove skips. As partições 0 a 3 tiveram 1.016, 1.096, 1.113 e 1.124 testes
aprovados, respectivamente.

O [job Web final](https://github.com/Buraddomoon/AEGIS/actions/runs/46908267575/job/143556559674)
passou lint, formatação, 190 testes React, 21 testes glob e build. O comando
integral `npm audit --audit-level=high` falhou pelo advisory
[GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr).
O `ws@8.22.0` vem do `puppeteer-core@25.15.0` de desenvolvimento e já consta
no lock da base `0e6c7d1`. A verificação complementar com `--omit=dev` apontou
zero achados. O resultado da auditoria integral bloqueou o aceite conjunto
da #30 naquela rodada.

O [workflow anterior](https://github.com/Buraddomoon/AEGIS/actions/runs/46906899665)
já tinha registrado a mesma falha da auditoria Web. Foi cancelado pela
concorrência da CI após a publicação da revisão final.

## Correção da dependência e nova validação

A retomada autorizada atualizou a única cópia de desenvolvimento de
`ws@8.22.0` para `8.23.1` em `9dbeb66`
(`fix(web): update transitive ws to 8.23.1`). O Puppeteer `25.15.0` declara
a faixa `^8.22.0`, que aceita a revisão instalada. A atualização
alterou somente versão, tarball e integridade no lockfile.
[Advisory](https://github.com/advisories/GHSA-37g9-w4hg-h9qr) ·
[Release de `ws@8.23.1`](https://github.com/websockets/ws/releases/tag/8.23.1)

| Arquivo | SHA-256 |
|---|---|
| Lockfile anterior do commit `29acd02` | `1d33bc1d80a1c92554ac38e3dcdad4aef9f7a0959097e387c1a3d8ad42334588` |
| Lockfile corrigido do commit `9dbeb66` | `7b005810123772970fb87c27045735efeb1205d1ed2d055316f6fa75a6fc030a` |

A instalação limpa com `npm ci` e a inspeção `npm ls ws --all` confirmaram
`puppeteer-core@25.15.0 → ws@8.23.1`. A auditoria integral
`npm audit --audit-level=high` encontrou zero vulnerabilidades. Passaram
lint, formatação, 190 testes React, 21 verificações glob e build. Os cinco
arquivos do bundle gerado eram idênticos byte a byte aos da imagem do
ensaio anterior.

O novo ensaio Firefox usou o Puppeteer instalado com o lockfile corrigido
e a imagem Demo descartável já verificada. Houve um único claim para quatro
testes sintéticos e oito leituras concorrentes bem-sucedidas. A reserva por
falha de limpeza foi preservada, Redis e PostgreSQL voltaram a responder e
o relatório permaneceu idêntico após a retomada. O navegador registrou zero
erros JavaScript. O ensaio encerrou sem containers, volumes ou rede próprios
remanescentes. O resultado bruto sanitizado
`artifacts/validation/issue-30-ws-8.23.1-firefox.json` foi retido no
armazenamento local de evidências, com SHA-256
`5b8c6c2db39876353035d97227b89514bb6b53264726c1f84d0e390600655646`.

O [workflow integral de `9dbeb66`](https://github.com/Buraddomoon/AEGIS/actions/runs/46912498349)
concluiu com sucesso. As quatro partições Python tiveram 1.016, 1.096, 1.113
e 1.124 testes aprovados, respectivamente, para um total de 4.349 e nove skips.
O [job Web](https://github.com/Buraddomoon/AEGIS/actions/runs/46912498349/job/143571418434)
passou lint, formatação, 190 testes React, 21 verificações glob, build e
auditoria integral com zero vulnerabilidades. Com esse resultado e as três
subissues fechadas, o aceite conjunto da #30 foi concluído. A correção foi
publicada na fonte e verificada com instalação limpa, CI e Demo descartável.
