import {
  Inject,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  MICRO_CONFIG,
  MicroConfig,
  MetaService,
  MetricsService,
  JsonLogger,
  REDIS_CLIENT,
} from '@app/common';
import Redis from 'ioredis';
import { Counter, Gauge } from 'prom-client';

export class NoLeaderException extends ServiceUnavailableException {
  constructor(leaderHint: string | null) {
    super({ error: 'NO_SOY_LIDER', message: 'NO_SOY_LIDER', leaderHint });
  }
}
export const RENEW =
  "if redis.call('get',KEYS[1]) == ARGV[1] then return redis.call('pexpire',KEYS[1],ARGV[2]) else return 0 end";
const RELEASE =
  "if redis.call('get',KEYS[1]) == ARGV[1] then return redis.call('del',KEYS[1]) else return 0 end";

@Injectable()
export class LeaseService implements OnModuleInit, OnModuleDestroy {
  epoch = 0;
  leaderHint: string | null = null;
  private ready = false;
  private owned = false;
  // Retained through step-down so a still-live Redis tenure can be renewed
  // without inventing a new fencing epoch. Cleared before a fresh acquisition.
  private tenureEpoch: number | null = null;
  // Local deadlines use a monotonic clock; Redis TTL expiration depends on
  // the Redis server clock, so production Redis hosts still need NTP.
  private validUntil = 0;
  private ticking = false;
  private timer: ReturnType<typeof setInterval>;
  private watchdog: ReturnType<typeof setInterval>;
  private stopped = false;
  private promoting = false;
  // True until the first successful promote of a freshly acquired tenure.
  private countFailover = false;
  readonly logger: JsonLogger;
  private prepare: () => Promise<void> = async () => undefined;
  readonly leaderMetric: Gauge;
  readonly epochMetric: Gauge;
  readonly failovers: Counter;
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(MICRO_CONFIG) readonly config: MicroConfig,
    private readonly meta: MetaService,
    metrics: MetricsService,
  ) {
    if (!redis) throw new Error('caja requires REDIS_ENABLED=true');
    this.logger = new JsonLogger(config?.service, config?.nodeId);
    this.leaderMetric = new Gauge({
      name: 'caja_es_lider',
      help: 'Writable leader',
      registers: [metrics.registry],
    });
    this.epochMetric = new Gauge({
      name: 'caja_epoch',
      help: 'Current fencing epoch',
      registers: [metrics.registry],
    });
    this.failovers = new Counter({
      name: 'caja_failovers_total',
      help: 'Leadership acquisitions',
      registers: [metrics.registry],
    });
    this.leaderMetric.set(0);
    this.epochMetric.set(0);
  }
  setPreparation(prepare: () => Promise<void>) {
    this.prepare = prepare;
  }
  onModuleInit() {
    this.timer = setInterval(() => void this.tick(), 1000);
    this.watchdog = setInterval(() => {
      if (this.owned && performance.now() >= this.validUntil)
        this.stepDown('watchdog: lease vencido localmente');
    }, 50);
    void this.tick();
  }
  get isLeader() {
    return this.ready && this.owned && performance.now() < this.validUntil;
  }
  observeEpoch(epoch: number) {
    if (epoch <= this.epoch) return;
    this.stepDown(`epoch observado mayor (${epoch} > ${this.epoch})`);
    this.epoch = epoch;
    this.epochMetric.set(epoch);
    this.meta.update('follower', epoch);
  }
  stepDown(reason: string) {
    this.logger.warn('caja stepDown', {
      reason,
      epoch: this.epoch,
      tenureEpoch: this.tenureEpoch,
      wasOwned: this.owned,
      wasReady: this.ready,
    });
    this.ready = false;
    this.owned = false;
    this.validUntil = 0;
    this.meta.update('follower', this.epoch);
    this.leaderMetric.set(0);
  }
  async tick() {
    if (this.ticking || this.stopped) return;
    this.ticking = true;
    try {
      if (this.redis.status === 'wait' || this.redis.status === 'end')
        await this.redis.connect();
      if (this.owned) {
        const started = performance.now();
        if (
          Number(
            await this.redis.eval(
              RENEW,
              1,
              'caja:leader',
              this.config.nodeId,
              '3000',
            ),
          ) !== 1
        ) {
          this.stepDown('renew != 1: Redis ya no dice que el lease es nuestro');
          return;
        }
        if (!this.owned || started + 3000 <= performance.now()) {
          this.stepDown(
            !this.owned
              ? 'renovacion: bajada local concurrente'
              : 'renovacion lenta (>= 3000 ms)',
          );
          return;
        }
        this.validUntil = started + 3000;
        // Lease intact but preparation failed earlier: retry without losing it.
        if (!this.ready) void this.promote(this.epoch);
      } else {
        const [leader, observedEpoch] = await Promise.all([
          this.redis.get('caja:leader'),
          this.redis.get('caja:epoch'),
        ]);
        this.leaderHint = leader;
        const epoch = Number(observedEpoch);
        if (Number.isSafeInteger(epoch) && epoch >= 0) {
          this.observeEpoch(epoch);
          this.meta.update('follower', this.epoch);
        }
        if (leader === this.config.nodeId) {
          // Redis still says the key is ours: never let it expire. A local
          // step-down does not delete Redis's lease, so renew (owner-checked)
          // and resume the same tenure without inventing a new epoch.
          const started = performance.now();
          const renewed = Number(
            await this.redis.eval(
              RENEW,
              1,
              'caja:leader',
              this.config.nodeId,
              '3000',
            ),
          );
          if (renewed !== 1 || started + 3000 <= performance.now()) {
            this.stepDown(
              renewed !== 1
                ? 'reanudacion: renew != 1'
                : 'reanudacion: renovacion lenta (>= 3000 ms)',
            );
            return;
          }
          this.owned = true;
          this.validUntil = started + 3000;
          if (this.tenureEpoch !== null && this.tenureEpoch === epoch) {
            void this.promote(epoch);
            return;
          }
          // Key is ours but the epoch of that tenure is unknown (restart or a
          // failure between SET NX and INCR): fence with a fresh epoch, with
          // the lease held continuously (no leaderless gap).
          this.tenureEpoch = null;
          this.epoch = Number(await this.redis.incr('caja:epoch'));
          this.tenureEpoch = this.epoch;
          this.epochMetric.set(this.epoch);
          this.leaderHint = this.config.nodeId;
          this.countFailover = true;
          void this.promote(this.epoch);
          return;
        }
        if (leader !== null) return;
        const started = performance.now();
        if (
          (await this.redis.call(
            'SET',
            'caja:leader',
            this.config.nodeId,
            'NX',
            'PX',
            '3000',
          )) !== 'OK'
        ) {
          this.leaderHint = await this.redis.get('caja:leader');
          return;
        }
        this.owned = true;
        this.tenureEpoch = null;
        this.validUntil = started + 3000;
        this.epoch = Number(await this.redis.incr('caja:epoch'));
        this.tenureEpoch = this.epoch;
        this.epochMetric.set(this.epoch);
        this.leaderHint = this.config.nodeId;
        this.countFailover = true;
        void this.promote(this.epoch);
      }
    } catch (error) {
      this.stepDown(`excepcion en tick: ${(error as Error)?.message}`);
    } finally {
      this.ticking = false;
    }
  }
  private async promote(epoch: number) {
    if (this.promoting) return;
    this.promoting = true;
    try {
      await this.prepare();
      await this.assertOwned(epoch);
      this.ready = true;
      this.meta.update('leader', epoch);
      this.leaderMetric.set(1);
      if (this.countFailover) {
        this.countFailover = false;
        this.failovers.inc();
      }
    } catch (error) {
      // assertOwned already stepped down when the lease was really lost. A
      // failed catch-up must not drop a lease that is still ours: stay
      // not-ready (not writable) and let the next tick retry preparation.
      if (!(error instanceof NoLeaderException))
        this.logger.warn('caja promote/prepare fallo; se reintenta', {
          epoch,
          error: (error as Error)?.message,
        });
    } finally {
      this.promoting = false;
    }
  }
  private async assertOwned(epoch: number) {
    if (epoch !== this.epoch) throw new NoLeaderException(this.leaderHint);
    try {
      if (
        !this.owned ||
        performance.now() >= this.validUntil ||
        epoch !== this.epoch ||
        (await this.redis.get('caja:leader')) !== this.config.nodeId
      )
        throw new Error('Lease lost');
      if (!this.owned || performance.now() >= this.validUntil)
        throw new Error('Lease expired');
    } catch (error) {
      this.stepDown(`assertOwned: ${(error as Error)?.message}`);
      throw new NoLeaderException(this.leaderHint);
    }
  }
  async assertWritable(epoch = this.epoch) {
    if (!this.isLeader) throw new NoLeaderException(this.leaderHint);
    await this.assertOwned(epoch);
  }
  async onModuleDestroy() {
    this.stopped = true;
    clearInterval(this.timer);
    clearInterval(this.watchdog);
    this.stepDown('onModuleDestroy');
    await this.redis
      .eval(RELEASE, 1, 'caja:leader', this.config.nodeId)
      .catch(() => undefined);
  }
}
