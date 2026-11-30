import { promises as dns, LookupAddress, LookupAllOptions } from 'node:dns';
import { LookupFunction } from 'node:net';

// Docker getaddrinfo is expensive under connection bursts. Share in-flight
// lookups and keep successful results briefly; never retain DNS failures.
export function cachedLookup(
  ttlMs = 1000,
  resolve: (
    host: string,
    options: LookupAllOptions,
  ) => Promise<LookupAddress[]> = dns.lookup,
): LookupFunction {
  const cache = new Map<
    string,
    { until: number; result: Promise<LookupAddress[]> }
  >();
  return (host, options, callback) => {
    const key = JSON.stringify([
      host,
      options.family,
      options.hints,
      options.verbatim,
      options.order,
    ]);
    let entry = cache.get(key);
    if (!entry || entry.until <= Date.now()) {
      if (cache.size >= 64) {
        for (const [key, value] of cache)
          if (value.until <= Date.now()) cache.delete(key);
        if (cache.size >= 64) cache.delete(cache.keys().next().value);
      }
      entry = {
        until: Infinity,
        result: resolve(host, { ...options, all: true }),
      };
      cache.set(key, entry);
      const pending = entry;
      void entry.result.then(
        () => {
          pending.until = Date.now() + ttlMs;
        },
        () => {
          if (cache.get(key) === pending) cache.delete(key);
        },
      );
    }
    void entry.result.then(
      (addresses) => {
        if (options.all) callback(null, addresses);
        else callback(null, addresses[0].address, addresses[0].family);
      },
      (error: NodeJS.ErrnoException) => callback(error, ''),
    );
  };
}
