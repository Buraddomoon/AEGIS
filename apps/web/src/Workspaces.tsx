import { useState } from 'react'
import { Users } from 'lucide-react'
import {
  api,
  Badge,
  Empty,
  Failure,
  Loading,
  Modal,
  Panel,
  Submit,
  useAction,
  useData,
} from './lib'
import type { User } from './types'

export const LEGACY_WORKSPACE = '00000000-0000-0000-0000-000000000001'
export type Workspace = { id: string; name: string; role: User['role'] }

export function WorkspacePicker({
  choices,
  value,
  onChange,
}: {
  choices: Workspace[]
  value: string
  onChange: (id: string) => void
}) {
  return (
    <label className="workspace-picker">
      <span>Workspace</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {!value && (
          <option value="" disabled>
            Selecione
          </option>
        )}
        {choices.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  )
}

type Members = { items: User[]; more: boolean }
type Edit = { action: 'add' } | { action: 'role' | 'remove'; member: User }
const membersPath = '/workspace/members'

export function WorkspaceMembers({ workspace }: { workspace: Workspace }) {
  const [page, setPage] = useState(0)
  const members = useData<Members>(`${membersPath}?limit=25&offset=${page * 25}`)
  const [edit, setEdit] = useState<Edit | null>(null)
  return (
    <Panel
      title="Membros do workspace"
      subtitle={workspace.name}
      action={
        <button className="button" onClick={() => setEdit({ action: 'add' })}>
          <Users size={16} /> Adicionar membro
        </button>
      }
    >
      {members.error ? (
        <Failure error={members.error} />
      ) : members.isLoading ? (
        <Loading />
      ) : members.data?.items.length ? (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Usuário</th>
                <th>Papel no workspace</th>
                <th>Situação</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {members.data.items.map((member) => (
                <tr key={member.id}>
                  <td>{member.username}</td>
                  <td>
                    <Badge value={member.role} />
                  </td>
                  <td>{member.active ? 'Ativo' : 'Desativado'}</td>
                  <td className="workspace-member-actions">
                    <button className="button" onClick={() => setEdit({ action: 'role', member })}>
                      Alterar papel de {member.username}
                    </button>
                    <button
                      className="button"
                      onClick={() => setEdit({ action: 'remove', member })}
                    >
                      Remover {member.username}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty title="Nenhum membro nesta página">Adicione uma conta existente ao workspace.</Empty>
      )}
      {(page > 0 || members.data?.more) && (
        <div className="form-actions">
          <button className="button" disabled={!page} onClick={() => setPage(page - 1)}>
            Anterior
          </button>
          <button
            className="button"
            disabled={!members.data?.more}
            onClick={() => setPage(page + 1)}
          >
            Próxima
          </button>
        </div>
      )}
      {edit && <MemberEditor edit={edit} close={() => setEdit(null)} />}
    </Panel>
  )
}

function MemberEditor({ edit, close }: { edit: Edit; close: () => void }) {
  const [username, setUsername] = useState('')
  const [role, setRole] = useState(edit.action === 'add' ? 'viewer' : edit.member.role)
  const { busy, run } = useAction()
  const title =
    edit.action === 'add'
      ? 'Adicionar membro'
      : edit.action === 'role'
        ? `Alterar papel de ${edit.member.username}`
        : `Remover ${edit.member.username}`
  return (
    <Modal
      title={title}
      onClose={() => {
        if (!busy) close()
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void run(async () => {
            const path = edit.action === 'add' ? membersPath : `${membersPath}/${edit.member.id}`
            const method =
              edit.action === 'add' ? 'POST' : edit.action === 'role' ? 'PATCH' : 'DELETE'
            const body =
              edit.action === 'add'
                ? { username, role, confirm: true }
                : edit.action === 'role'
                  ? { role, confirm: true }
                  : { confirm: true }
            await api(path, { method, body: JSON.stringify(body) })
            close()
          }, 'Associação atualizada.')
        }}
      >
        {edit.action === 'add' && (
          <label>
            Usuário existente
            <input
              required
              minLength={3}
              maxLength={80}
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
          </label>
        )}
        {edit.action === 'remove' ? (
          <p>A conta perderá acesso aos dados e operações deste workspace.</p>
        ) : (
          <label>
            Papel no workspace
            <select value={role} onChange={(event) => setRole(event.target.value as User['role'])}>
              <option value="viewer">Visualizador</option>
              <option value="operator">Operador</option>
              <option value="administrator">Administrador</option>
            </select>
          </label>
        )}
        <div className="form-actions">
          <Submit busy={busy}>
            {edit.action === 'remove' ? 'Confirmar remoção' : 'Salvar membro'}
          </Submit>
        </div>
      </form>
    </Modal>
  )
}
