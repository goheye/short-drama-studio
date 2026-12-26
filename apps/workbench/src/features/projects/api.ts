export const api = '/api/projects'
export async function request<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(
    url,
    body === undefined
      ? {}
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
  )
  const result = await response.json()
  if (!response.ok) throw Error(result.error)
  return result
}
