const origin = 'https://api.astromei.com';

export async function requestAstromei(path, { locale, timezone, query, body, signal, sanmeigakuSource }) {
  const url = new URL(path, origin);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }

  const headers = { Accept: 'application/json', 'X-Locale': locale };
  if (sanmeigakuSource) headers['X-Sanmeigaku-Source'] = sanmeigakuSource;
  if (timezone !== undefined) headers['X-Timezone'] = timezone;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const timeout = AbortSignal.timeout(20_000);
  let response;
  try {
    response = await fetch(url, {
      method: body === undefined ? 'GET' : 'POST',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch {
    if (signal?.aborted) throw new Error('Astromei request cancelled.');
    if (timeout.aborted) throw new Error('Astromei API timed out.');
    throw new Error('Could not connect to the Astromei API.');
  }

  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error(`Astromei API returned HTTP ${response.status}.`);
  }

  try {
    return await response.json();
  } catch {
    if (signal?.aborted) throw new Error('Astromei request cancelled.');
    if (timeout.aborted) throw new Error('Astromei API timed out.');
    throw new Error('Astromei API returned invalid JSON.');
  }
}
