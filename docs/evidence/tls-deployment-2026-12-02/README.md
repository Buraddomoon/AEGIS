# Verificação local do perfil TLS e do rollback

Em 02/12/2026, a fonte `bf0caaadca3b3178edd59286e3b5e963ee0dea4e`
foi exercitada no projeto descartável `aegis-tls-5df6cc31`, com Docker
Engine 29.8.1, Compose 5.5.1 e NGINX 1.30.8 fixado por digest no
[overlay](../../../infra/compose.tls.yml). O [runbook](../../operations/deployment-tls.md)
descreve as etapas do ensaio. [#147](https://github.com/Buraddomoon/AEGIS/issues/147),
[#148](https://github.com/Buraddomoon/AEGIS/issues/148),
[CI da fonte](https://github.com/Buraddomoon/AEGIS/actions/runs/46935489594).

## Proxy e aplicação

- `docker compose config --format json` inspecionado em memória. Somente o
  proxy publicava uma porta, em `127.0.0.1:18784`. Backend interno, proxy
  separado do banco e Redis, configuração Wazuh vazia, sem runner ou socket
  Docker. `nginx -t` e healthchecks aprovados após migração explícita.
- Conexões reais com TLS 1.2 e 1.3, certificado local do ensaio validado pelo
  cliente. Certificado não confiável e SNI incorreto falharam no handshake.
  Autoridade divergente recebeu 421, HTTP na porta TLS recebeu 400 e corpo de
  262.145 bytes recebeu 413. HSTS único e cabeçalhos de CSP, frame, MIME,
  referrer, permissões e cache verificados na resposta de prontidão.
- Login e logout reais via HTTPS. Dois cookies Secure e SameSite Strict, com
  HttpOnly na sessão. Origem externa, wildcard e tentativa com cabeçalhos de
  encaminhamento receberam 403. Preflight externo sem permissão CORS. Logout
  sem CSRF e com token errado recebeu 403, com token válido recebeu 204.
  A consulta a `/api/v1/auth/me` após logout voltou a receber 401.
- Primeira tentativa, `aegis-tls-c5c559d8`, encerrou e limpou o projeto após
  uma expectativa incorreta do roteiro. A URL de prontidão com barra final
  retornou 404 com o frontend montado. O roteiro passou a conferir esse
  comportamento. A configuração do produto era a mesma na repetição.

## Atualização e recuperação descartáveis

- Uma execução Demo com quatro testes selecionados chegou a `COMPLETED`,
  com `synthetic=true`. A API informou Wazuh desconectado.
- Após parar proxy, worker e API de ensaio, `pg_dump --format=custom --schema=public`
  produziu uma cópia de 750.380 bytes. `pg_restore --single-transaction
  --exit-on-error --no-owner --no-acl` em clone `network=none`, com dados em
  tmpfs e a mesma imagem PostgreSQL por ID, preservou a revisão
  `f3b28c5d901a` e o inventário de 36 tabelas, 828 linhas e estruturas conferidas
  pelo comparador de backup do projeto.
- A tag de retorno exclusiva foi conferida antes do build da candidata.
  A candidata do mesmo código tinha ID distinto e uma configuração deliberada
  de Redis inválida. Via TLS, a liveness devolveu 200 e a readiness devolveu 503.
  A volta à imagem e configuração anteriores restaurou a readiness 200 sem
  nova migração ou troca de banco. O inventário permaneceu idêntico antes do
  novo login. Conta e execução do ensaio ficaram acessíveis após a volta.
- Imagem de retorno `sha256:23f4e01692f268848fd39bd28293fb0ed0727a2952da1856d30128bf9b16e69d`.
  Candidata `sha256:9b55c40866dd4874def074dd1d5eff8e1d0f22756ef311ab3867dc1574a98d9b`.
  PostgreSQL `sha256:b0f9560a2de083e2cc7382e75f808c7381a32852a7ec49117deedb300e552b24`.
- Clone removido. O projeto descartável ficou com zero contêineres, redes
  e volumes próprios. Porta 18784 livre. IDs, imagens, estados e contagens
  de reinício dos quatro serviços do Demo existente conferidos antes e depois.
  Provas privadas, certificado e dump ficaram em `.local/issue41`, com chave,
  configuração de segredos e dump no modo 0600.

## Recursos observados

Três coletas `docker stats --no-stream` após login, após solicitar a
execução e após rollback, em host com 16 CPUs lógicas e aproximadamente
15,27 GiB de RAM. Valores máximos por métrica entre as três amostras.

| Serviço | Memória observada | Limite Compose | CPU | PIDs |
|---|---:|---:|---:|---:|
| API | 123 MiB | 512 MiB | 0,27% | 2 |
| PostgreSQL | 46,89 MiB | 384 MiB | 21,80% | 12 |
| NGINX | 9,188 MiB | 64 MiB | 0,01% | 2 |
| Redis | 7,691 MiB | 128 MiB | 2,47% | 6 |
| Worker | 85,57 MiB | 256 MiB | 98,03% | 4 |

As amostras cobrem um Demo pequeno e a partida do worker após rollback.
Capacidade de disco e desempenho sob concorrência no destino estão pendentes.
SHA-256 do recibo local
`007acbcdfc99d6d19b1ee74194dc624a776bdce83c500ae8308b4ea0607f5eab`.

## Verificações e limites

- `.venv/bin/pytest tests/test_deployment_settings.py tests/test_wazuh_tls.py
  tests/test_defensive_profiles.py -q --tb=short` passou com 39 testes e um
  aviso de depreciação do TestClient. Inclui recusa de `verify=false` em
  perfis Wazuh e fixture TLS com CA ou hostname incorretos.
- Ruff, verificação de formatação, mypy e validação da sintaxe Bash do runbook
  passaram. O ensaio foi feito com contêineres locais, cliente HTTPS e conta
  descartável. O rollback cobre a mesma revisão de banco e o restore offline
  cobre o inventário do dump. Uma migração incompatível exigiria
  revisão própria e ensaio de retorno em quarentena.
- O perfil local está implementado, testado e publicado como fonte Git.
  O destino externo, os responsáveis operacionais, o sizing representativo
  e a autorização específica de operação/cutover seguem pendentes para
  #148 e #41. O ensaio ficou restrito ao Demo local.
