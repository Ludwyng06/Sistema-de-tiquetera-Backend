import { CircuitBreaker } from './resilience';
import { LeaderDiscovery, NodeMeta, Upstream } from './upstreams.service';

describe('caja leader discovery', () => {
  const node = (id: string) => {
    const instance = new Upstream(
      'caja',
      id,
      `http://${id}:3000`,
      new CircuitBreaker(),
    );
    instance.healthy = true;
    return instance;
  };
  const meta = (
    instance: Upstream,
    role: 'leader' | 'follower',
    epoch: number,
  ): NodeMeta => {
    instance.role = role;
    instance.epoch = epoch;
    return { service: 'caja', nodeId: instance.nodeId, role, epoch };
  };
  it('fails closed while leader is absent and measures failover from the first failed request', () => {
    const changed = jest.fn();
    const discovery = new LeaderDiscovery(changed);
    const a = node('caja-1');
    const b = node('caja-2');
    discovery.update(
      [
        { node: a, meta: meta(a, 'leader', 1) },
        { node: b, meta: meta(b, 'follower', 1) },
      ],
      100,
      100,
    );
    expect(discovery.leader).toBe(a);
    discovery.failed(a, 500);
    discovery.update(
      [{ node: a }, { node: b, meta: meta(b, 'follower', 1) }],
      700,
      800,
    );
    expect(discovery.leader).toBeUndefined();
    discovery.update(
      [{ node: a }, { node: b, meta: meta(b, 'leader', 2) }],
      2000,
      2100,
    );
    expect(discovery.leader).toBe(b);
    expect(changed).toHaveBeenLastCalledWith(b, 1600);
  });
  it('chooses the highest epoch, refuses ambiguous equal epochs, and ignores unhealthy leaders', () => {
    const discovery = new LeaderDiscovery(jest.fn());
    const a = node('caja-1');
    const b = node('caja-2');
    discovery.update([
      { node: a, meta: meta(a, 'leader', 1) },
      { node: b, meta: meta(b, 'leader', 2) },
    ]);
    expect(discovery.leader).toBe(b);
    discovery.update([
      { node: a, meta: meta(a, 'leader', 2) },
      { node: b, meta: meta(b, 'leader', 2) },
    ]);
    expect(discovery.leader).toBeUndefined();
    a.healthy = false;
    b.healthy = false;
    discovery.update([
      { node: a, meta: meta(a, 'leader', 3) },
      { node: b, meta: meta(b, 'follower', 3) },
    ]);
    expect(discovery.leader).toBeUndefined();
  });
  it('emits another election when the same node returns at a newer epoch', () => {
    const changed = jest.fn();
    const discovery = new LeaderDiscovery(changed);
    const a = node('caja-1');
    discovery.update([{ node: a, meta: meta(a, 'leader', 1) }]);
    discovery.update([{ node: a, meta: meta(a, 'leader', 2) }]);
    expect(changed).toHaveBeenCalledTimes(2);
  });
});
