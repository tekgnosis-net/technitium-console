import { createContext, useCallback, useContext, useEffect, useState, ReactNode } from 'react'
import * as api from './api'

interface AuthCtx {
  info: api.ServerInfo | null
  /** Signed-in user name ('' when signed out). */
  username: string
  ready: boolean
  /** Set when the stored session could not be checked because the server did not answer. */
  unreachable: string | null
  /** Check the stored session again after `unreachable`. */
  retry: () => void
  signIn: (u: string, p: string, totp?: string) => Promise<void>
  signOut: () => Promise<void>
}
const Ctx = createContext<AuthCtx>(null!)
export const useAuth = () => useContext(Ctx)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [info, setInfo] = useState<api.ServerInfo | null>(null)
  const [username, setUsername] = useState('')
  const [ready, setReady] = useState(false)
  const [unreachable, setUnreachable] = useState<string | null>(null)

  const check = useCallback(async () => {
    setReady(false); setUnreachable(null)
    if (api.getToken()) {
      try {
        const s = await api.sessionInfo()
        if (s) { setInfo(s.info); setUsername(s.username) }
        else api.clearToken() // the server says the session is gone
      } catch (e: any) {
        // No answer is not "signed out": keep the token and let the user retry.
        setUnreachable(e?.message || 'The server did not answer.')
      }
    }
    setReady(true)
  }, [])
  useEffect(() => { check() }, [check])

  // global handler: any ApiError with sessionExpired clears auth
  useEffect(() => {
    const onErr = (e: any) => { if (e?.detail?.sessionExpired) { api.clearToken(); setInfo(null); setUsername('') } }
    window.addEventListener('tdns-auth-error', onErr)
    return () => window.removeEventListener('tdns-auth-error', onErr)
  }, [])

  const signIn = async (u: string, p: string, totp?: string) => {
    const s = await api.login(u, p, totp)
    setUnreachable(null); setInfo(s.info); setUsername(s.username)
  }
  const signOut = async () => { await api.logout(); setInfo(null); setUsername('') }

  return <Ctx.Provider value={{ info, username, ready, unreachable, retry: check, signIn, signOut }}>{children}</Ctx.Provider>
}
