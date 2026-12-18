# Implantação local e preparação operacional

`make up` gera `.env` se ausente e executa Compose com build, migração, seed e configuração do papel runtime. `make bootstrap` solicita uma conta administrativa local. Porta pública padrão apenas `127.0.0.1:18780`; PostgreSQL/Redis ficam na rede backend interna. API usa rede ingress para publicação. Override de desenvolvimento adiciona portas loopback de banco/Redis e uma rede de desenvolvimento; ele não deve ser utilizado numa implantação externa.

Runtime é usuário UID 10001, filesystem read-only, /tmp temporário, cap_drop ALL e no-new-privileges. Não há montagem do socket Docker nem volumes do host na aplicação. Banco tem volume próprio. API/worker recebem credencial SQL runtime, distinta da credencial de migração; tabela de auditoria/evidências/versões tem privilégios append-only.

`PUBLIC_ORIGIN` usa a origem que o navegador envia, com esquema, host e porta não padrão, sem barra final. A aplicação recusa origens com curingas e combinações HTTP/HTTPS incompatíveis com `SECURE_COOKIES`. CORS segue fechado. O [perfil TLS em loopback](deployment-tls.md) serve o Demo por HTTPS e inclui o roteiro de atualização e rollback.

Health: `/api/v1/health/live` informa processo; `/api/v1/health/ready` verifica PostgreSQL/Redis. Estado de worker usa heartbeat Redis; jobs permanecem no PostgreSQL. `docker compose logs --tail=100 api worker` traz IDs de requests e erros locais, sem bodies/tokens. Observar disco, estado CLEANUP_FAILED e reservas pendentes.

## Demo local existente

Se `http://localhost:18780/api/v1/health/ready` retornar `"status":"ready"`,
o Demo já está disponível com a imagem e o banco atuais. Os comandos abaixo
mostram quem ocupa a porta e quais arquivos Compose a instalação usa.

```bash
docker compose ls --all
docker ps --filter publish=18780
ss -ltnp 'sport = :18780'
```

O Compose padrão e o Vite usam a mesma porta. Rodar `make up` em outro
checkout também pode reutilizar o projeto `aegis` e seu banco, pois o nome
está definido no Compose. Para editar o frontend com um banco separado, siga
o [guia de desenvolvimento](../development/setup.md#iniciar-com-banco-de-desenvolvimento).

Para retomar uma instalação parada, rode os comandos abaixo no checkout
original, com os mesmos arquivos Compose da listagem. Se usou um override,
repita os `-f` nos comandos do Compose. Confirme com `docker compose ps --all`
que os contêineres de `db`, `redis`, `api` e `worker` existem. Inicie a API e
o worker pelos IDs para evitar que o Compose volte a executar a migração
como dependência.

```bash
docker compose start --wait db redis
docker start "$(docker compose ps --all --quiet api)" "$(docker compose ps --all --quiet worker)"
curl -fsS --retry 10 --retry-connrefused --retry-delay 2 --max-time 5 \
  http://localhost:18780/api/v1/health/ready
```

Se a partida falhar, veja o estado e os logs dos serviços no mesmo checkout.

```bash
docker compose ps --all
docker compose logs --tail=100 migrate api worker
```

O frontend do Demo vem da imagem construída no checkout. Atualizar os
arquivos do Git ou retomar os contêineres mantém o visual que já estava na
imagem. Para ver o visual novo nesse Demo, planeje o rebuild e a
recriação dos contêineres. `make up` também roda migrações no banco existente.
Antes de atualizar, revise o backup, a compatibilidade do schema e o
[procedimento de atualização e rollback](deployment-tls.md#atualização-e-rollback).

## Imagens e operação

Locks Python possuem hashes; imagem frontend usa npm ci. Tags de imagens recebem patches da linha 17/8/3.13/24 no build; registrar digests no processo de release antes de uso além do Demo. Não existem benchmarks ou garantia de alta disponibilidade. Não habilitamos infraestrutura paga, Wazuh completo ou publicação pública.

Antes de reutilizar a tag de build, identificar a imagem efetivamente usada pela
API e criar uma **tag local dedicada e exclusiva** para preservá-la; conferir que
essa referência resolve para o mesmo ID. Anotar um ID em arquivo não garante que
a imagem continuará consultável depois de retag/recriação do container. Não
sobrescrever referências anteriores nem remover imagens/volumes para atualizar.
Após o deploy, reconferir a referência de retorno e os serviços que deveriam
permanecer intactos. Uma reconstrução de um commit anterior é uma nova imagem:
registrar commit/locks/ID e validação, sem afirmar identidade binária com a antiga.

Linux opt-in: seguir [escopo e instalação](../../labs/linux/README.md), usando o overlay separado com API 18785 e banco próprio. Apenas API/worker desse projeto recebem configuração/certificado cliente, sem chaves de CA. Wazuh é explicitamente vazio no overlay de ensaio. make up padrão não inicia runner nem monta chaves Linux. Não confundir autorização de ensaio anterior com autorização permanente.


Backup e ensaio de recuperação: [procedimento operacional](backup-recovery.md).
A recuperação em outro ambiente tem [inventário e gates próprios da #29](operational-demo-recovery.md).
O ensaio autorizado entre duas VMs novas comprovou boot compatível, transição
e cutover interno sintético; foi encerrado. Não promove serviço permanente
nem autoriza recuperação do Demo humano ou novo ensaio.
A ferramenta host-only precisa do acesso administrativo loopback de desenvolvimento;
ela nunca é exposta à API e não publica portas no clone. Não usar um dump para
iniciar workers sem revisar jobs/agendamentos e efeitos externos do snapshot.
`make recovery-app-build` e `make verify-recovered-app BACKUP_ID=...` ensaiam
apenas API em quarentena numa imagem separada, sem reiniciar o Demo em uso.
Modo recovery mantém503 nas operações normais e não libera jobs/sessões do dump.
`make reconcile-demo-backup BACKUP_ID=...` aplica um plano fixo só num clone novo,
invalida acessos/autorizações restaurados e verifica novamente a API em recovery.
Não faz deploy, reativação de conta/lab ou retomada de worker no banco em uso.
`make verify-recovered-cycle BACKUP_ID=...` verifica o ciclo seguinte com conta,
lab e aprovação novos e API/worker/Redis somente no clone offline. Não publica
portas, muda o Demo ativo ou autoriza operações reais Linux/Wazuh.
