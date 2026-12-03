# Evidências locais — regressão CI/CD da #33

Fonte validada em 03/12/2026. `60f630e` implementa o contrato assinado da #131.
`af81d1d` integra fila, resultado e contrato de publicação da #132. Base
`8a6b57b`. A dependência #23 estava encerrada. [Entrega #33](https://github.com/Buraddomoon/AEGIS/issues/33)

## Resultados

- **134 testes Python passaram**, incluindo 36 da integração nova. PostgreSQL
  17 e Redis 8 descartáveis em loopback, com schemas de teste e execução
  sequencial. A suíte em memória percorre API → aprovação → fila → worker Demo
  → relatório existente. Duas requisições concorrentes produziram uma única
  execução, e o status assinado apresentou o mesmo SHA-256 de integridade do
  relatório acessado pela sessão humana. O papel restrito operou com RLS ativa,
  e o workspace vizinho recebeu HTTP 404.
- Assinatura alterada, validade, campos extras, destino divergente,
  identidade inativa, aprovação ausente ou vencida, modo real, cancelamento,
  limite no Redis e indisponibilidade do limitador foram exercitados. Falha ou
  inconclusivo receberam conclusões distintas de `success`.
- O `httpx.MockTransport` exercitou destino exato, instalação com repositórios
  adicionais, hash divergente, recibo e perda da resposta. A intenção já estava
  persistida quando a requisição simulada de escrita começou. A segunda tentativa
  não emitiu requisição. O transporte não contatou o GitHub.
- **192 testes React e 21 testes de glob passaram**. `make lint`, `make build`,
  `git diff --cached --check`, `scripts/check_staged.py` e
  `scripts/check_release.py` passaram. O exemplo do runbook compilou em Python.
- O E2E de regressão do Demo (`scripts/e2e.py`) retornou `PASS` no Firefox
  com cinco execuções, 20 testes sintéticos, dois relatórios automáticos, cinco
  PDFs, 22 capturas e zero erros de JavaScript. Usou API e worker em loopback,
  schema descartável e diretório temporário para as capturas. O novo endpoint
  CI/CD foi exercitado pela suíte API/worker acima. A API E2E foi encerrada e
  os contêineres de PostgreSQL e Redis criados para a sessão foram removidos.

```sh
.venv/bin/pytest tests/test_github_ci_contract.py tests/test_github_ci_flow.py \
  tests/test_flow.py tests/test_security.py tests/test_scheduling.py \
  tests/test_scheduled_reports.py tests/test_scheduled_report_api.py \
  tests/test_transactions.py tests/test_workspace_isolation.py tests/test_recovery_api.py \
  -q --tb=short
npm --prefix apps/web test
make lint
make build
.venv/bin/python scripts/e2e.py
```

A primeira execução apontou HTTP 500 ao ler uma coluna ORM com `raiseload`.
A consulta passou a filtrar o workspace no SQL. Uma execução posterior teve
133 testes aprovados e um erro de montagem da fixture RLS, cujo import havia
sido removido pela correção automática de imports. O cenário passou com a fixture
registrada, inclusive na reexecução de 134 testes. O aviso de depreciação do
`TestClient` permanecia na saída.

## Limite operacional

O aceite externo depende de aprovação específica do job de Actions, commit,
endpoint, instalação GitHub App e dados a publicar. A integração permanece
desativada por padrão. A validação foi local, sem implantação, operação de
laboratório, migração de originais ou envio de Check Run. A configuração de CI
existente usa push em `main` e `workflow_dispatch`.
[Runbook da integração](../../operations/github-ci-regression.md)
