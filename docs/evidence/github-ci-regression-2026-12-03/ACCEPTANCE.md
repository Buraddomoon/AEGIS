# Aceite da regressão CI/CD — #33

Em 03/12/2026, o ensaio autorizado da #132 passou no GitHub Actions, com uma
regressão sintética Demo concluída e um Check Run real no repositório
`Buraddomoon/AEGIS` (ID `1427417400`). O workflow da prova executou em branch
dedicada na primeira entrega do `push`. Seu commit `b5f4a73f46898c6ebdce95e6cb49c883a4fe3ade`
contém a fonte do PR `9e6c52df6309f5b37f17e80ab47fac72e05cd0b3` e os dois
arquivos da prova. [GitHub Actions](https://github.com/Buraddomoon/AEGIS/actions/runs/47198676288)

| Prova conferida | Valor |
|---|---|
| Job do ensaio | `144583862610`, tentativa 1, `success` |
| Execução ÆGIS | `e2327e73-3c73-42d0-8977-0206540ed851`, `COMPLETED`, `mode=demo`, `synthetic=true` |
| Resultado | Um teste `DETECTED` na simulação |
| SHA-256 do relatório | `a911c9902905e3a7267ab52070ef0681d6025c507a7d34ca1cb3cc8c02f392ad` |
| SHA-256 do plano de publicação | `f2d16e831ab2294fd084316a0b0612b5aac845a8de7b33fd8d0a5ddf4b94c087` |
| Check Run consultado na API GitHub | `144584371013`, `completed/success`, app `github-actions`, `external_id` igual à execução ÆGIS |

O job usou uma conta, campanha e aprovação de fixture em PostgreSQL/Redis
descartáveis. Enviou duas vezes a mesma mensagem assinada para a API em loopback,
observou a mesma execução enfileirada e processou uma única regressão. O hash do
relatório autenticado coincidiu com o do status assinado. O token efêmero do job
tinha `Checks: write`. A publicação confirmou a instalação no único repositório
autorizado e gravou a intenção antes do envio. O check exibiu commit, ID da
execução, conclusão e a indicação de dados sintéticos. O workflow executou a
remoção dos contêineres e da rede de serviços. A autorização específica foi
consumida. [Check Run](https://github.com/Buraddomoon/AEGIS/runs/144584371013)

## Primeira tentativa e correção

O candidato `032a7987b50b3d0cf842ece85d6dbd61759a4965` completou a regressão e
parou antes da consulta de instalação e da publicação. A validação por regex
rejeitou o formato atual do token. A consulta de checks daquele SHA confirmou
apenas o job `accept`, com `failure`. O primeiro push falhou por DNS. A branch
ainda estava ausente antes do push que disparou o único job desse candidato.
[Primeiro ensaio](https://github.com/Buraddomoon/AEGIS/actions/runs/47197853832)

O commit `9e6c52d` passou a tratar o token como opaco e rejeita valores inválidos
para o cabeçalho HTTP. Foram aprovados 37 casos em
`tests/test_github_ci_contract.py` e `tests/test_github_ci_flow.py` no PostgreSQL
e Redis descartáveis, incluindo o novo caso do token. Uma seleção anterior de
testes falhou no login do banco padrão antes de criar schema. A reexecução com
endereços descartáveis explícitos e o ensaio corrigido em loopback passaram.
O candidato corrigido recebeu uma autorização independente. As branches das
duas tentativas foram preservadas para conferência.
[Formato atual dos tokens GitHub App](https://github.blog/changelog/2026-10-02-stateless-github-app-installation-tokens-rolled-out/)

## Validação do software

O workflow `Validate AEGIS` da fonte anterior à correção do token, `a66a089`,
concluiu com sucesso nas quatro partições Python e no job React. A correção
posterior tem os 37 testes locais e o ensaio externo da fonte `9e6c52d`, ambos
aprovados. [CI integral da primeira fonte](https://github.com/Buraddomoon/AEGIS/actions/runs/47197120761)

## Aceite conjunto

A #131 tem contrato de credencial e eventos revisado, testes e documentação. A
#132 tem provas locais de cancelamento, limitação de acesso, deduplicação e
conclusões de falha e inconclusivo, além do ensaio externo verificado acima.
O aceite da #33 reúne essas provas com a [validação local](README.md). A entrega
fica disponível com o merge do [PR #153](https://github.com/Buraddomoon/AEGIS/pull/153).
O aceite cobre a integração Demo e o Check Run do ensaio. A operação regular
permanece opt-in, conforme o [runbook](../../operations/github-ci-regression.md).
