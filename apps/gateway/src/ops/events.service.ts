import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Subject } from 'rxjs';

export type OpsEventType =
  | 'leader_changed'
  | 'instance_down'
  | 'instance_up'
  | 'circuit_opened'
  | 'circuit_closed'
  | 'chaos_action'
  | 'queue_backlog';
export interface OpsEvent {
  type: OpsEventType;
  at: string;
  service: string;
  nodeId: string;
  message: string;
  epoch?: number;
  durationMs?: number;
}
@Injectable()
export class EventsService implements OnModuleDestroy {
  readonly events = new Subject<OpsEvent>();
  emit(event: Omit<OpsEvent, 'at'>) {
    this.events.next({ ...event, at: new Date().toISOString() });
  }
  onModuleDestroy() {
    this.events.complete();
  }
}
