import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, Search, RotateCw, Ban, Check, AlertTriangle } from 'lucide-react'
import { getQueryLogs, findQueryLogApp, QueryLogFilter, addBlocked, addAllowed } from '../lib/api'
import { MergeCursor, nextMergedPage, startCursor } from '../lib/logMerge'
import { config } from '../lib/config'
import { useNode, nodeLabel } from '../lib/node'
import { relTime, timeAbs, respMeta, rcodeMeta, qtypeCls } from '../lib/format'
import { Card, Chip, Spinner, Empty, toast } from '../components/ui'

const RESP_OPTS = ['', 'Recursive', 'Cached', 'Authoritative', 'Blocked', 'Dropped']
const TYPE_OPTS = ['', 'A', 'AAAA', 'HTTPS', 'PTR', 'TXT', 'MX', 'SRV', 'NS', 'CNAME']

export default function QueryLog() {
  const [sp] = useSearchParams()
  const qc = useQueryClient()
  const { clustered, isAll, nodes, node } = useNode()
  // deep-link filters from the dashboard quick actions (?client= / ?qname=)
  const initial: QueryLogFilter = { clientIpAddress: sp.get('client') || undefined, qname: sp.get('qname') || undefined }
  const [f, setF] = useState<QueryLogFilter>(initial)
  const [draft, setDraft] = useState<QueryLogFilter>(initial)
  const [server, setServer] = useState('') // only offered while "all nodes" is selected

  // Which nodes to read: '' is the connected node of a standalone server.
  const targets = !clustered ? [''] : !isAll ? [node] : server ? [server] : nodes.map(n => n.name)
  const merged = targets.length > 1

  const app = useQuery({ queryKey: ['qlogApp'], queryFn: findQueryLogApp, staleTime: 5 * 60_000 })
  const queryKey = ['qlog', app.data, f, targets]
  const { data, error, isLoading, isFetching, isFetchingNextPage, hasNextPage, fetchNextPage } = useInfiniteQuery({
    queryKey,
    enabled: !!app.data && targets.length > 0,
    initialPageParam: null as MergeCursor | null,
    // The first step pins the snapshot time; later steps continue from the cursor it returned.
    queryFn: ({ pageParam }) => nextMergedPage(
      pageParam ?? startCursor(targets, new Date()),
      config.logPageSize,
      (n, pageNumber, end) => getQueryLogs(app.data!, { ...f, pageNumber, entriesPerPage: config.logPageSize, end }, n),
    ),
    getNextPageParam: last => last.next,
    // Live refresh only while the newest step alone is shown; it would otherwise re-read every loaded step.
    refetchInterval: q => (config.logRefreshSeconds > 0 && (q.state.data?.pages.length ?? 0) <= 1 ? config.logRefreshSeconds * 1000 : false),
  })

  const rows = data?.pages.flatMap(p => p.rows) ?? []
  const last = data?.pages[data.pages.length - 1]
  const first = data?.pages[0]
  const errors = Object.entries(last?.errors ?? {})
  const total = first ? Object.values(first.totals).reduce<number>((a, b) => a + (b ?? 0), 0) : null

  const apply = () => { setF(draft); }
  const reset = () => { setDraft({}); setF({}); setServer('') }
  // Back to the newest entries with a fresh snapshot, dropping any older steps that were loaded.
  const refresh = () => qc.resetQueries({ queryKey })
  const set = (k: keyof QueryLogFilter, v: string) => setDraft(d => ({ ...d, [k]: v || undefined }))
  const act = async (kind: 'block' | 'allow', domain: string) => {
    if (!domain) return
    try { await (kind === 'block' ? addBlocked(domain) : addAllowed(domain)); toast(`${kind === 'block' ? 'Blocked' : 'Allowed'} ${domain}`) }
    catch (e: any) { toast(e?.message || 'Action failed', 'err') }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-extrabold tracking-tight">Query Log</h1>
        <span className="font-mono text-xs text-mut">
          {total !== null ? `${total.toLocaleString()} matching` : ''}{merged ? ` · ${targets.length} nodes merged` : ''}
        </span>
      </div>

      {/* filters */}
      <Card className="p-3">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Client IP"><input className="input w-40" placeholder="192.168.1.50" value={draft.clientIpAddress || ''} onChange={e => set('clientIpAddress', e.target.value)} onKeyDown={e => e.key === 'Enter' && apply()} /></Field>
          <Field label="Domain"><input className="input w-56" placeholder="exact, or use * as wildcard" value={draft.qname || ''} onChange={e => set('qname', e.target.value)} onKeyDown={e => e.key === 'Enter' && apply()} /></Field>
          <Field label="Result"><select className="input w-36" value={draft.responseType || ''} onChange={e => set('responseType', e.target.value)}>{RESP_OPTS.map(o => <option key={o} value={o}>{o ? respMeta(o).label : 'Any'}</option>)}</select></Field>
          <Field label="Type"><select className="input w-28" value={draft.qtype || ''} onChange={e => set('qtype', e.target.value)}>{TYPE_OPTS.map(o => <option key={o} value={o}>{o || 'Any'}</option>)}</select></Field>
          {clustered && isAll && (
            <Field label="Server"><select className="input w-32" value={server} onChange={e => setServer(e.target.value)}>
              <option value="">All</option>
              {nodes.map(n => <option key={n.name} value={n.name}>{nodeLabel(n.name)}</option>)}
            </select></Field>
          )}
          <button className="btn-primary" onClick={apply}><Search size={15} /> Search</button>
          <button className="btn-ghost" onClick={reset}>Clear</button>
          <button className="btn-ghost ml-auto !px-2.5" onClick={refresh} title="Refresh (back to newest)"><RotateCw size={15} className={isFetching ? 'animate-spin' : ''} /></button>
        </div>
      </Card>

      {errors.length > 0 && (
        <div className="flex items-start gap-2 rounded-lg border border-warn/30 bg-warn/10 px-4 py-3 text-[13px] text-warn">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <div>
            Showing partial results. No log entries from:{' '}
            {errors.map(([n, msg]) => `${n ? nodeLabel(n) : 'server'} (${msg})`).join(', ')}
          </div>
        </div>
      )}

      <Card>
        {app.isLoading ? <Spinner label="Loading queries…" /> :
         app.error ? <Empty>Could not list DNS apps: {(app.error as Error).message}</Empty> :
         !app.data ? <Empty>No query log app is installed. Install one (for example "Query Logs (Sqlite)") under DNS Apps.</Empty> :
         isLoading ? <Spinner label="Loading queries…" /> :
         error ? <Empty>Could not load the query log: {(error as Error).message}</Empty> :
         rows.length === 0 ? <Empty>No matching queries.</Empty> :
         <div className="overflow-x-auto">
           <table className="w-full">
             <thead>
               <tr className="border-b border-line2 text-left text-[11px] font-bold uppercase tracking-wider text-mut">
                 <th className="px-5 py-3">Time</th>{clustered && <th className="px-5 py-3">Server</th>}<th className="px-5 py-3">Client</th><th className="px-5 py-3">Domain</th>
                 <th className="px-5 py-3">Type</th><th className="px-5 py-3">Result</th><th className="px-5 py-3"></th>
               </tr>
             </thead>
             <tbody>
               {rows.map(e => {
                 const r = rcodeMeta(e.rcode), rt = respMeta(e.responseType)
                 return (
                   <tr key={`${e.node}:${e.rowNumber}`} className="group border-t border-line transition hover:bg-surface2">
                     <td className="whitespace-nowrap px-5 py-2.5 font-mono text-xs text-dim" title={timeAbs(e.timestamp)}>{relTime(e.timestamp)}</td>
                     {clustered && <td className="whitespace-nowrap px-5 py-2.5 font-mono text-xs text-mut" title={e.node}>{nodeLabel(e.node)}</td>}
                     <td className="whitespace-nowrap px-5 py-2.5 font-mono text-[13px]">{e.clientIpAddress}</td>
                     <td className="max-w-[420px] truncate px-5 py-2.5 font-mono text-[13px] text-txt" title={e.qname}>{e.qname || '—'}</td>
                     <td className="px-5 py-2.5"><Chip className={qtypeCls(e.qtype)}>{e.qtype}</Chip></td>
                     <td className="whitespace-nowrap px-5 py-2.5">
                       <Chip className={r.cls}>{r.label}</Chip>
                       <Chip className={`ml-1.5 ${rt.cls}`}>{rt.label}</Chip>
                     </td>
                     <td className="whitespace-nowrap px-5 py-2.5 text-right">
                       <div className="inline-flex gap-1 opacity-0 transition group-hover:opacity-100">
                         <button title={`Block ${e.qname}`} onClick={() => act('block', e.qname)} className="rounded-md p-1.5 text-mut hover:bg-warn/15 hover:text-warn"><Ban size={14} /></button>
                         <button title={`Allow ${e.qname}`} onClick={() => act('allow', e.qname)} className="rounded-md p-1.5 text-mut hover:bg-ok/15 hover:text-ok"><Check size={14} /></button>
                       </div>
                     </td>
                   </tr>
                 )
               })}
             </tbody>
           </table>
         </div>}

        {rows.length > 0 &&
          <div className="flex items-center justify-between border-t border-line px-5 py-3 font-mono text-xs text-mut">
            <span>{rows.length.toLocaleString()} shown{total !== null ? ` of ${total.toLocaleString()}` : ''}</span>
            {hasNextPage
              ? <button className="btn-ghost !px-2.5 !py-1.5 disabled:opacity-40" disabled={isFetchingNextPage} onClick={() => fetchNextPage()}><ChevronDown size={15} /> {isFetchingNextPage ? 'Loading…' : 'Load older'}</button>
              : <span>end of log</span>}
          </div>}
      </Card>
    </div>
  )
}

const Field = ({ label, children }: { label: string; children: React.ReactNode }) =>
  <div><div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-mut">{label}</div>{children}</div>
