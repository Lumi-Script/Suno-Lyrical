interface AssetFetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface Env {
  ASSETS: AssetFetcher;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Serve the static built library manifest for manifest/rescan requests
    if (url.pathname === '/@library/manifest.json' || url.pathname === '/@library/rescan') {
      const manifestUrl = new URL('/library/manifest.json', url.origin);
      const assetResponse = await env.ASSETS.fetch(new Request(manifestUrl, { method: 'GET' }));

      if (!assetResponse.ok) {
        return new Response(JSON.stringify({ error: 'Library manifest not found' }), {
          status: 404,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        });
      }

      const headers = new Headers(assetResponse.headers);
      headers.set('Content-Type', 'application/json; charset=utf-8');
      headers.set('Cache-Control', 'no-store');

      return new Response(assetResponse.body, {
        status: assetResponse.status,
        headers,
      });
    }

    // Fall back to Cloudflare static assets (including SPA routing)
    return env.ASSETS.fetch(request);
  },
};
