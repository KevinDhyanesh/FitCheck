export async function requestApi(route, data, fetcher = fetch, timeout = 20000) {
  let response;
  try {
    response = await fetcher(`/api/${route}`, {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(data), signal: AbortSignal.timeout(timeout)
    });
  } catch (error) {
    throw new Error(error.name === 'TimeoutError'
      ? (route === 'read-chart' ? 'The chart reader took too long. Try again or crop the photo to just the table.' : 'The store request timed out. Try again or upload its size-chart photo.')
      : 'Fitcheck cannot reach its server. Run npm.cmd start in the Fitcheck folder and reload this page.');
  }
  let result;
  try { result = await response.json(); }
  catch { throw new Error('This page is not connected to the Fitcheck API. Open the address shown by npm.cmd start.'); }
  if (!response.ok) throw new Error(result.error || `Request failed (${response.status}). Try again or upload a chart photo.`);
  return result;
}
