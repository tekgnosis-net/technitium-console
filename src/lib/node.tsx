import { createContext, useContext, useEffect, useMemo, useState, ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import * as api from './api'
import { useAuth } from './auth'
import { config } from './config'

const NODE_KEY = 'tdns_node'

interface NodeCtx {
  /** Clustering is initialized on the connected server. */
  clustered: boolean
  nodes: api.ClusterNode[]
  /** Domain name of the node the proxy is connected to ('' when not clustered). */
  self: string
  /** Current selection: api.ALL_NODES, a node name, or '' when not clustered. */
  node: string
  isAll: boolean
  /** The single node that per-node pages talk to (the connected node while "all nodes" is selected). */
  effective: string
  setNode: (n: string) => void
}
const Ctx = createContext<NodeCtx>(null!)
export const useNode = () => useContext(Ctx)

/** Short label for a node: its first DNS label. */
export const nodeLabel = (name: string) => name.split('.')[0] || name

const newClient = () => new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: 5_000 } },
})

export function NodeProvider({ children }: { children: ReactNode }) {
  const { info } = useAuth()
  const signedIn = !!info
  const clustered = !!info?.clusterInitialized
  const [nodes, setNodes] = useState<api.ClusterNode[]>(info?.clusterNodes || [])
  const [choice, setChoice] = useState<string | null>(() => localStorage.getItem(NODE_KEY))

  // The login/session info carries the node list; keep it fresh afterwards.
  useEffect(() => { setNodes(info?.clusterNodes || []) }, [info])
  useEffect(() => {
    if (!clustered) return
    let stop = false
    const tick = async () => {
      try { const s = await api.getCluster(); if (!stop && s.clusterNodes) setNodes(s.clusterNodes) } catch { /* keep the last known list */ }
    }
    const id = setInterval(tick, config.clusterRefreshSeconds * 1000)
    return () => { stop = true; clearInterval(id) }
  }, [clustered])

  const self = clustered ? (nodes.find(n => n.state === 'Self')?.name || '') : ''
  const node = !clustered ? ''
    : choice === api.ALL_NODES || (choice && nodes.some(n => n.name === choice)) ? choice!
    : config.defaultNode === 'cluster' ? api.ALL_NODES : self
  const isAll = node === api.ALL_NODES

  // Set during render so the queries of this same render already target the new node.
  api.setActiveNode(node)

  // One query cache per selected node (and per login): data cached for one node is never
  // shown for another, and a late response from the previous node lands in a discarded cache.
  const client = useMemo(newClient, [node, signedIn])
  useEffect(() => () => client.clear(), [client])

  const setNode = (n: string) => { localStorage.setItem(NODE_KEY, n); setChoice(n) }

  return (
    <Ctx.Provider value={{ clustered, nodes, self, node, isAll, effective: isAll ? self : node, setNode }}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </Ctx.Provider>
  )
}
