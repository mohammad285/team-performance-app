export type Role = 'copywriter' | 'designer' | 'strategist' | 'implementer'

export type TeamMember = {
  clickupUserId: string
  name: string
  role: Role
  pod: string  // Change this value to move someone between pods
}

// ── Pod tags ─────────────────────────────────────────────────────────────────
// Edit these names to rename a pod everywhere at once.
export const PODS = ['POD 1', 'POD 2', 'Flow Pod'] as const
export type Pod = (typeof PODS)[number] | 'All Pods'

// ── Team members ─────────────────────────────────────────────────────────────
// To move someone to a different pod, just change their pod value.
// Roles: copywriter | designer | strategist | implementer
export const TEAM_MEMBERS: TeamMember[] = [
  // — Strategists —
  { clickupUserId: '89357087',  name: 'Jeff',                    role: 'strategist',  pod: 'POD 1'     },
  { clickupUserId: '95308713',  name: 'Dayana García',           role: 'strategist',  pod: 'POD 2'     },
  { clickupUserId: '95355696',  name: 'Ariel Gatica',            role: 'strategist',  pod: 'Flow Pod'  },

  // — Designers —
  { clickupUserId: '89172069',  name: 'Chris Jam',               role: 'designer',    pod: 'POD 1'     },
  { clickupUserId: '49679812',  name: 'Lawrence Cadorna',        role: 'designer',    pod: 'POD 2'     },
  { clickupUserId: '95173517',  name: 'Mark Anthony',            role: 'designer',    pod: 'Flow Pod'  },
  { clickupUserId: '3725878',   name: 'Christian Jade Cuyno',    role: 'designer',    pod: 'Flow Pod'  },

  // — Copywriters —
  { clickupUserId: '89172063',  name: 'Aigars',                  role: 'copywriter',  pod: 'POD 1'     },
  { clickupUserId: '89260580',  name: 'Paul Christian',          role: 'copywriter',  pod: 'All Pods'  },

  // — Klaviyo Implementers —
  { clickupUserId: '37600715',  name: 'Hazel',                   role: 'implementer', pod: 'POD 1'     },
  { clickupUserId: '95143589',  name: 'Brian Russel Buentipo',   role: 'implementer', pod: 'POD 2'     },
  { clickupUserId: '61525545',  name: 'Mico Cortez',             role: 'implementer', pod: 'Flow Pod'  },
]

// ── Workflow statuses ─────────────────────────────────────────────────────────
export const STATUSES = {
  READY_TO_DESIGN: 'ready to design',
  DESIGN_APPROVAL: 'design approval',
  READY_FOR_CLIENT_APPROVAL: 'ready for client approval',
  DESIGN_REVISIONS: 'design revisions',
  IMPLEMENT: 'implement',
  READY_TO_SEND: 'ready to send',
  COMPLETE: 'complete',
} as const

// "Changed TO this status" → the role who just completed their work
export const STATUS_ATTRIBUTION: Record<string, Role> = {
  [STATUSES.READY_TO_DESIGN]: 'copywriter',
  [STATUSES.DESIGN_APPROVAL]: 'designer',
  [STATUSES.READY_FOR_CLIENT_APPROVAL]: 'strategist',
  [STATUSES.READY_TO_SEND]: 'implementer',
  [STATUSES.COMPLETE]: 'strategist',
}

// Current status → which role is responsible for moving it forward
export const STATUS_CURRENT_OWNER: Record<string, Role | null> = {
  'orders':                    'copywriter',
  'copy in progress':          'copywriter',
  'copy revision':             'copywriter',
  'ready to design':           'designer',
  'design in progress':        'designer',
  'design revision':           'designer',
  'design approval':           'strategist',
  'quality check':             'strategist',
  'qc':                        'strategist',
  'wait for client approval':  null,
  'implement':                 'implementer',
  'complete':                  null,
}

// SLA in hours per status (how long the responsible role has before it's overdue)
export const STATUS_SLA_HOURS: Record<string, number> = {
  'orders':             48,
  'copy in progress':   48,
  'copy revision':      24,
  'ready to design':    72,
  'design in progress': 72,
  'design revision':    48,
  'design approval':    24,
  'quality check':      24,
  'qc':                 24,
  'implement':          48,
}

// ── SLA thresholds (hours) ────────────────────────────────────────────────────
// Tasks exceeding these are flagged red/amber in the dashboard.
export const SLA_HOURS: Record<string, number> = {
  copywriter:       48,
  designer:         72,
  strategist_review: 24,
  implementer:      48,
  complete:         24,
  overall:          336,  // 14 days end-to-end
}

export function getMemberById(userId: string): TeamMember | undefined {
  return TEAM_MEMBERS.find(m => m.clickupUserId === String(userId))
}

export function normalizeStatus(s: string): string {
  return s.toLowerCase().trim()
}
