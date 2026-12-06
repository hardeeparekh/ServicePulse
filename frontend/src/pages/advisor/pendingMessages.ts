import type { AdvisorMessage, AdvisorRoView } from '../../api/types'

/** SMS drafts still waiting on the advisor (draft or held), newest first. */
export function pendingMessages(ro: AdvisorRoView): AdvisorMessage[] {
  return ro.messages
    .filter((m) => m.status === 'draft' || m.status === 'held')
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
}
