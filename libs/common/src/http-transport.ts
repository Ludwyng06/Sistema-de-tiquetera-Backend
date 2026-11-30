import * as http from 'node:http';
import * as https from 'node:https';
import { cachedLookup } from './dns-cache';

// Buffered HTTP transport; HttpClient owns deadlines, retry and credentials.
// Keep the original host in URLs/headers/TLS while reusing DNS and sockets.
export class PooledHttpTransport {
  private readonly lookup = cachedLookup();
  private readonly httpAgent = new http.Agent({
    keepAlive: true,
    maxSockets: 8,
    maxTotalSockets: 128,
    maxFreeSockets: 8,
    lookup: this.lookup,
  });
  private readonly httpsAgent = new https.Agent({
    keepAlive: true,
    maxSockets: 8,
    maxTotalSockets: 128,
    maxFreeSockets: 8,
    lookup: this.lookup,
  });
  close() {
    this.httpAgent.destroy();
    this.httpsAgent.destroy();
  }
  fetch(url: string, init: RequestInit = {}): Promise<Response> {
    const target = new URL(url);
    if (!['http:', 'https:'].includes(target.protocol))
      return Promise.reject(new Error('Unsupported HTTP protocol'));
    const transport = target.protocol === 'https:' ? https : http;
    const headers: Record<string, string> = {};
    new Headers(init.headers).forEach((value, key) => {
      headers[key] = value;
    });
    return new Promise((resolve, reject) => {
      const outgoing = transport.request(
        target,
        {
          method: init.method,
          headers,
          agent:
            target.protocol === 'https:' ? this.httpsAgent : this.httpAgent,
          signal: init.signal ?? undefined,
        },
        (incoming) => {
          const chunks: Buffer[] = [];
          incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
          incoming.once('error', reject);
          incoming.once('aborted', () =>
            reject(new Error('Upstream response aborted')),
          );
          incoming.once('end', () => {
            try {
              const responseHeaders = new Headers();
              for (const [key, value] of Object.entries(incoming.headers)) {
                if (Array.isArray(value))
                  for (const item of value) responseHeaders.append(key, item);
                else if (value !== undefined) responseHeaders.set(key, value);
              }
              const status = incoming.statusCode ?? 502;
              const data = Buffer.concat(chunks);
              resolve(
                new Response(
                  [204, 205, 304].includes(status) || init.method === 'HEAD'
                    ? null
                    : (data.buffer.slice(
                        data.byteOffset,
                        data.byteOffset + data.byteLength,
                      ) as ArrayBuffer),
                  {
                    status,
                    statusText: incoming.statusMessage,
                    headers: responseHeaders,
                  },
                ),
              );
            } catch (error) {
              reject(error);
            }
          });
        },
      );
      outgoing.once('error', reject);
      outgoing.end(init.body);
    });
  }
}
