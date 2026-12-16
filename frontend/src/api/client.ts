import { ApiError } from './errors'
import { mockRequest } from './mock'

export { ApiError }

export const API_BASE: string = (import.meta.env.VITE_API_BASE ?? 'http://localhost:8000/api/v1').replace(/\/+$/, '')
export const MOCK_API: boolean = import.meta.env.VITE_MOCK_API === 'true'
const SIM_KEY = import.meta.env.VITE_SIM_KEY

type TokenGetter = () => Promise<string | null>
let tokenGetter: TokenGetter = () => Promise.resolve(null)

/** Registers the bearer token source used for advisor routes. */
export function setTokenGetter(getter: TokenGetter): void {
  tokenGetter = getter
}

export type HttpMethod = 'GET' | 'POST' | 'DELETE'

export interface RequestOptions {
  body?: unknown
  query?: Record<string, string | number>
  /** Attach the advisor bearer token when one is available. */
  advisor?: boolean
}

function withQuery(path: string, query?: Record<string, string | number>): string {
  if (!query) return path
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) params.set(key, String(value))
  return `${path}?${params.toString()}`
}

async function readDetail(res: Response): Promise<string> {
  try {
    const data: unknown = await res.json()
    if (typeof data === 'object' && data !== null && 'detail' in data && typeof data.detail === 'string') {
      return data.detail
    }
  } catch {
    // Non-JSON error body: fall through to the status text.
  }
  return res.statusText || `Request failed (${res.status})`
}

/** Multipart upload (FormData body): the sim key or advisor bearer token is attached like `request`. */
export async function rawRequest(method: HttpMethod, path: string, form?: FormData): Promise<Response> {
  const headers: Record<string, string> = {}
  if (SIM_KEY && path.startsWith('/sim')) headers['X-Sim-Key'] = SIM_KEY
  if (path.startsWith('/advisor')) {
    const token = await tokenGetter()
    if (token) headers.Authorization = `Bearer ${token}`
  }
  let res: Response
  try {
    res = await fetch(`${API_BASE}${path}`, { method, headers, body: form })
  } catch {
    throw new ApiError(0, 'Cannot reach the server')
  }
  if (!res.ok) throw new ApiError(res.status, await readDetail(res))
  return res
}

export async function request<T>(method: HttpMethod, path: string, options: RequestOptions = {}): Promise<T> {
  if (MOCK_API) return mockRequest<T>(method, withQuery(path, options.query), options.body)

  const headers: Record<string, string> = { Accept: 'application/json' }
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'
  if (SIM_KEY && (path.startsWith('/sim') || path.startsWith('/events'))) headers['X-Sim-Key'] = SIM_KEY
  if (options.advisor) {
    const token = await tokenGetter()
    if (token) headers.Authorization = `Bearer ${token}`
  }

  let res: Response
  try {
    res = await fetch(`${API_BASE}${withQuery(path, options.query)}`, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    })
  } catch {
    throw new ApiError(0, 'Cannot reach the server')
  }
  if (!res.ok) throw new ApiError(res.status, await readDetail(res))
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}
