# Ambiente de desenvolvimento

Use Python 3.13, Node 24 e Docker com Compose. O Vite usa `127.0.0.1:18780`
e encaminha `/api` para o FastAPI em `127.0.0.1:18781`. Se o Demo estiver
no ar, `make dev-web` falha com `Port 18780 is already in use`.

## Iniciar com banco de desenvolvimento

1. Rode `docker compose ls --all` para identificar o Demo, se houver. Pare-o com
   `docker compose stop` no checkout original, usando os mesmos arquivos
   Compose da listagem. Isso libera as portas publicadas e mantém o volume.
2. Use um checkout separado, com `.env` próprio. Rode `make setup` ou
   `make PYTHON=/caminho/python3.13 setup` se o Python 3.13 estiver fora do PATH.
3. Inicie PostgreSQL e Redis no projeto `aegis-dev`. Com o nome padrão,
   `make infra` pode reaproveitar o banco do Demo mesmo em outro checkout.

   ```bash
   COMPOSE_PROJECT_NAME=aegis-dev make infra
   docker compose -p aegis-dev -f docker-compose.yml -f infra/compose.dev.yml ps
   ```

   Confirme que os dois serviços estão saudáveis e que usam as portas
   `18782` e `18783`. Só então rode a migração e o seed. Use o bootstrap na
   primeira sessão para criar a conta administrativa.

   ```bash
   make migrate
   .venv/bin/python -m aegis.cli seed
   .venv/bin/python -m aegis.cli bootstrap
   ```
4. Rode `make dev-api`, `make dev-worker` e `make dev-web` em terminais
   separados no checkout de desenvolvimento. Abra
   **http://localhost:18780** e confira o proxy com
   `curl -fsS http://localhost:18780/api/v1/health/ready`.

Use o endereço exato de `PUBLIC_ORIGIN` no navegador, incluindo esquema, host
e porta. O `.env` gerado usa `http://localhost:18780` e
`SECURE_COOKIES=false` para HTTP local.

Para voltar ao Demo, encerre os três processos de desenvolvimento e pare
PostgreSQL e Redis de desenvolvimento.

```bash
docker compose -p aegis-dev -f docker-compose.yml -f infra/compose.dev.yml stop db redis
```

Depois, retome os contêineres do [Demo existente](../operations/deployment.md#demo-local-existente).

Locks Python são específicos a CPython 3.13/Linux x86_64, com hashes de wheels. Para outra plataforma, revise `python scripts/lock_dependencies.py` e `--dev`, execute testes e atualize o ADR. Não remova verificação de hashes para contornar incompatibilidades sem uma resolução revisada. Node usa `npm ci` e lock de integridade.

O gerador exige Linux e cria `.env` com modo0600. Não copie `.env.example` para
esse arquivo: valores vazios/exemplos são recusados, assim como links, arquivos
compartilhados, permissões públicas e escrita concorrente. Uma configuração válida
é preservada byte a byte; somente a configuração histórica sem APP_DB_PASSWORD
recebe esse segredo independente. Se houver erro, corrija o arquivo local após
revisão; não apague segredos existentes para tentar reinstalar o banco.
