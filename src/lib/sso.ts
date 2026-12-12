// SSO (OpenID Connect) form -> /admin/sso/set parameters.
import { changedParams, ParamMap } from './diff'

/** Scopes as the API wants them: separated by "|" (it does not split on commas). */
export function scopeParam(v: unknown): string {
  const list = Array.isArray(v) ? v : String(v ?? '').split(/[,|\s]+/)
  return list.map(s => String(s).trim()).filter(Boolean).join('|')
}

export function ssoParams(f: any): ParamMap {
  return {
    ssoEnabled: !!f?.ssoEnabled, ssoAuthority: f?.ssoAuthority || '', ssoClientId: f?.ssoClientId || '',
    ssoClientSecret: f?.ssoClientSecret || '', ssoMetadataAddress: f?.ssoMetadataAddress || '',
    ssoScopes: scopeParam(f?.ssoScopes), ssoAllowSignup: !!f?.ssoAllowSignup,
  }
}

/** What to send: only the fields that were edited (each change restarts the web service). */
export const changedSso = (loaded: any, now: any) => changedParams(ssoParams(loaded), ssoParams(now))
