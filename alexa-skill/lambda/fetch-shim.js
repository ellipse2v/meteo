// Minimal fetch for Node runtimes older than 18 (the site modules call the global fetch).
// Only what the site uses: GET, redirects, ok/status/json()/text(), with a timeout.
const https = require('https');
const http = require('http');

function shimFetch(url, opts = {}, redirects = 3) {
    const timeoutMs = opts.timeoutMs || 6000;
    return new Promise((resolve, reject) => {
        const u = new URL(url);
        const req = (u.protocol === 'http:' ? http : https).get(u, { headers: { 'User-Agent': 'ma-meteo-skill' } }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
                res.resume();
                resolve(shimFetch(new URL(res.headers.location, u).href, opts, redirects - 1));
                return;
            }
            let body = '';
            res.setEncoding('utf8');
            res.on('data', (c) => { body += c; });
            res.on('end', () => resolve({
                ok: res.statusCode >= 200 && res.statusCode < 300,
                status: res.statusCode,
                text: async () => body,
                json: async () => JSON.parse(body),
            }));
        });
        req.on('error', reject);
        req.setTimeout(timeoutMs, () => req.destroy(new Error(`${u.host} ne répond pas`)));
    });
}

function install() {
    if (typeof globalThis.fetch !== 'function') globalThis.fetch = shimFetch;
}

module.exports = { shimFetch, install };
