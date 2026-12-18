import type { User } from './types'

export const LEGACY_WORKSPACE = '00000000-0000-0000-0000-000000000001'
export type Workspace = { id: string; role: User['role'] }
