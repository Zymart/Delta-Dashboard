export async function request(endpoint, body, signal) {
  const response = await fetch('/api/' + endpoint, {
    credentials: 'include',
    signal,
    ...(body
      ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
      : {}),
  });
  const data = await response.json().catch(() => null);
  if (!data || !response.ok)
    throw Object.assign(new Error(data?.message || data?.error || 'Service unavailable. Please try again.'), {
      status: response.status,
    });
  return data;
}
