import { CircuitBreaker, IpRateLimiter, RoundRobin } from './resilience';

describe('gateway routing resilience', () => {
  it('rotates only over healthy nodes and skips an open circuit', () => {
    const a = { healthy: true, circuit: new CircuitBreaker() };
    const b = { healthy: false, circuit: new CircuitBreaker() };
    const c = { healthy: true, circuit: new CircuitBreaker() };
    const robin = new RoundRobin<typeof a>();
    expect(robin.next([a, b, c])).toBe(a);
    expect(robin.next([a, b, c])).toBe(c);
    expect(robin.next([a, b, c])).toBe(a);
    for (let i = 0; i < 5; i++) a.circuit.complete(false, 100);
    expect(robin.next([a, b, c], new Set(), 200)).toBe(c);
    expect(robin.next([a, b, c], new Set([c]), 200)).toBeUndefined();
  });
  it('opens after five consecutive failures, admits one probe after 5s, and recovers', () => {
    const transitions: string[] = [];
    const circuit = new CircuitBreaker((state) => transitions.push(state));
    for (let i = 0; i < 4; i++) circuit.complete(false, 100);
    expect(circuit.state).toBe('closed');
    circuit.complete(false, 100);
    expect(circuit.acquire(5099)).toBe(false);
    expect(circuit.acquire(5100)).toBe(true);
    expect(circuit.acquire(5100)).toBe(false);
    circuit.complete(true, 5101);
    expect(circuit.state).toBe('closed');
    expect(transitions).toEqual(['open', 'half-open', 'closed']);
    circuit.complete(false, 5102);
    expect(circuit.state).toBe('closed');
  });
  it('opens with 50% failures only after ten samples, and reopens on a failed probe', () => {
    const circuit = new CircuitBreaker();
    for (let i = 0; i < 9; i++) circuit.complete(i % 2 === 0, 100);
    expect(circuit.state).toBe('closed');
    circuit.complete(false, 100);
    expect(circuit.state).toBe('open');
    circuit.acquire(5100);
    circuit.complete(false, 5101);
    expect(circuit.state).toBe('open');
    expect(circuit.acquire(10100)).toBe(false);
    expect(circuit.acquire(10101)).toBe(true);
  });
  it('enforces the per-IP budget, isolates clients, and resets after one second', () => {
    const limiter = new IpRateLimiter(2);
    expect(limiter.take('a', 0).allowed).toBe(true);
    expect(limiter.take('a', 100).allowed).toBe(true);
    expect(limiter.take('a', 200)).toEqual({ allowed: false, retryAfter: 1 });
    expect(limiter.take('b', 200).allowed).toBe(true);
    expect(limiter.take('a', 1000).allowed).toBe(true);
    limiter.prune(2001);
    expect(limiter.take('b', 2001).allowed).toBe(true);
  });
});
