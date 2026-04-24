'use client'

import React, { useState, useEffect, useMemo, useRef } from 'react'
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Legend, CartesianGrid,
} from 'recharts'

// ── Inline types (avoid server-only imports) ─────────────────────────────────

type Role = 'copywriter' | 'designer' | 'strategist' | 'implementer'

type AssigneeInfo = {
  id: string
  name: string
  role: Role | null
}

type CampaignRow = {
  taskId: string
  taskName: string
  taskUrl: string
  client: string
  currentStatus: string
  assignees: AssigneeInfo[]
  activeOwnerId: string | null
  activeOwnerName: string | null
  dateCreatedMs: number
  dateUpdatedMs: number
  dateDoneMs: number | null
  hoursSinceUpdate: number
  overallHours: number | null
  flags: string[]
}

type MemberMetric = {
  memberId: string
  name: string
  role: Role
  pod: string
  activeTasks: number
  stuckTasks: number
  frozenTasks: number
  completedTasks: number
  avgHoursSinceUpdate: number
}

type TeamPerfResponse = {
  members: MemberMetric[]
  campaigns: CampaignRow[]
  generatedAt: string
  fromCache: boolean
}

// ── Constants ────────────────────────────────────────────────────────────────

const PODS = ['POD 1', 'POD 2', 'Flow Pod'] as const

const POD_COLORS: Record<string, string> = {
  'POD 1':    'bg-blue-100 text-blue-700 border-blue-200',
  'POD 2':    'bg-emerald-100 text-emerald-700 border-emerald-200',
  'Flow Pod': 'bg-orange-100 text-orange-700 border-orange-200',
  'All Pods': 'bg-gray-100 text-gray-600 border-gray-200',
}

const ROLE_COLORS: Record<Role, string> = {
  copywriter:  'bg-blue-100 text-blue-700',
  designer:    'bg-purple-100 text-purple-700',
  strategist:  'bg-green-100 text-green-700',
  implementer: 'bg-orange-100 text-orange-700',
}

const ROLES: Role[] = ['copywriter', 'designer', 'strategist', 'implementer']

const STATUS_ORDER: Record<string, number> = {
  'orders': 0,
  'copy in progress': 1,
  'copy revision': 2,
  'ready to design': 3,
  'design in progress': 4,
  'design revision': 5,
  'design approval': 6,
  'quality check': 7,
  'wait for client approval': 8,
  'implement': 9,
  'complete': 10,
}

const ALL_STATUSES = [
  'orders',
  'copy in progress',
  'copy revision',
  'ready to design',
  'design in progress',
  'design revision',
  'design approval',
  'quality check',
  'wait for client approval',
  'implement',
  'complete',
] as const

function fmt(h: number) {
  if (h < 24) return `${Math.round(h)}h`
  const d = Math.floor(h / 24)
  const rem = Math.round(h % 24)
  return rem > 0 ? `${d}d ${rem}h` : `${d}d`
}

function defaultDateFrom() {
  return new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10)
}
function defaultDateTo() {
  return new Date().toISOString().slice(0, 10)
}

type ChatMessage = {
  role: 'user' | 'ai'
  text: string
}

// ── Markdown renderer ─────────────────────────────────────────────────────────

function MarkdownMessage({ text }: { text: string }) {
  const paragraphs = text.split(/\n{2,}/)
  return (
    <div className="space-y-2">
      {paragraphs.map((para, pi) => {
        const lines = para.split('\n')
        const isList = lines.every(l => l.trim().startsWith('- ') || l.trim() === '')
        if (isList) {
          return (
            <ul key={pi} className="space-y-1 pl-1">
              {lines.filter(l => l.trim().startsWith('- ')).map((l, li) => (
                <li key={li} className="flex gap-1.5">
                  <span className="text-gray-400 mt-0.5 shrink-0">•</span>
                  <span>{renderInline(l.slice(l.indexOf('- ') + 2))}</span>
                </li>
              ))}
            </ul>
          )
        }
        return (
          <p key={pi}>
            {lines.map((line, li) => (
              <span key={li}>
                {renderInline(line)}
                {li < lines.length - 1 && <br />}
              </span>
            ))}
          </p>
        )
      })}
    </div>
  )
}

