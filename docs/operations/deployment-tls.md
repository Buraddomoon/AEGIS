# Perfil TLS em loopback e operação do destino

Em 10/11/2026, o inventário da [#41](https://github.com/Buraddomoon/AEGIS/issues/41)
registrava apenas o Compose HTTP local. O overlay [compose.tls.yml](../../infra/compose.tls.yml)
acrescenta um proxy NGINX para o Demo em `https://aegis.localhost:18784`.
Use Docker Engine 28 ou posterior pela correção de isolamento de portas
publicadas em loopback. Verifique se o Compose aceita `!reset`.
[Portas no Docker](https://docs.docker.com/engine/network/port-publishing/)
e [merge no Compose](https://docs.docker.com/reference/compose-file/merge/).

O proxy liga apenas `127.0.0.1:18784` no host. O overlay retira a publicação
direta da API e desliga a configuração Wazuh. Banco e Redis ficam no backend
interno. O proxy só participa da rede de ingresso. Runner e SIEM ficam fora
do projeto. Cada runtime usa suas credenciais próprias, sem socket Docker.
O trecho entre proxy e API usa HTTP na rede de ingresso. A rede Compose e o
host integram a fronteira de confiança.

O [NGINX](../../infra/nginx-tls.conf) valida SNI e autoridade, aceita TLS 1.2/1.3
e usa HSTS no hostname exclusivo do ensaio. Descarta `Forwarded`,
`X-Forwarded-*` usuais e `X-Real-IP`. Uvicorn ignora cabeçalhos de proxy.
Assim, o limite de login por IP da API é compartilhado pelo proxy, e o limite
por conta continua vigente. A origem exata e o CSRF são verificados pela API
e os cookies de sessão e CSRF têm `Secure` e `SameSite=Strict`. O proxy limita
o corpo a 256 KiB e mantém limites de conexão e tempo. Seu healthcheck interno
verifica a prontidão da API, que depende de PostgreSQL e Redis. Use uma
sonda HTTPS com CA e hostname verificados para validar também a borda.

## Ensaio com Demo descartável

No checkout confiável, escolha um projeto Compose novo, um diretório privado
em `.local` e uma tag local de imagem exclusiva. Confirme que a porta 18784
está livre e que não existem contêineres, redes ou volumes com o nome do
projeto. Use um certificado local com SAN `DNS:aegis.localhost`. Restrinja a
chave a modo 0600 e ao UID/GID não privilegiado que executará o proxy.
Confie no certificado ou em sua CA somente no cliente do ensaio. O nome deve
resolver para `127.0.0.1` e, para curl, pode ser fixado com `--resolve`.

Gere os segredos com o inicializador existente e use uma tag exclusiva para
`migrate`, `api` e `worker`. O exemplo usa o UID/GID não privilegiado do
operador e um certificado descartável. Disponibilize as imagens PostgreSQL,
Redis e NGINX revisadas localmente antes de iniciar. Revise a seção `ports`
renderizada em memória, pois a saída completa de `config` contém segredos.
Execute o roteiro em um Bash dedicado e use somente os três arquivos Compose
do exemplo.

```bash
set -euo pipefail
umask 077
mkdir -p .local
private_dir=$(mktemp -d "$PWD/.local/aegis-tls-XXXXXXXX")
project=$(basename "$private_dir" | tr '[:upper:]' '[:lower:]')
assay_image="aegis-tls-local:$project"
repo_root=$PWD
test "$(id -u)" -ne 0 || exit 1
(cd "$private_dir" && python3 "$repo_root/scripts/init_env.py")
ca_cert="$private_dir/cert.pem"
openssl req -x509 -newkey rsa:2048 -noenc -days 2 \
  -subj /CN=aegis.localhost -addext subjectAltName=DNS:aegis.localhost \
  -out "$ca_cert" -keyout "$private_dir/key.pem"
printf 'AEGIS_TLS_UID=%s\nAEGIS_TLS_GID=%s\nAEGIS_TLS_CERT="%s"\nAEGIS_TLS_KEY="%s"\n' \
  "$(id -u)" "$(id -g)" "$ca_cert" "$private_dir/key.pem" >> "$private_dir/.env"
image_override="$private_dir/images.yml"
cat > "$image_override" <<YAML
services:
  migrate:
    image: $assay_image
  api:
    image: $assay_image
  worker:
    image: $assay_image
YAML
docker build -t "$assay_image" .
compose=(docker compose --env-file "$private_dir/.env" -p "$project"
  -f docker-compose.yml -f infra/compose.tls.yml -f "$image_override")
"${compose[@]}" config --quiet
"${compose[@]}" up -d --pull never --wait db redis
"${compose[@]}" run --rm --no-deps --pull never migrate
"${compose[@]}" up -d --no-build --pull never --no-deps --wait api worker
"${compose[@]}" run --rm --no-deps --pull never --entrypoint nginx proxy \
  -t -c /etc/nginx/aegis.conf
"${compose[@]}" up -d --no-build --pull never --no-deps --wait proxy
curl --fail --noproxy '*' --cacert "$ca_cert" \
  --resolve aegis.localhost:18784:127.0.0.1 \
  https://aegis.localhost:18784/api/v1/health/ready
"${compose[@]}" run --rm --no-deps --pull never migrate python -m aegis.cli bootstrap
```

Use uma conta exclusiva do ensaio e uma campanha Demo sintética. Confirme
login, logout, cookie de sessão HttpOnly, origem recusada, mutação sem CSRF
recusada, status do worker e resultado da campanha. Confira os limites com
`docker stats --no-stream` somente para os IDs próprios. Registre fase, memória,
CPU, PIDs, carga, versão e recursos do host. Recolha metadados e códigos
sanitizados, sem exportar cert/chave, segredos, logs brutos ou dumps. Os limites
atuais de Compose são tetos de contêiner e as amostras do Demo descrevem
somente a carga observada.

## Atualização e rollback

1. Registre imagem efetiva da API e do worker, configuração, serviços, revisão
   Alembic e banco de dados do destino. Preserve as imagens atuais com tags
   locais exclusivas e compare os IDs antes de construir a candidata em outra
   tag. Registre os digests da candidata, do PostgreSQL, do Redis e do proxy.
2. Abra a janela de manutenção aprovada. Suspenda novas operações e agendamentos,
   confirme fila, leases e limpeza, e pare a entrada, o worker e a API em ordem.
   Use o [procedimento de backup](backup-recovery.md) somente onde suas guardas
   de projeto e schema forem atendidas. Para outro destino, aprove um
   procedimento de backup compatível com seu projeto e papel administrativo.
   Verifique o dump em clone novo isolado, com a imagem PostgreSQL do manifesto,
   inventário equivalente e imagem de aplicação compatível com a revisão.
   Registre separadamente os papéis e grants de que o serviço depende e valide
   as permissões no ambiente restaurado antes de autorizar seu uso.
3. Revise a migração e a reversibilidade antes de aplicar. Execute a migração
   explicitamente no destino autorizado e confira a revisão e os grants.
   Use `--no-deps` e `--no-build` ao recriar API/worker/proxy com as imagens
   previstas. A decisão de reabrir a entrada depende de prontidão via TLS,
   heartbeat do worker, login/CSRF, histórico e conectores no estado esperado.
4. Se a revisão do banco continuar compatível, pare a candidata, reaplique a
   configuração e as referências preservadas e verifique IDs, prontidão,
   heartbeat e inventário. Se a revisão tiver mudado e for incompatível,
   mantenha a entrada fechada. Restaure a cópia verificada em quarentena com a
   imagem de retorno e compare histórico e permissões. A troca de banco exige
   decisão explícita sobre as escritas após o backup e autorização de cutover.
5. No ensaio, confira os nomes e labels exclusivos e encerre apenas o projeto
   descartável criado para a execução. Confirme a remoção de seus contêineres,
   redes e volumes. No destino, preserve os volumes, o backup e as referências
   de retorno segundo a retenção aprovada.

## Decisões do destino

Antes de uma instalação externa, registre o destino e o responsável por host,
proxy e certificados, segredos, serviço, banco/restauração e decisão de
rollback. Revise as rotas/firewall, domínio e origem, autoridade emissora,
renovação, limites e saúde a partir da rede autorizada. Defina retenção e
monitoramento, valide a capacidade com carga e disco representativos e combine
janela, aprovações e tratamento de dados. Mantenha verificação de CA/SNI para
conexões TLS. A configuração de destino precisa de revisão própria e de
autorização específica antes de publicação ou cutover.

O [registro de verificação](../evidence/tls-deployment-2026-12-02/README.md)
documenta a primeira verificação em loopback. O
[aceite em VM privada](../evidence/tls-deployment-2026-12-02/VM-148.md)
registra o destino aprovado para a #148, as medições de recursos, a verificação
de backup e rollback e o encerramento da VM.
