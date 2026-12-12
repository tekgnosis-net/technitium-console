import { useQuery } from '@tanstack/react-query'
import { Boxes } from 'lucide-react'
import { getCluster, ClusterNode } from '../lib/api'
import { config } from '../lib/config'
import { relTime, timeAbs } from '../lib/format'
import { Card, CardHead, Chip, Spinner, Empty } from '../components/ui'

// The server reports "never" as the zero date (0001-01-01), which is still a parseable timestamp.
const seen = (iso?: string | null) => (iso && new Date(iso).getFullYear() > 2000 ? iso : null)
const secs = (n?: number) => (n === undefined ? '—' : n >= 120 ? `${Math.round(n / 60)} min` : `${n}s`)
const ips = (n: ClusterNode) => (n.ipAddresses?.length ? n.ipAddresses.join(', ') : n.ipAddress || '—')

export default function Cluster() {
  const { data, isLoading, error } = useQuery({ queryKey: ['cluster'], queryFn: getCluster, refetchInterval: config.clusterRefreshSeconds * 1000 })
  if (isLoading) return <Spinner label="Loading…" />
  if (error || !data) return <Card><Empty>Could not load cluster state: {(error as Error)?.message || 'no data'}</Empty></Card>
  const nodes = data.clusterNodes || []
  const down = nodes.filter(n => n.state !== 'Connected' && n.state !== 'Self').length
  const synced = seen(data.configLastSynced)
  const facts: [string, string, string?][] = [
    ['Connected to', data.dnsServerDomain || '—'],
    ['Config last synced', synced ? relTime(synced) : 'n/a on the primary', synced ? timeAbs(synced) : undefined],
    ['Heartbeat', `every ${secs(data.heartbeatRefreshIntervalSeconds)}, retry ${secs(data.heartbeatRetryIntervalSeconds)}`],
    ['Config refresh', `every ${secs(data.configRefreshIntervalSeconds)}, retry ${secs(data.configRetryIntervalSeconds)}`],
  ]

  return (
    <div className="space-y-5">
      <h1 className="flex items-center gap-2 text-xl font-extrabold tracking-tight"><Boxes size={20} className="text-accent" /> Cluster</h1>
      {!data.clusterInitialized ?
        <Card><Empty>Clustering is not initialized on this server.</Empty></Card> :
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
                </tr></thead>
                <tbody>
                  {nodes.map(n => {
                    const up = n.state === 'Connected' || n.state === 'Self'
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
        </>}
    </div>
  )
}
