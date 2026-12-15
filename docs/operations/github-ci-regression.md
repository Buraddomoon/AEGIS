# Regressão sintética por GitHub CI/CD

Em 10/11/2026, o GitHub Actions validava o código do ÆGIS. A integração da #33
introduz um contrato opt-in para que um job de `push` revisado solicite uma
execução Demo já aprovada. Um ensaio externo requer aprovação específica do
repositório, do commit, do job, do endpoint e dos dados publicados. A política
é administrada no host e o processamento usa a fila PostgreSQL existente.

## Vincular o commit à execução

1. Registre o ID numérico e o nome `owner/repo` do repositório, `event=push`,
   a referência `refs/heads/...` e o SHA completo do commit aprovado. Use os
   valores exatos de `github.repository_id`, `github.repository`,
   `github.event_name`, `github.ref` e `github.sha` de um job confiável.
2. Importe `EventTarget` de `aegis.integrations.github_ci` e calcule a
   `idempotency_key` com `EventTarget.model_validate(coordinates).run_key()`.
   A conta responsável envia essa chave a `POST /api/v1/campaigns/{campaign_id}/runs`
   com sua sessão e CSRF, no workspace revisado.
3. Use o fluxo normal de aprovação para revisar o escopo Demo. O administrador
   confirma o `scope_hash` e escolhe a validade e a duração da execução. O limite
   do perfil é uma execução para o commit no workspace, com uma aprovação de uso
   único. A validade da aprovação é de 1 a 60 minutos e a duração é de 10 a 300
   segundos, incluindo a espera na fila.
4. Defina `GITHUB_CI_POLICY` como o caminho absoluto de um arquivo JSON privado
   no host da API. Ele contém as cinco coordenadas e os campos abaixo. Use um
   arquivo regular de modo `0600`, sem symlinks, e troca atômica na rotação.

| Campo adicional | Valor revisado |
|---|---|
| `format` | `aegis-github-ci/1` |
| `workspace_id`, `campaign_id`, `run_id` | IDs do workspace, da campanha e da solicitação |
| `approval_id` | ID retornado pela aprovação humana da execução |
| `responsible_id` | ID da conta ativa que solicitou a execução |
| `scope_hash` | SHA-256 do escopo revisado na aprovação |
| `expires_at` | Prazo da política em RFC 3339 com fuso horário |
| `hmac_key` | 32 bytes aleatórios em hexadecimal minúsculo, segredo separado do token de GitHub App |

O evento pode usar a aprovação enquanto ambos os prazos estiverem vigentes.
Também é possível consultar o vínculo concluído durante a validade da política.
Para bloquear novos pedidos, remova a política ou rotacione a chave no host.
Para interromper uma execução já enfileirada, use o cancelamento autenticado
da própria execução. A execução já enfileirada permanece sujeita ao menor prazo
entre sua aprovação e a política avaliada na admissão.

## Pedido do pipeline

Faça `POST /api/v1/cicd/github` por HTTPS para a origem já aprovada. Use um
secret protegido para o job de `push`, com a mesma chave do host. O endpoint
recebe uma mensagem do job de Actions. O webhook nativo do GitHub tem outro
formato de assinatura.

O corpo JSON tem as cinco coordenadas da política, `action` igual a `dispatch`
ou `status`, `delivery` como UUID e `timestamp` como segundos Unix inteiros.
O exemplo usa o contexto padrão do Actions e `AEGIS_CI_HOST` como hostname
revisado do serviço HTTPS. A conexão TLS verifica o certificado e o exemplo
envia somente uma requisição, mesmo ao receber redirecionamento.

```python
import hmac
import json
import os
import time
from http.client import HTTPSConnection
from uuid import uuid4

coordinates = {
    "repository_id": int(os.environ["GITHUB_REPOSITORY_ID"]),
    "repository": os.environ["GITHUB_REPOSITORY"],
    "event": os.environ["GITHUB_EVENT_NAME"],
    "ref": os.environ["GITHUB_REF"],
    "commit": os.environ["GITHUB_SHA"],
}
payload = {
    **coordinates,
    "action": "dispatch",
    "delivery": str(uuid4()),
    "timestamp": int(time.time()),
}
body = json.dumps(payload).encode()
key = bytes.fromhex(os.environ["AEGIS_CI_HMAC_KEY"])
signature = "sha256=" + hmac.digest(key, b"aegis-github-ci/1\n" + body, "sha256").hex()
connection = HTTPSConnection(os.environ["AEGIS_CI_HOST"], timeout=5)
try:
    connection.request("POST", "/api/v1/cicd/github", body, {
        "Content-Type": "application/json",
        "X-Aegis-Signature": signature,
    })
    response = connection.getresponse()
    if response.status != 200:
        raise SystemExit(f"Solicitação ÆGIS recusada (HTTP {response.status}).")
    result = json.load(response)
finally:
    connection.close()
```

Envie `body` sem reserializar e use o cabeçalho `X-Aegis-Signature` com
`signature`. O limite é de 4 KiB por mensagem e 30 pedidos autenticados por
minuto por repositório. A assinatura cobre ação, coordenadas, data e UUID.
O servidor aceita 300 segundos de atraso e 30 segundos de tolerância para
adiantamento. Dentro da janela, a repetição de um despacho vinculado devolve
a mesma execução, inclusive se a primeira resposta se perder.

Para acompanhar a execução, envie `status` assinado com a hora atual. A resposta
inclui commit, run, estado, `mode=demo` e `synthetic=true`. Quando a execução
termina, inclui conclusão, caminho do relatório e hash de integridade do JSON.
O relatório completo continua acessível a membros do workspace com sessão
válida. A auditoria registra as coordenadas, a entrega aceita, o responsável,
a aprovação e o escopo junto à admissão na fila.

## Check Run

O comando de prévia roda no host com a mesma política e acesso ao workspace.
Ele calcula os dados da publicação a partir do resultado terminal já vinculado.

```sh
.venv/bin/python -m aegis.github_check plan
```

Após aprovação explícita do hash retornado, o comando `publish` pede pelo
terminal um token de instalação GitHub App com `Checks: write`, restrito ao
repositório aprovado. O token é tratado como uma credencial opaca. O comando
revalida o plano e exige que a listagem da instalação
contenha somente o ID e o nome aprovados. Em seguida, registra uma intenção
durável e envia um único Check Run à API oficial. O check contém o SHA,
o ID da execução, a conclusão e a indicação de simulação. O relatório, o seu
hash e a telemetria ficam no ÆGIS.

```sh
.venv/bin/python -m aegis.github_check publish --authorized-sha256 <hash-aprovado>
```

Uma execução concluída com todos os testes concluídos e `DETECTED` gera
`success`. `OBSERVED_NOT_ALERTED` e falhas de execução ou cleanup geram
`failure`. Dados inconclusivos, sem telemetria ou sem testes elegíveis geram
`action_required`. Cancelamento e timeout usam as conclusões correspondentes.

Em caso de resposta ambígua, consulte no GitHub o Check Run do commit pelo
`external_id` da execução e compare os eventos `github_ci.check_intent` e
`github_ci.check_published` antes de qualquer nova ação. O registro de intenção
impede repetição automática mesmo após reinício.

[Contrato oficial do GitHub Checks API](https://docs.github.com/en/rest/checks/runs#create-a-check-run)
[Repositórios acessíveis à instalação GitHub App](https://docs.github.com/en/rest/apps/installations#list-repositories-accessible-to-the-app-installation)
