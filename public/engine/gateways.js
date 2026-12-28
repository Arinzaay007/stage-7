// Gateway discovery and calls for the four Sprites connectors.
//
// The hard rule: the Sprite never sees a key. It discovers gateway URLs at
// runtime from the environment and calls them WITHOUT any Authorization
// header — the gateway is the piece that holds the API key and attaches it.
// If a gateway is not configured or not reachable, every caller falls back to
// an honest local path and the UI labels it. Nothing is ever faked.
//
// Configuration (all optional):
//   BACKSTAGE_GATEWAYS               JSON, e.g.
//     {"tavily":"https://gw.example.com","pinecone":"https://gw.example.com",
//      "box":"https://gw.example.com","deepgram":"https://gw.example.com"}
//   or individual variables:
//     BACKSTAGE_TAVILY_GATEWAY / BACKSTAGE_PINECONE_GATEWAY /
//     BACKSTAGE_BOX_GATEWAY / BACKSTAGE_DEEPGRAM_GATEWAY

const CONNECTOR_NAMES = ['tavily', 'pinecone', 'box', 'deepgram'];

export const CONNECTOR_JOBS = {
  tavily: 'live niche research — every claim quoted with a source link',
  pinecone: 'swarm shared memory — archive search, traces, embeddings',
  box: 'creator files — read archives, write back packs and proof cards',
  deepgram: 'voice in the loop — read verdicts aloud, transcribe creator audio',
};

function readGatewayUrls(env) {
  const urls = {};
  if (env?.BACKSTAGE_GATEWAYS) {
    try {
      const parsed = JSON.parse(env.BACKSTAGE_GATEWAYS);
      for (const name of CONNECTOR_NAMES) if (parsed[name]) urls[name] = parsed[name];
    } catch {
      // A malformed BACKSTAGE_GATEWAYS simply means "no gateways" — fallbacks kick in.
    }
  }
  const singles = {
    tavily: 'BACKSTAGE_TAVILY_GATEWAY',
    pinecone: 'BACKSTAGE_PINECONE_GATEWAY',
    box: 'BACKSTAGE_BOX_GATEWAY',
    deepgram: 'BACKSTAGE_DEEPGRAM_GATEWAY',
  };
  for (const [name, varName] of Object.entries(singles)) {
    if (env?.[varName] && !urls[name]) urls[name] = env[varName];
  }
  return urls;
}

/**
 * Probe each gateway. Returns a status map:
 *   { tavily: { url, live, reason } }
 * Never throws — a dead gateway is a fallback, not a crash.
 */
export async function discoverGateways(env = {}, probeTimeoutMs = 1500) {
  const urls = readGatewayUrls(env);
  const statuses = {};

  await Promise.all(
    CONNECTOR_NAMES.map(async (name) => {
      const url = urls[name];
      if (!url) {
        statuses[name] = { url: null, live: false, reason: 'no gateway configured on this Sprite' };
        return;
      }
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), probeTimeoutMs);
        // Health probe. No Authorization header on purpose — the gateway owns the keys.
        const res = await fetch(`${url.replace(/\/$/, '')}/health`, {
          method: 'GET',
          signal: controller.signal,
        });
        clearTimeout(timer);
        statuses[name] = {
          url,
          live: res.ok,
          reason: res.ok ? 'gateway reachable' : `gateway responded with HTTP ${res.status}`,
        };
      } catch (err) {
        statuses[name] = { url, live: false, reason: `gateway unreachable: ${err.message}` };
      }
    }),
  );

  return statuses;
}

/**
 * Call a gateway. The Sprite never attaches credentials — the gateway does.
 * Returns { ok, status, data } or { ok: false, status, error }.
 * Pass `raw: true` with a Buffer/Uint8Array body (e.g. audio bytes) to send
 * it untouched instead of JSON-encoded.
 */
export async function callGateway(gatewayStatus, path, { method = 'POST', body, headers = {}, timeoutMs = 20000, raw = false } = {}) {
  if (!gatewayStatus?.url || !gatewayStatus.live) {
    return { ok: false, status: 'offline', error: gatewayStatus?.reason || 'gateway offline' };
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(`${gatewayStatus.url.replace(/\/$/, '')}${path}`, {
      method,
      headers: raw ? headers : { 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
      signal: controller.signal,
      // NOTE: deliberately no Authorization header. Keys stay at the gateway.
    });
    clearTimeout(timer);
    if (!res.ok) {
      return { ok: false, status: res.status, error: `gateway returned HTTP ${res.status}` };
    }
    const data = await res.json().catch(() => null);
    return { ok: true, status: res.status, data };
  } catch (err) {
    return { ok: false, status: 'error', error: err.message };
  }
}
