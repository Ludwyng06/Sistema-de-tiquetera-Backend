export type CircuitState = 'closed' | 'open' | 'half-open';

export class CircuitBreaker {
  state: CircuitState = 'closed';
  private results: boolean[] = [];
  private consecutive = 0;
  private openedAt = 0;
  private probing = false;
  constructor(
    private readonly changed: (state: CircuitState) => void = () => undefined,
  ) {}
  private change(state: CircuitState) {
    if (state === this.state) return;
    this.state = state;
    this.changed(state);
  }
  available(now = Date.now()) {
    return (
      this.state === 'closed' ||
      (this.state === 'open' && now - this.openedAt >= 5000) ||
      (this.state === 'half-open' && !this.probing)
    );
  }
  acquire(now = Date.now()) {
    if (!this.available(now)) return false;
    if (this.state === 'open') this.change('half-open');
    if (this.state === 'half-open') this.probing = true;
    return true;
  }
  cancel() {
    this.probing = false;
  }
  complete(ok: boolean, now = Date.now()) {
    if (this.state === 'open') return; // Ignore in-flight completions from before opening.
    if (this.state === 'half-open') {
      this.probing = false;
      if (ok) {
        this.results = [];
        this.consecutive = 0;
        this.change('closed');
      } else {
        this.openedAt = now;
        this.change('open');
      }
      return;
    }
    this.results.push(ok);
    if (this.results.length > 10) this.results.shift();
    this.consecutive = ok ? 0 : this.consecutive + 1;
    if (
      this.consecutive >= 5 ||
      (this.results.length === 10 &&
        this.results.filter((result) => !result).length >= 5)
    ) {
      this.openedAt = now;
      this.change('open');
    }
  }
}

export interface Selectable {
  healthy: boolean;
  circuit: CircuitBreaker;
}
export class RoundRobin<T extends Selectable> {
  private cursor = 0;
  next(
    instances: T[],
    excluded: Set<T> = new Set(),
    now = Date.now(),
  ): T | undefined {
    for (let offset = 0; offset < instances.length; offset++) {
      const index = (this.cursor + offset) % instances.length;
      const instance = instances[index];
      if (
        !excluded.has(instance) &&
        instance.healthy &&
        instance.circuit.acquire(now)
      ) {
        this.cursor = (index + 1) % instances.length;
        return instance;
      }
    }
  }
}

// Fixed one-second windows; remove expired clients to bound idle-client memory.
export class IpRateLimiter {
  private clients = new Map<string, { count: number; until: number }>();
  constructor(readonly limit: number) {}
  take(ip: string, now = Date.now()) {
    let window = this.clients.get(ip);
    if (!window || now >= window.until) {
      window = { count: 0, until: now + 1000 };
      this.clients.set(ip, window);
    }
    window.count++;
    return {
      allowed: window.count <= this.limit,
      retryAfter: Math.max(1, Math.ceil((window.until - now) / 1000)),
    };
  }
  prune(now = Date.now()) {
    for (const [ip, window] of this.clients)
      if (now >= window.until) this.clients.delete(ip);
  }
}
