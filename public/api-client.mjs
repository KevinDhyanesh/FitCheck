// Hosted on the web there is no local server to start: say so in terms a visitor can act on.
const local = () => typeof location === 'undefined' || /^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname);
export async function requestApi(route, data, fetcher = fetch, timeout = 20000) {
  let response;
  try {
    response = await fetcher(`/api/${route}`, {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(data), signal: AbortSignal.timeout(timeout)
    });
  } catch (error) {
    throw new Error(error.name === 'TimeoutError'
      ? 'The store request timed out. Try again or upload its size-chart photo.'
      : local() ? 'DripCheck cannot reach its server. Run npm.cmd start in the FitCheck folder and reload this page.' : 'DripCheck could not be reached. Check your connection and try again.');
  }
  let result;
  try { result = await response.json(); }
  catch { throw new Error(local() ? 'This page is not connected to the DripCheck API. Open the address shown by npm.cmd start.' : `DripCheck had a problem (${response.status}). Try again in a moment.`); }
  if (!response.ok) throw new Error(result.error || `Request failed (${response.status}). Try again or upload a chart photo.`);
  return result;
}
