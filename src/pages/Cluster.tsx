import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Boxes } from 'lucide-react'
import { getCluster, ClusterNode, ClusterState, resyncNode, promoteNode, leaveCluster, removeSecondary, setClusterOptions } from '../lib/api'
import { config } from '../lib/config'
import { relTime, timeAbs } from '../lib/format'
import { nodeActions, isUp, ClusterAction, ClusterTimers, TIMER_RANGES, timerError, changedTimers } from '../lib/cluster'
import { Card, CardHead, Chip, Spinner, Empty, Menu, MenuItem, Modal, Field, toast } from '../components/ui'

// The server reports "never" as the zero date (0001-01-01), which is still a parseable timestamp.
const seen = (iso?: string | null) => (iso && new Date(iso).getFullYear() > 2000 ? iso : null)
const secs = (n?: number) => (n === undefined ? '—' : n >= 120 ? `${Math.round(n / 60)} min` : `${n}s`)
const ips = (n: ClusterNode) => (n.ipAddresses?.length ? n.ipAddresses.join(', ') : n.ipAddress || '—')

type Pending = { action: ClusterAction; node: ClusterNode }

export default function Cluster() {
  const qc = useQueryClient()
  const { data, isLoading, error } = useQuery({ queryKey: ['cluster'], queryFn: getCluster, refetchInterval: config.clusterRefreshSeconds * 1000 })
  const [pending, setPending] = useState<Pending | null>(null)
  if (isLoading) return <Spinner label="Loading…" />
  if (error || !data) return <Card><Empty>Could not load cluster state: {(error as Error)?.message || 'no data'}</Empty></Card>
  const nodes = data.clusterNodes || []
  const down = nodes.filter(n => !isUp(n)).length
  const synced = seen(data.configLastSynced)
  const facts: [string, string, string?][] = [
    ['Connected to', data.dnsServerDomain || '—'],
    ['Config last synced', synced ? relTime(synced) : 'n/a on the primary', synced ? timeAbs(synced) : undefined],
    ['Heartbeat', `every ${secs(data.heartbeatRefreshIntervalSeconds)}, retry ${secs(data.heartbeatRetryIntervalSeconds)}`],
    ['Config refresh', `every ${secs(data.configRefreshIntervalSeconds)}, retry ${secs(data.configRetryIntervalSeconds)}`],
  ]
  // Every query is per node and several depend on the cluster's shape, so start them all afresh.
  const done = () => { setPending(null); qc.invalidateQueries() }

  const menu = (n: ClusterNode): MenuItem[] => nodeActions(n, nodes).map(a => {
    const label = LABEL[a.kind] + (a.forcedOnly ? ' (forced)' : '')
    if (a.blocked) return { label: `${label}: ${a.blocked}`, onClick: () => toast(a.blocked!, 'err') }
    if (a.kind === 'resync') return {
      label, onClick: async () => {
        try { await resyncNode(a.target); toast(`${n.name} is resyncing from the primary`); qc.invalidateQueries({ queryKey: ['cluster'] }) }
        catch (e: any) { toast(e?.message || 'Resync failed', 'err') }
      },
    }
    return { label, danger: a.kind !== 'options', onClick: () => setPending({ action: a, node: n }) }
  })

  return (
    <div className="space-y-5">
      <h1 className="flex items-center gap-2 text-xl font-extrabold tracking-tight"><Boxes size={20} className="text-accent" /> Cluster</h1>
      {!data.clusterInitialized ?
        <Card><Empty>Clustering is not initialized on this server. Set a cluster up in Technitium's own web console.</Empty></Card> :
        <>
          <Card>
            <CardHead title={`Domain · ${data.clusterDomain}`} right={
              down > 0 ? <Chip className="text-bad bg-bad/10">{down} of {nodes.length} unreachable</Chip>
                       : <Chip className="text-ok bg-ok/10">{nodes.length} nodes</Chip>} />
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead><tr className="border-b border-line2 text-left text-[11px] font-bold uppercase tracking-wider text-mut">
                  <th className="px-5 py-3">Node</th><th className="px-5 py-3">Role</th><th className="px-5 py-3">State</th>
                  <th className="px-5 py-3">Version</th><th className="px-5 py-3">Address</th><th className="px-5 py-3">Last seen</th>
                  <th className="px-5 py-3" />
                </tr></thead>
                <tbody>
                  {nodes.map(n => {
                    const up = isUp(n)
                    const ls = seen(n.lastSeen)
                    return (
                      <tr key={n.id ?? n.name} className="border-t border-line hover:bg-surface2">
                        <td className="px-5 py-3 font-mono text-[13px] text-txt">
                          <span className={`mr-2 inline-block h-2 w-2 rounded-full ${up ? 'bg-ok shadow-[0_0_8px_#34d399]' : 'bg-bad'}`} />{n.name}
                          {n.url && <div className="ml-4 text-[11px] text-mut">{n.url}</div>}
                        </td>
                        <td className="px-5 py-3"><Chip className={n.type === 'Primary' ? 'text-accent bg-accent/10' : 'text-violet bg-violet/10'}>{n.type}</Chip></td>
                        <td className="px-5 py-3"><Chip className={up ? 'text-ok bg-ok/10' : 'text-bad bg-bad/10'}>{n.state}</Chip></td>
                        <td className="px-5 py-3 font-mono text-xs text-dim">{n.version || '—'}</td>
                        <td className="px-5 py-3 font-mono text-xs text-dim">{ips(n)}</td>
                        <td className="px-5 py-3 font-mono text-xs text-mut" title={ls ? timeAbs(ls) : ''}>{n.state === 'Self' ? 'this node' : ls ? relTime(ls) : 'never'}</td>
                        <td className="px-5 py-3 text-right"><Menu items={menu(n)} /></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Card>
          <Card>
            <CardHead title="Sync" />
            <div className="divide-y divide-line px-5">
              {facts.map(([k, v, title]) => (
                <div key={k} className="flex items-center justify-between py-3">
                  <span className="text-sm text-dim">{k}</span><span className="font-mono text-[13px] text-txt" title={title}>{v}</span>
                </div>
              ))}
            </div>
          </Card>
          <p className="px-1 text-[12px] text-mut">
            Each action is sent to the node it belongs to, whichever node is selected in the header. Creating, joining or
            deleting a cluster is done in Technitium's own web console.
          </p>
        </>}
      {pending?.action.kind === 'options' && <TimersModal state={data} target={pending.action.target} onClose={() => setPending(null)} onDone={done} />}
      {pending && pending.action.kind !== 'options' && <ConfirmModal pending={pending} onClose={() => setPending(null)} onDone={done} />}
    </div>
  )
}

const LABEL: Record<ClusterAction['kind'], string> = {
  resync: 'Resync config now', promote: 'Promote to primary', leave: 'Leave cluster', remove: 'Remove from cluster', options: 'Edit timers',
}

// What each destructive action does, in the server's own terms (API documentation).
const EXPLAIN: Record<'promote' | 'leave' | 'remove', { normal: string; forced: string; forceLabel: string }> = {
  promote: {
    normal: 'This node resyncs the whole configuration from the current primary, deletes that primary from the cluster, and becomes the primary. The former primary loses its cluster configuration; its zones and other data stay.',
    forced: 'The current primary is deleted from the cluster without a final resync and without being told. Use this only when the primary is unreachable or decommissioned.',
    forceLabel: 'The primary is gone: do not resync from it or inform it',
  },
  leave: {
    normal: 'This node removes all of its cluster configuration and tells the primary. No other data is lost; it has to join again to be a secondary.',
    forced: 'This node removes its cluster configuration without telling the primary, which keeps a stale entry for it. Use this only when the primary is unreachable or decommissioned.',
    forceLabel: 'The primary is gone: leave without informing it',
  },
  remove: {
    normal: 'The primary asks this node to leave the cluster, as if "Leave cluster" had been used on the node itself.',
    forced: 'The primary deletes this node\'s entry at once, without asking the node. The node keeps believing it is in the cluster until it is reset. Use this only when the node is unreachable or decommissioned.',
    forceLabel: 'The node is gone: delete its entry without asking it',
  },
}

function ConfirmModal({ pending, onClose, onDone }: { pending: Pending; onClose: () => void; onDone: () => void }) {
  const { action, node } = pending
  const kind = action.kind as 'promote' | 'leave' | 'remove'
  const [force, setForce] = useState(!!action.forcedOnly)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const text = EXPLAIN[kind]
  const run = async () => {
    setBusy(true)
    try {
      if (kind === 'promote') await promoteNode(action.target, force)
      else if (kind === 'leave') await leaveCluster(action.target, force)
      else await removeSecondary(action.target, node.id!, force)
      toast(`${LABEL[kind]}: done for ${node.name}`); onDone()
    } catch (e: any) { toast(e?.message || 'Failed', 'err') } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`${LABEL[kind]} · ${node.name}`}
      footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-primary !bg-none !bg-bad/90 !text-white !shadow-none" disabled={busy || typed.trim() !== node.name} onClick={run}>{busy ? 'Working…' : LABEL[kind]}</button></>}>
      <div className="space-y-4 text-sm text-dim">
        <p>{force ? text.forced : text.normal}</p>
        <label className="flex items-start gap-2 text-[13px]">
          <input type="checkbox" className="mt-0.5" checked={force} disabled={!!action.forcedOnly} onChange={e => setForce(e.target.checked)} />
          <span>{text.forceLabel}{action.forcedOnly ? ' (the only option while it is unreachable)' : ''}</span>
        </label>
        {kind === 'promote' && <p className="text-[12px] text-mut">The cluster changes shape while this runs. If the console loses its connection, reload and sign in again.</p>}
        <Field label={`Type ${node.name} to confirm`}>
          <input className="input w-full font-mono" autoFocus value={typed} onChange={e => setTyped(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && typed.trim() === node.name && !busy) run() }} />
        </Field>
      </div>
    </Modal>
  )
}

function TimersModal({ state, target, onClose, onDone }: { state: ClusterState; target: string; onClose: () => void; onDone: () => void }) {
  const keys = Object.keys(TIMER_RANGES) as (keyof ClusterTimers)[]
  const [t, setT] = useState<ClusterTimers>(() => Object.fromEntries(keys.map(k => [k, state[k] ?? TIMER_RANGES[k].min])) as unknown as ClusterTimers)
  const [busy, setBusy] = useState(false)
  const problem = timerError(t)
  const patch = changedTimers(state, t)
  const dirty = Object.keys(patch).length > 0
  const save = async () => {
    setBusy(true)
    try { await setClusterOptions(target, patch as Record<string, number>); toast('Cluster timers saved'); onDone() }
    catch (e: any) { toast(e?.message || 'Failed', 'err') } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title="Cluster timers"
      footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={busy || !dirty || !!problem} onClick={save}>{busy ? 'Saving…' : dirty ? 'Save' : 'No changes'}</button></>}>
      <div className="space-y-4">
        <p className="text-[13px] text-dim">Set on the primary and used by every node in the cluster.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {keys.map(k => (
            <Field key={k} label={`${TIMER_RANGES[k].label} (${TIMER_RANGES[k].min} to ${TIMER_RANGES[k].max} s)`}>
              <input className="input w-full" type="number" min={TIMER_RANGES[k].min} max={TIMER_RANGES[k].max} value={Number.isNaN(t[k]) ? '' : t[k]}
                onChange={e => setT(s => ({ ...s, [k]: e.target.value === '' ? NaN : Number(e.target.value) }))} />
            </Field>
          ))}
        </div>
        {problem && <p className="text-[12px] text-bad">{problem}</p>}
      </div>
    </Modal>
  )
}
