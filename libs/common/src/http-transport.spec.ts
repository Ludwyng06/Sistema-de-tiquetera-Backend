import * as http from 'node:http';
import { AddressInfo } from 'node:net';
import { PooledHttpTransport } from './http-transport';

describe('pooled service HTTP transport', () => {
  let server: http.Server;
  let transport: PooledHttpTransport;
  let url: string;
  let connections: number;
  beforeEach(async () => {
    connections = 0;
    server = http.createServer((req, res) => {
      if (req.url === '/stall') return;
      if (req.url === '/empty') {
        res.writeHead(204);
        res.end();
        return;
      }
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        res.writeHead(201, {
          'content-type': 'application/json',
          'x-domain': 'test',
        });
        res.end(
          JSON.stringify({
            body: Buffer.concat(chunks).toString(),
            auth: req.headers.authorization,
          }),
        );
      });
    });
    server.on('connection', () => connections++);
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    transport = new PooledHttpTransport();
  });
  afterEach(async () => {
    transport.close();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('preserves body, credentials, status and headers while bounding sockets', async () => {
    const responses = await Promise.all(
      Array.from({ length: 100 }, () =>
        transport.fetch(url, {
          method: 'POST',
          body: '{"ticket":1}',
          headers: { Authorization: 'Bearer test' },
        }),
      ),
    );
    expect(connections).toBeLessThanOrEqual(8);
    expect(responses.every((response) => response.status === 201)).toBe(true);
    expect(responses[0].headers.get('x-domain')).toBe('test');
    await expect(responses[0].json()).resolves.toEqual({
      body: '{"ticket":1}',
      auth: 'Bearer test',
    });
    expect((await transport.fetch(url + '/empty')).status).toBe(204);
  });

  it('cancels an outstanding request through the caller deadline signal', async () => {
    const abort = new AbortController();
    const result = transport.fetch(url + '/stall', { signal: abort.signal });
    abort.abort();
    await expect(result).rejects.toMatchObject({ code: 'ABORT_ERR' });
  });
});
