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
  private validUntil = 0;
  private ticking = false;
  private timer: ReturnType<typeof setInterval>;
  private watchdog: ReturnType<typeof setInterval>;
  private stopped = false;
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
      if (Date.now() >= this.validUntil) this.stepDown();
    }, 50);
    void this.tick();
  }
  get isLeader() {
    return this.ready && this.owned && Date.now() < this.validUntil;
  }
  observeEpoch(epoch: number) {
    if (epoch <= this.epoch) return;
    this.stepDown();
    this.epoch = epoch;
    this.epochMetric.set(epoch);
    this.meta.update('follower', epoch);
  }
  stepDown() {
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
        const started = Date.now();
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
          this.stepDown();
          return;
        }
        if (!this.owned || started + 3000 <= Date.now()) {
          this.stepDown();
          return;
        }
        this.validUntil = started + 3000;
      } else {
        const started = Date.now();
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
        this.validUntil = started + 3000;
        this.epoch = Number(await this.redis.incr('caja:epoch'));
        this.epochMetric.set(this.epoch);
        this.leaderHint = this.config.nodeId;
        void this.promote(this.epoch);
      }
    } catch {
      this.stepDown();
    } finally {
      this.ticking = false;
    }
  }
  private async promote(epoch: number) {
    try {
      await this.prepare();
      await this.assertOwned(epoch);
      this.ready = true;
      this.meta.update('leader', epoch);
      this.leaderMetric.set(1);
      this.failovers.inc();
    } catch {
      if (epoch === this.epoch) this.stepDown();
    }
  }
  private async assertOwned(epoch: number) {
    if (epoch !== this.epoch) throw new NoLeaderException(this.leaderHint);
    try {
      if (
        !this.owned ||
        Date.now() >= this.validUntil ||
        epoch !== this.epoch ||
        (await this.redis.get('caja:leader')) !== this.config.nodeId
      )
        throw new Error('Lease lost');
      if (!this.owned || Date.now() >= this.validUntil)
        throw new Error('Lease expired');
    } catch {
      this.stepDown();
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
    this.stepDown();
    await this.redis
      .eval(RELEASE, 1, 'caja:leader', this.config.nodeId)
      .catch(() => undefined);
  }
}
