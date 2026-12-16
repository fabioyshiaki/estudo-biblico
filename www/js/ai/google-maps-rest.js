/**
 * GET JSON nos web services REST do Google Maps sem bloqueio de CORS.
 *
 * Places (nearbysearch), Directions e Elevation são endpoints pensados para
 * servidor: não devolvem `Access-Control-Allow-Origin`, então `fetch` direto
 * da WebView (origem https://localhost) é bloqueado e vira um genérico
 * "falha de rede" mesmo com internet e chave válida — foi o que o Fabio viu
 * no botão Testar em 16/12/2026, enquanto Geocoding/Static/Street View
 * passavam por endpoints que respondem ao navegador.
 *
 * Caminho real de uso (e do teste, que deve refletir o uso):
 * 1. Plugin nativo `MapReader.googleMapsRestGet` (HttpURLConnection no
 *    Android, fora da WebView: sem CORS), restrito no Java a
 *    https://maps.googleapis.com/maps/api/... dos recursos de mapas.
 * 2. `CapacitorHttp` nativo, se exposto.
 * 3. `fetch` como último recurso (navegador de desenvolvimento; pode cair
 *    em CORS nos endpoints acima).
 *
 * A URL carrega a chave do recurso: nunca é gravada em log, erro ou
 * retorno. Falha de transporte lança `{ code }` sem detalhe sensível:
 * 'TIMEOUT', 'ABORTED' ou 'NETWORK_ERROR' — recusa de chave/API não
 * ativada NÃO é exceção aqui: volta como JSON com `status` do Google
 * (ex.: REQUEST_DENIED) para quem chama nomear o recurso.
 */

const DEFAULT_TIMEOUT_MS = 20_000;

function getWindow(deps) {
  if (deps && deps.window) return deps.window;
  return typeof window !== 'undefined' ? window : globalThis;
}

function nativeMapReader(deps, win) {
  if (deps && deps.mapReader && typeof deps.mapReader.googleMapsRestGet === 'function') {
    return deps.mapReader;
  }
  const plugins = win && win.Capacitor ? win.Capacitor.Plugins : null;
  const plugin = plugins && plugins.MapReader;
  return plugin && typeof plugin.googleMapsRestGet === 'function' ? plugin : null;
}

function nativeCapacitorHttp(deps, win) {
  if (deps && deps.capacitorHttp && typeof deps.capacitorHttp.get === 'function') {
    return deps.capacitorHttp;
  }
  const plugins = win && win.Capacitor ? win.Capacitor.Plugins : null;
  const http = plugins && (plugins.CapacitorHttp || plugins.Http);
  return http && typeof http.get === 'function' ? http : null;
}

function parseJsonBody(data) {
  if (data && typeof data === 'object') return data;
  if (typeof data === 'string' && data.trim()) {
    try { return JSON.parse(data); } catch (err) { return null; }
  }
  return null;
}

function headerValue(headers, name) {
  if (!headers) return '';
  if (typeof headers.get === 'function') {
    try { return String(headers.get(name) || ''); } catch (err) { return ''; }
  }
  const target = String(name).toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (String(key).toLowerCase() === target) return String(value || '');
  }
  return '';
}

/**
 * GET JSON num endpoint REST do Google Maps pelo caminho sem CORS.
 * @returns {Promise<{json: object|null, httpStatus: number,
 *   contentType: string, via: string}>}
 * @throws {{code: 'TIMEOUT'|'ABORTED'|'NETWORK_ERROR'}}
 */
export async function fetchGoogleMapsRestJson(url, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const deps = opts.deps && typeof opts.deps === 'object' ? opts.deps : null;
  const signal = opts.signal || null;
  const timeoutMs = Math.max(1_000, Number(opts.timeoutMs) || DEFAULT_TIMEOUT_MS);
  const win = getWindow(deps);

  if (signal && signal.aborted) throw { code: 'ABORTED' };

  const request = (async () => {
    const mapReader = nativeMapReader(deps, win);
    if (mapReader) {
      const res = await mapReader.googleMapsRestGet({ url, timeoutMs });
      return {
        json: parseJsonBody(res && res.body),
        httpStatus: Number(res && res.status) || 0,
        contentType: String((res && res.contentType) || ''),
        via: 'mapreader-nativo'
      };
    }

    const capHttp = nativeCapacitorHttp(deps, win);
    if (capHttp) {
      const res = await capHttp.get({
        url,
        headers: { Accept: 'application/json' },
        responseType: 'text',
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs
      });
      return {
        json: parseJsonBody(res && res.data),
        httpStatus: Number(res && res.status) || 0,
        contentType: headerValue(res && res.headers, 'content-type'),
        via: 'capacitor-http'
      };
    }

    const fetchFn = deps && typeof deps.fetch === 'function'
      ? deps.fetch
      : (win && typeof win.fetch === 'function'
        ? win.fetch.bind(win)
        : (typeof fetch === 'function' ? fetch : null));
    if (!fetchFn) throw { code: 'NETWORK_ERROR' };
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const onAbort = () => { if (controller) controller.abort(); };
    if (signal && typeof signal.addEventListener === 'function') {
      signal.addEventListener('abort', onAbort, { once: true });
    }
    try {
      const resp = await fetchFn(url, controller ? { signal: controller.signal } : undefined);
      let json = null;
      try { json = resp && typeof resp.json === 'function' ? await resp.json() : null; } catch (err) { json = null; }
      return {
        json,
        httpStatus: Number(resp && resp.status) || 0,
        contentType: headerValue(resp && resp.headers, 'content-type'),
        via: 'fetch'
      };
    } finally {
      if (signal && typeof signal.removeEventListener === 'function') {
        signal.removeEventListener('abort', onAbort);
      }
    }
  })();

  let timer = null;
  let onSignalAbort = null;
  try {
    return await Promise.race([
      request,
      new Promise((unused, reject) => {
        timer = setTimeout(() => reject({ code: 'TIMEOUT' }), timeoutMs);
      }),
      ...(signal && typeof signal.addEventListener === 'function'
        ? [new Promise((unused, reject) => {
          onSignalAbort = () => reject({ code: 'ABORTED' });
          signal.addEventListener('abort', onSignalAbort, { once: true });
        })]
        : [])
    ]);
  } catch (err) {
    if (err && (err.code === 'TIMEOUT' || err.code === 'ABORTED' || err.code === 'NETWORK_ERROR')) {
      throw err;
    }
    // Rede/CORS/recusa de transporte: sem URL nem chave na mensagem.
    throw { code: 'NETWORK_ERROR' };
  } finally {
    if (timer) clearTimeout(timer);
    if (signal && onSignalAbort && typeof signal.removeEventListener === 'function') {
      signal.removeEventListener('abort', onSignalAbort);
    }
  }
}