function renderInline(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = []
  const regex = /\*\*(.+?)\*\*/g
  let last = 0, match
  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) parts.push(text.slice(last, match.index))
    parts.push(<strong key={match.index} className="font-semibold text-gray-900">{match[1]}</strong>)
    last = match.index + match[0].length
  }
  if (last < text.length) parts.push(text.slice(last))
  return parts
}

// ── Multi-select dropdown ─────────────────────────────────────────────────────

function MultiSelect<T extends string>({
  label,
  options,
  selected,
  onToggle,
  onClear,
  getLabel,
}: {
  label: string
  options: T[]
  selected: T[]
  onToggle: (v: T) => void
  onClear: () => void
  getLabel?: (v: T) => string
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const displayLabel = selected.length === 0
    ? 'All'
    : selected.length === 1
    ? (getLabel ? getLabel(selected[0]) : selected[0])
    : `${selected.length} selected`

  const isActive = selected.length > 0

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(o => !o)}
        className={`flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border transition-colors ${
          isActive
            ? 'bg-gray-800 text-white border-gray-800'
            : 'bg-white text-gray-700 border-gray-300 hover:border-gray-400'
        }`}
      >
        {label}: {displayLabel}
        <span className="opacity-60">{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div className="absolute top-full mt-1 left-0 bg-white border border-gray-200 rounded-xl shadow-lg p-2 z-40 min-w-[180px] max-h-72 overflow-y-auto">
          <button
            onClick={onClear}
            className={`w-full text-left px-3 py-1.5 text-xs rounded-lg transition-colors mb-1 ${
              selected.length === 0 ? 'bg-gray-800 text-white' : 'hover:bg-gray-100 text-gray-700'
            }`}
          >
            All
          </button>
          <div className="border-t border-gray-100 pt-1 space-y-0.5">
            {options.map(opt => {
              const checked = selected.includes(opt)
              return (
                <label
                  key={opt}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs rounded-lg cursor-pointer transition-colors ${
                    checked ? 'bg-gray-100 text-gray-900 font-medium' : 'hover:bg-gray-50 text-gray-700'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggle(opt)}
                    className="rounded accent-gray-800 w-3 h-3"
                  />
                  {getLabel ? getLabel(opt) : opt}
                </label>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

// ── Component ────────────────────────────────────────────────────────────────

export default function TeamPerformancePage() {
  const [dateFrom, setDateFrom] = useState(defaultDateFrom)
  const [dateTo, setDateTo] = useState(defaultDateTo)
  const [data, setData] = useState<TeamPerfResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Multi-select filters (empty = All)
  const [activePods, setActivePods] = useState<string[]>([])
  const [activeRoles, setActiveRoles] = useState<Role[]>([])
  const [activeStatuses, setActiveStatuses] = useState<string[]>([])
  const [activeMembers, setActiveMembers] = useState<string[]>([])

  const [sortCol, setSortCol] = useState<'hoursSinceUpdate' | 'overallHours' | 'client' | 'currentStatus'>('hoursSinceUpdate')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')
  const [showOnlyStuck, setShowOnlyStuck] = useState(false)

  const [chatOpen, setChatOpen] = useState(false)
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([])
  const [chatInput, setChatInput] = useState('')
  const [chatLoading, setChatLoading] = useState(false)

  const [automationEnabled, setAutomationEnabled] = useState<boolean | null>(null)

  const [showSettings, setShowSettings] = useState(false)
  const [userMap, setUserMap] = useState<Record<string, string>>({})
  const [editingChannel, setEditingChannel] = useState<string | null>(null)
  const [editChannelId, setEditChannelId] = useState('')
  const [editUserId, setEditUserId] = useState('')
  const [userMapSaving, setUserMapSaving] = useState(false)

  useEffect(() => {
    fetch('/api/slack/toggle').then(r => r.json()).then(j => setAutomationEnabled(j.enabled))
  }, [])

  async function loadUserMap() {
    const res = await fetch('/api/slack/user-map')
    const map = await res.json()
    setUserMap(map)
  }

  function openSettings() {
    setShowSettings(true)
    loadUserMap()
  }

  async function saveMapping() {
    if (!editChannelId.trim() || !editUserId.trim()) return
    setUserMapSaving(true)
    await fetch('/api/slack/user-map', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channelId: editChannelId.trim(), userId: editUserId.trim() }),
    })
    await loadUserMap()
    setEditingChannel(null)
    setEditChannelId('')
    setEditUserId('')
    setUserMapSaving(false)
  }

  async function deleteMapping(channelId: string) {
    await fetch('/api/slack/user-map', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channelId }),
    })
    await loadUserMap()
  }

  function startEdit(channelId: string, userId: string) {
    setEditingChannel(channelId)
    setEditChannelId(channelId)
    setEditUserId(userId)
  }

  function startAdd() {
    setEditingChannel('__new__')
    setEditChannelId('')
    setEditUserId('')
  }

  async function toggleAutomation() {
    const next = !automationEnabled
    setAutomationEnabled(next)
    await fetch('/api/slack/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: next }),
    })
  }

  function togglePod(v: string) {
    setActivePods(prev => prev.includes(v) ? prev.filter(x => x !== v) : [...prev, v])
  }
  function toggleRole(v: Role) {
    setActiveRoles(prev => prev.includes(v) ? prev.filter(x => x !== v) : [...prev, v])
  }
  function toggleStatus(v: string) {
    setActiveStatuses(prev => prev.includes(v) ? prev.filter(x => x !== v) : [...prev, v])
  }
  function toggleMember(v: string) {
    setActiveMembers(prev => prev.includes(v) ? prev.filter(x => x !== v) : [...prev, v])
  }

  const hasActiveFilters = activePods.length > 0 || activeRoles.length > 0 || activeStatuses.length > 0 || activeMembers.length > 0

  async function load(refresh = false) {
    setLoading(true)
    setError(null)
    try {
      const url = `/api/team-performance?dateFrom=${dateFrom}&dateTo=${dateTo}${refresh ? '&refresh=1' : ''}`
      const res = await fetch(url)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      setData(await res.json())
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Unknown error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const filteredMembers = useMemo(() => {
    if (!data) return []
    return data.members.filter(m => {
      if (activePods.length > 0 && !activePods.includes(m.pod)) return false
      if (activeRoles.length > 0 && !activeRoles.includes(m.role)) return false
      if (activeMembers.length > 0 && !activeMembers.includes(m.memberId)) return false
      return true
    })
  }, [data, activePods, activeRoles, activeMembers])

  const memberIdSet = useMemo(() => new Set(filteredMembers.map(m => m.memberId)), [filteredMembers])

  const filteredCampaigns = useMemo(() => {
    if (!data) return []
    let rows = data.campaigns
    if (showOnlyStuck) rows = rows.filter(c => c.flags.includes('stuck_overdue'))
    if (activeStatuses.length > 0) rows = rows.filter(c => activeStatuses.includes(c.currentStatus))
    if (activeMembers.length > 0) rows = rows.filter(c => c.activeOwnerId != null && activeMembers.includes(c.activeOwnerId))
    if (activePods.length > 0 || activeRoles.length > 0) {
      rows = rows.filter(c => c.activeOwnerId != null && memberIdSet.has(c.activeOwnerId))
    }
    return [...rows].sort((a, b) => {
      let av: number | string = 0, bv: number | string = 0
      if (sortCol === 'hoursSinceUpdate') { av = a.hoursSinceUpdate; bv = b.hoursSinceUpdate }
      else if (sortCol === 'overallHours') { av = a.overallHours ?? -1; bv = b.overallHours ?? -1 }
      else if (sortCol === 'client') { av = a.client; bv = b.client }
      else if (sortCol === 'currentStatus') {
        av = STATUS_ORDER[a.currentStatus] ?? 99; bv = STATUS_ORDER[b.currentStatus] ?? 99
      }
      if (av < bv) return sortDir === 'asc' ? -1 : 1
      if (av > bv) return sortDir === 'asc' ? 1 : -1
      return 0
    })
  }, [data, activePods, activeRoles, activeStatuses, activeMembers, showOnlyStuck, sortCol, sortDir, memberIdSet])

  function toggleSort(col: typeof sortCol) {
    if (sortCol === col) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSortCol(col); setSortDir('desc') }
  }

  async function sendChatMessage() {
    if (!chatInput.trim() || !data || chatLoading) return
    const question = chatInput.trim()
    setChatInput('')
    setChatMessages(prev => [...prev, { role: 'user', text: question }])
    setChatLoading(true)
    try {
      const trimmedCampaigns = data.campaigns.map(c => ({
        taskName: c.taskName,
        client: c.client,
        currentStatus: c.currentStatus,
        activeOwnerName: c.activeOwnerName,
        hoursSinceUpdate: c.hoursSinceUpdate,
        flags: c.flags,
      }))
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, members: data.members, campaigns: trimmedCampaigns }),
      })
      const json = await res.json()
      const answer = json.answer ?? json.error ?? 'No response'
      setChatMessages(prev => [...prev, { role: 'ai', text: answer }])
    } catch {
      setChatMessages(prev => [...prev, { role: 'ai', text: 'Something went wrong. Please try again.' }])
    } finally {
      setChatLoading(false)
    }
  }

  const chartData = useMemo(() => {
    return filteredMembers.map(m => ({
      name: m.name.split(' ')[0],
      Active: m.activeTasks,
      Stuck: m.stuckTasks,
      Frozen: m.frozenTasks,
      Done: m.completedTasks,
    }))
  }, [filteredMembers])

  const roleSummary = useMemo((): Record<Role, { active: number; stuck: number; frozen: number; done: number }> => {
    const base: Record<Role, { active: number; stuck: number; frozen: number; done: number }> = {
      copywriter: { active: 0, stuck: 0, frozen: 0, done: 0 },
      designer: { active: 0, stuck: 0, frozen: 0, done: 0 },
      strategist: { active: 0, stuck: 0, frozen: 0, done: 0 },
      implementer: { active: 0, stuck: 0, frozen: 0, done: 0 },
    }
    if (!data) return base
    for (const m of filteredMembers) {
      base[m.role].active += m.activeTasks
      base[m.role].stuck += m.stuckTasks
      base[m.role].frozen += m.frozenTasks
      base[m.role].done += m.completedTasks
    }
    return base
  }, [filteredMembers])

  const memberOptions = useMemo(() =>
    data ? [...data.members].sort((a, b) => a.role.localeCompare(b.role) || a.name.localeCompare(b.name)) : [],
    [data],
  )

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-white border-b border-gray-200 px-4 py-3">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div>
              <h1 className="text-lg font-bold text-gray-900">Team Performance</h1>
              <p className="text-xs text-gray-500">Active tasks, stuck time, and throughput per team member</p>
            </div>
            {automationEnabled !== null && (
              <button
                onClick={toggleAutomation}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                  automationEnabled
                    ? 'bg-green-50 text-green-700 border-green-200 hover:bg-green-100'
                    : 'bg-gray-100 text-gray-500 border-gray-200 hover:bg-gray-200'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${automationEnabled ? 'bg-green-500' : 'bg-gray-400'}`} />
                Slack reminders {automationEnabled ? 'ON' : 'OFF'}
              </button>
            )}
            <button
              onClick={openSettings}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium text-gray-600 border-gray-200 bg-white hover:bg-gray-50 transition-colors"
            >
              ⚙ Settings
            </button>
          </div>
          <div className="flex items-center gap-2 text-xs text-gray-500">
            {data?.fromCache && (
              <span className="bg-amber-50 text-amber-700 px-2 py-0.5 rounded-full border border-amber-200">Cached</span>
            )}
            {data && <span>{data.campaigns.length} tasks</span>}
            <button
              onClick={() => load(true)}
              disabled={loading}
              className="px-3 py-1.5 bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition-colors font-medium disabled:opacity-50"
            >
              {loading ? 'Loading…' : 'Refresh'}
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 py-6 space-y-6">
        {/* Filter Bar */}
        <div className="bg-white rounded-xl border border-gray-200 p-3">
          <div className="flex flex-wrap gap-2 items-center">
            {/* Date range */}
            <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)}
              className="border border-gray-300 rounded-lg px-2 py-1.5 text-xs" />
            <span className="text-xs text-gray-400">→</span>
            <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)}
              className="border border-gray-300 rounded-lg px-2 py-1.5 text-xs" />
            <button onClick={() => load()} disabled={loading}
              className="px-3 py-1.5 bg-gray-800 text-white text-xs rounded-lg hover:bg-gray-700 transition-colors disabled:opacity-50">
              Apply
            </button>

            <div className="w-px h-5 bg-gray-200 mx-1" />

            <MultiSelect
              label="Pod"
              options={[...PODS]}
              selected={activePods}
              onToggle={togglePod}
              onClear={() => setActivePods([])}
            />

            <MultiSelect
              label="Role"
              options={ROLES}
              selected={activeRoles}
              onToggle={toggleRole}
              onClear={() => setActiveRoles([])}
            />

            <MultiSelect
              label="Status"
              options={[...ALL_STATUSES]}
              selected={activeStatuses}
              onToggle={toggleStatus}
              onClear={() => setActiveStatuses([])}
            />

            {data && (
              <MultiSelect
                label="Member"
                options={memberOptions.map(m => m.memberId)}
                selected={activeMembers}
                onToggle={toggleMember}
                onClear={() => setActiveMembers([])}
                getLabel={id => {
                  const m = memberOptions.find(x => x.memberId === id)
                  return m ? `${m.name.split(' ')[0]} (${m.role[0].toUpperCase()})` : id
                }}
              />
            )}

            {hasActiveFilters && (
              <button
                onClick={() => { setActivePods([]); setActiveRoles([]); setActiveStatuses([]); setActiveMembers([]) }}
                className="px-2.5 py-1.5 text-xs text-red-600 border border-red-200 rounded-lg hover:bg-red-50 transition-colors"
              >
                Clear all
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-red-700 text-sm">{error}</div>
        )}

        {loading && !data && (
          <div className="flex items-center justify-center h-48 text-gray-400 text-sm">Loading team data…</div>
        )}

        {data && (
          <>
            {/* Role Summary Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {ROLES.filter(role => activeRoles.length === 0 || activeRoles.includes(role)).map(role => {
                const s = roleSummary[role]
                return (
                  <div key={role} className="bg-white rounded-xl border border-gray-200 p-4">
                    <div className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium mb-3 ${ROLE_COLORS[role]}`}>
                      {role}
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between text-sm">
                        <span className="text-gray-500">Active</span>
                        <span className="font-semibold text-gray-900">{s.active}</span>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-gray-500">Stuck</span>
                        <span className={`font-semibold ${s.stuck > 0 ? 'text-red-600' : 'text-gray-900'}`}>{s.stuck}</span>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-gray-500">Frozen</span>
                        <span className={`font-semibold ${s.frozen > 0 ? 'text-blue-600' : 'text-gray-900'}`}>{s.frozen}</span>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-gray-500">Completed</span>
                        <span className="font-semibold text-gray-900">{s.done}</span>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Member Grid */}
            {filteredMembers.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {filteredMembers.map(m => (
                  <div key={m.memberId}
                    className={`bg-white rounded-xl border p-4 ${m.stuckTasks > 0 ? 'border-red-200' : 'border-gray-200'}`}>
                    <div className="flex items-start justify-between mb-2">
                      <p className="font-semibold text-gray-900 text-sm leading-tight">{m.name}</p>
                      {m.stuckTasks > 0 && (
                        <span className="text-xs bg-red-100 text-red-700 px-1.5 py-0.5 rounded-full whitespace-nowrap ml-1">
                          {m.stuckTasks} stuck
                        </span>
                      )}
                    </div>
                    <div className="flex gap-1.5 flex-wrap mb-3">
                      <span className={`text-xs px-2 py-0.5 rounded-full ${ROLE_COLORS[m.role]}`}>{m.role}</span>
                      <span className={`text-xs px-2 py-0.5 rounded-full border ${POD_COLORS[m.pod] ?? 'bg-gray-100 text-gray-600 border-gray-200'}`}>
                        {m.pod}
                      </span>
                    </div>
                    <div className="space-y-1 text-xs text-gray-600">
                      <div className="flex justify-between">
                        <span>Active</span>
                        <span className="font-medium text-gray-900">{m.activeTasks}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Frozen</span>
                        <span className={`font-medium ${m.frozenTasks > 0 ? 'text-blue-600' : 'text-gray-900'}`}>{m.frozenTasks}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Completed</span>
                        <span className="font-medium text-gray-900">{m.completedTasks}</span>
                      </div>
                      {m.activeTasks > 0 && (
                        <div className="flex justify-between">
                          <span>Avg wait</span>
                          <span className={`font-medium ${m.avgHoursSinceUpdate > 48 ? 'text-red-600' : 'text-gray-900'}`}>
                            {fmt(m.avgHoursSinceUpdate)}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Chart */}
            {filteredMembers.some(m => m.activeTasks > 0 || m.completedTasks > 0) && (
              <div className="bg-white rounded-xl border border-gray-200 p-4">
                <h2 className="text-sm font-semibold text-gray-700 mb-4">Workload by Team Member</h2>
                <div className="h-[280px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 0, right: 16, left: -8, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                      <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                      <Tooltip formatter={(v) => [`${v} tasks`]} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="Active" fill="#60a5fa" />
                      <Bar dataKey="Stuck" fill="#f87171" />
                      <Bar dataKey="Frozen" fill="#93c5fd" />
                      <Bar dataKey="Done" fill="#4ade80" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {/* Campaign Table */}
            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
                <h2 className="text-sm font-semibold text-gray-700">
                  Campaigns ({filteredCampaigns.length})
                </h2>
                <label className="flex items-center gap-2 text-xs text-gray-600 cursor-pointer">
                  <input type="checkbox" checked={showOnlyStuck} onChange={e => setShowOnlyStuck(e.target.checked)}
                    className="rounded" />
                  Stuck only
                </label>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-gray-50 text-gray-500 uppercase tracking-wide text-[11px]">
                      <th className="text-left px-4 py-2 font-medium">Campaign</th>
                      <th className="text-left px-4 py-2 font-medium cursor-pointer hover:text-gray-700 select-none"
                        onClick={() => toggleSort('client')}>
                        Client {sortCol === 'client' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                      </th>
                      <th className="text-left px-4 py-2 font-medium cursor-pointer hover:text-gray-700 select-none"
                        onClick={() => toggleSort('currentStatus')}>
                        Status {sortCol === 'currentStatus' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                      </th>
                      <th className="text-left px-4 py-2 font-medium">Active Owner</th>
                      <th className="text-left px-4 py-2 font-medium cursor-pointer hover:text-gray-700 select-none"
                        onClick={() => toggleSort('hoursSinceUpdate')}>
                        Time Waiting {sortCol === 'hoursSinceUpdate' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                      </th>
                      <th className="text-left px-4 py-2 font-medium cursor-pointer hover:text-gray-700 select-none"
                        onClick={() => toggleSort('overallHours')}>
                        Total {sortCol === 'overallHours' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {filteredCampaigns.slice(0, 200).map(c => {
                      const isStuck = c.flags.includes('stuck_overdue')
                      const isFrozen = c.flags.includes('frozen')
                      const isOverall = c.flags.includes('overall_overdue')
                      const rowBg = isFrozen ? 'bg-blue-50' : isStuck ? 'bg-red-50' : isOverall ? 'bg-amber-50' : ''
                      return (
                        <tr key={c.taskId} className={`hover:bg-gray-50 transition-colors ${rowBg}`}>
                          <td className="px-4 py-2 max-w-[240px]">
                            <a href={c.taskUrl} target="_blank" rel="noopener noreferrer"
                              className="text-blue-600 hover:underline truncate block font-medium">
                              {c.taskName}
                            </a>
                          </td>
                          <td className="px-4 py-2 text-gray-600 whitespace-nowrap">{c.client}</td>
                          <td className="px-4 py-2">
                            <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${
                              c.currentStatus === 'complete'
                                ? 'bg-green-100 text-green-700'
                                : c.currentStatus === 'implement'
                                ? 'bg-orange-100 text-orange-700'
                                : c.currentStatus === 'design approval'
                                ? 'bg-yellow-100 text-yellow-700'
                                : 'bg-gray-100 text-gray-600'
                            }`}>
                              {c.currentStatus}
                            </span>
                          </td>
                          <td className="px-4 py-2 text-gray-700 whitespace-nowrap">
                            {c.activeOwnerName ?? <span className="text-gray-400">—</span>}
                          </td>
                          <td className="px-4 py-2 whitespace-nowrap">
                            <span className={isStuck ? 'text-red-600 font-semibold' : 'text-gray-600'}>
                              {fmt(c.hoursSinceUpdate)}
                            </span>
                          </td>
                          <td className="px-4 py-2 text-gray-600 whitespace-nowrap">
                            {c.overallHours != null
                              ? fmt(c.overallHours)
                              : <span className="text-gray-400">—</span>}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                {filteredCampaigns.length > 200 && (
                  <p className="text-center text-xs text-gray-400 py-2">
                    Showing 200 of {filteredCampaigns.length} tasks
                  </p>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Settings Modal */}
      {showSettings && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-gray-200 w-full max-w-2xl max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
              <div>
                <h2 className="text-sm font-semibold text-gray-900">Slack Channel → User Mappings</h2>
                <p className="text-xs text-gray-500 mt-0.5">Tag a specific person instead of @channel when sending approval reminders</p>
              </div>
              <button onClick={() => setShowSettings(false)} className="text-gray-400 hover:text-gray-600 text-lg leading-none">✕</button>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-gray-400 uppercase tracking-wide text-[11px] border-b border-gray-100">
                    <th className="text-left pb-2 font-medium">Channel ID</th>
                    <th className="text-left pb-2 font-medium">User ID</th>
                    <th className="pb-2 w-20" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {Object.entries(userMap).map(([channelId, userId]) => (
                    <tr key={channelId}>
                      {editingChannel === channelId ? (
                        <>
                          <td className="py-2 pr-2">
                            <input
                              value={editChannelId}
                              onChange={e => setEditChannelId(e.target.value)}
                              className="border border-gray-300 rounded-lg px-2 py-1.5 text-xs w-full font-mono"
                            />
                          </td>
                          <td className="py-2 pr-2">
                            <input
                              value={editUserId}
                              onChange={e => setEditUserId(e.target.value)}
                              className="border border-gray-300 rounded-lg px-2 py-1.5 text-xs w-full font-mono"
                            />
                          </td>
                          <td className="py-2">
                            <div className="flex gap-1 justify-end">
                              <button
                                onClick={saveMapping}
                                disabled={userMapSaving}
                                className="px-2 py-1 bg-gray-800 text-white rounded-lg hover:bg-gray-700 disabled:opacity-50"
                              >
                                Save
                              </button>
                              <button
                                onClick={() => setEditingChannel(null)}
                                className="px-2 py-1 text-gray-500 border border-gray-200 rounded-lg hover:bg-gray-50"
                              >
                                Cancel
                              </button>
                            </div>
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="py-2.5 pr-2 font-mono text-gray-700">{channelId}</td>
                          <td className="py-2.5 pr-2 font-mono text-gray-700">{userId}</td>
                          <td className="py-2.5">
                            <div className="flex gap-1 justify-end">
                              <button
                                onClick={() => startEdit(channelId, userId)}
                                className="px-2 py-1 text-gray-500 border border-gray-200 rounded-lg hover:bg-gray-50"
                              >
                                Edit
                              </button>
                              <button
                                onClick={() => deleteMapping(channelId)}
                                className="px-2 py-1 text-red-500 border border-red-200 rounded-lg hover:bg-red-50"
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </>
                      )}
                    </tr>
                  ))}

                  {editingChannel === '__new__' && (
                    <tr>
                      <td className="py-2 pr-2">
                        <input
                          value={editChannelId}
                          onChange={e => setEditChannelId(e.target.value)}
                          placeholder="C0123ABC456"
                          className="border border-gray-300 rounded-lg px-2 py-1.5 text-xs w-full font-mono"
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <input
                          value={editUserId}
                          onChange={e => setEditUserId(e.target.value)}
                          placeholder="U0123ABC456"
                          className="border border-gray-300 rounded-lg px-2 py-1.5 text-xs w-full font-mono"
                        />
                      </td>
                      <td className="py-2">
                        <div className="flex gap-1 justify-end">
                          <button
                            onClick={saveMapping}
                            disabled={userMapSaving}
                            className="px-2 py-1 bg-gray-800 text-white rounded-lg hover:bg-gray-700 disabled:opacity-50"
                          >
                            Save
                          </button>
                          <button
                            onClick={() => setEditingChannel(null)}
                            className="px-2 py-1 text-gray-500 border border-gray-200 rounded-lg hover:bg-gray-50"
                          >
                            Cancel
                          </button>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>

              {Object.keys(userMap).length === 0 && editingChannel !== '__new__' && (
                <p className="text-xs text-gray-400 text-center py-6">No mappings yet. Add one below.</p>
              )}
            </div>

            <div className="px-6 py-4 border-t border-gray-100">
              <button
                onClick={startAdd}
                disabled={editingChannel !== null}
                className="px-3 py-1.5 text-xs font-medium text-gray-700 border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors disabled:opacity-40"
              >
                + Add mapping
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating AI Chat */}
      <div className="fixed bottom-6 right-6 z-50 flex flex-col items-end gap-3">
        {chatOpen && (
          <div className="w-[380px] bg-white rounded-2xl shadow-2xl border border-gray-200 flex flex-col overflow-hidden"
            style={{ height: '500px' }}>
            <div className="flex items-center justify-between px-4 py-3 bg-purple-600 text-white">
              <div>
                <p className="font-semibold text-sm">AI Analyst</p>
                <p className="text-xs text-purple-200">Ask about team performance</p>
              </div>
              <button onClick={() => setChatOpen(false)}
                className="text-purple-200 hover:text-white text-lg leading-none">✕</button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-gray-50">
              {chatMessages.length === 0 && (
                <p className="text-xs text-gray-400 text-center pt-6">
                  Ask anything about the team — tasks, bottlenecks, comparisons.
                </p>
              )}
              {chatMessages.map((msg, i) => (
                <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[85%] px-3 py-2 rounded-xl text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-gray-200 text-gray-800 rounded-br-sm'
                      : 'bg-white border border-gray-200 text-gray-800 rounded-bl-sm'
                  }`}>
                    {msg.role === 'user' ? msg.text : <MarkdownMessage text={msg.text} />}
                  </div>
                </div>
              ))}
              {chatLoading && (
                <div className="flex justify-start">
                  <div className="bg-white border border-gray-200 px-3 py-2 rounded-xl rounded-bl-sm text-sm text-gray-400">
                    Thinking…
                  </div>
                </div>
              )}
            </div>

            <div className="flex gap-2 p-3 border-t border-gray-100 bg-white">
              <input
                type="text"
                value={chatInput}
                onChange={e => setChatInput(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && sendChatMessage()}
                placeholder={data ? 'Ask a question…' : 'Load data first'}
                disabled={!data || chatLoading}
                className="flex-1 text-sm border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-purple-400 disabled:bg-gray-50 disabled:text-gray-400"
              />
              <button
                onClick={sendChatMessage}
                disabled={!data || chatLoading || !chatInput.trim()}
                className="px-3 py-2 bg-purple-600 text-white text-sm rounded-lg hover:bg-purple-700 transition-colors disabled:opacity-40"
              >
                Send
              </button>
            </div>
          </div>
        )}

        <button
          onClick={() => setChatOpen(o => !o)}
          className="flex items-center gap-2 bg-purple-600 hover:bg-purple-700 text-white px-4 py-3 rounded-full shadow-lg transition-colors text-sm font-medium"
        >
          <span>💬</span>
          <span>Ask AI</span>
        </button>
      </div>
    </div>
  )
}
