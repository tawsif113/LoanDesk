import type { Role } from './model'

export async function api<T>(path = '', post?: { role: Role, body: object }): Promise<T> {
  if (import.meta.env.MODE === 'showcase') {
    return (await import('./showcase')).showcase(path, post) as Promise<T>
  }
  const response = await fetch('/api/applications' + path, post && {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Demo-Role': post.role },
    body: JSON.stringify(post.body),
  }).catch(() => { throw new Error('Cannot reach LoanDesk. Check the connection and try again.') })

  const json = await response.json().catch(() => null)
  if (!response.ok || !json) {
    throw new Error(json?.detail || (response.status === 400
      ? 'Check the values and try again.'
      : 'Service unavailable. Check that the API is running and retry.'))
  }
  return json as T
}
