# Runner Windows de efeito único

O [desenho da #128](../security/windows-lab-design.md) define as fronteiras do
lab. O runner Windows usa uma VM dedicada Standard Core x64, build `26100` e
revisão fixada, com rede privada e instalação revisada. Em um ensaio KVM, o
forward fica vinculado a `127.0.0.1:18443` no controlador e à porta `8443` da
interface privada do convidado. O runner exige mTLS e o pin do certificado do
worker. O cliente valida cadeia, SAN e pin do certificado do runner.

Compile `labs/windows/marker.c` como `aegis-marker.exe` x64 e instale em
`C:\Program Files\AEGIS`. O mantenedor da VM fixa e revisa o SHA-256 do binário.
Prepare diretórios NTFS exclusivos `C:\ProgramData\AEGIS\markers` e
`C:\ProgramData\AEGIS\state`. A conta do runner tem escrita apenas nos
diretórios de trabalho e estado. O provisionamento protege binário,
configuração, chaves, ACLs e ancestrais contra escrita por outras contas
sem autorização. Use os pacotes de `labs/windows/requirements.lock` com
CPython 3.13 x64, instalação sem acesso externo durante o ensaio.

O ponto de entrada é `python -m aegis.lab_runner.windows_server CONFIG`, com
JSON local protegido. A configuração contém `identity` com runner/lab/ativo,
build completa, UUID da instância e hash do binário, `allowed_until` em UTC,
arquivos `server_cert`, `server_key`, `client_ca` e o pin `worker_sha256`.
Também fixa `computer` e `executor_sid` para a fonte de eventos. O observador
`labs/windows/observe.ps1` usa outra identidade, somente leitura no canal
`Security` e escrita em `C:\ProgramData\AEGIS\observations`. Dê ao runner
somente leitura nessa pasta. Provisione a auditoria `File System` e a SACL de
`WriteData` para o SID executor na pasta de marcadores da VM própria.
O preflight consulta a identidade pelo vínculo aprovado. O primeiro preparo
vincula o diário a um UUID de job. A preparação não cria marcador. O start
consome o fence antes de lançar o binário no Job Object, por até cinco segundos.
Para isolar artefatos, o arquivo `<marcador>.txt` fica sob `markers\<UUID do
job sem hífens>`. A propriedade do diretório é registrada no diário antes
de liberar o processo. Cleanup exige prova de término e identidade do objeto.

Após crash ou RPC ambígua, consulte job, hash da spec e geração no runner
original. Preserve o diário, o dispatch e o material de confiança. Confirme a
limpeza no mesmo vínculo. Sob mudança do vínculo, arquivo inesperado ou prova
incompleta, preserve a reserva e mantenha a VM isolada para revisão.

No controlador, `WINDOWS_RUNNER_CONFIG` aponta para um JSON host-only que
fixa `connection`, `name`, `owner`, `isolation`, `allowed_until`, `computer` e
`executor_sid`. A conexão contém URL revisada, IDs, identidade esperada completa,
CA do servidor, certificado/chave do worker e `server_sha256`. O administrador
lê o vínculo em `/api/v1/labs/windows/connection`, confirma o hash no cadastro
`/api/v1/labs/windows/register`, verifica mTLS e autoriza a VM. A definição
`windows-file-marker-v1` exige a migração explícita `f81ed9436c20` e o seed
host-only com o perfil Windows habilitado. O operador
solicita a campanha e um administrador distinto aprova o escopo. O worker usa
o fluxo normal de fila, dispatch e recuperação. Escopos Windows não entram
nos recortes Linux. A auditoria 4663 fica registrada como telemetria nativa.
Com somente essa fonte, o resultado previsto é `INCONCLUSIVE`.

A [CI Windows](../../.github/workflows/windows-runner.yml) roda mediante dispatch
e usa diretórios temporários do próprio job. Compila o binário e verifica
marcador, Job Object e durabilidade. As fixtures Windows têm proveniência
separada do ensaio #130 e dos eventos defensivos da campanha.
