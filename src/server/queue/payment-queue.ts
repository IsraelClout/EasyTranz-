import crypto from 'crypto';
import { Transaction } from '../../types/index.ts';

export type JobPriority = 'CRITICAL' | 'HIGH' | 'NORMAL' | 'LOW';
export type JobStatus = 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'RETRYING' | 'DEAD_LETTER';

export interface QueueJob<T = any> {
  id: string;
  type: 'PAYMENT_VERIFICATION' | 'LEDGER_POSTING' | 'WEBHOOK_DELIVERY' | 'OUTBOX_DISPATCH' | 'NOTIFICATION_DISPATCH' | 'SETTLEMENT_BATCH';
  priority: JobPriority;
  status: JobStatus;
  payload: T;
  idempotencyKey?: string;
  attempts: number;
  maxAttempts: number;
  backoffMs: number;
  nextRunAt: number;
  createdAt: number;
  processedAt?: number;
  completedAt?: number;
  lastError?: string;
}

export interface OutboxEvent {
  id: string;
  aggregateType: 'TRANSACTION' | 'SETTLEMENT' | 'SECURITY_EVENT';
  aggregateId: string;
  eventType: 'TRANSACTION_CREATED' | 'TRANSACTION_SUCCESSFUL' | 'TRANSACTION_FAILED' | 'REFUND_PROCESSED' | 'SETTLEMENT_REQUESTED';
  payload: Record<string, any>;
  status: 'PENDING' | 'PUBLISHED' | 'FAILED';
  attempts: number;
  createdAt: string;
  publishedAt?: string;
}

export class PaymentQueueService {
  private queue: Map<string, QueueJob> = new Map();
  private deadLetterQueue: Map<string, QueueJob> = new Map();
  private outbox: OutboxEvent[] = [];
  private isProcessing = false;
  private workerInterval: NodeJS.Timeout | null = null;
  private concurrencyLimit = 10;
  private activeJobsCount = 0;
  private jobHandlers: Map<QueueJob['type'], (payload: any) => Promise<void>> = new Map();

  // Telemetry metrics
  public metrics = {
    totalEnqueued: 0,
    totalCompleted: 0,
    totalFailed: 0,
    totalRetried: 0,
    totalDeadLettered: 0,
    avgProcessingTimeMs: 0,
  };

  constructor() {
    this.startWorker();
  }

  public enqueue<T>(params: {
    type: QueueJob['type'];
    payload: T;
    priority?: JobPriority;
    maxAttempts?: number;
    backoffMs?: number;
    idempotencyKey?: string;
  }): QueueJob<T> {
    // Prevent duplicate enqueuing if idempotency key exists
    if (params.idempotencyKey) {
      for (const existing of this.queue.values()) {
        if (existing.idempotencyKey === params.idempotencyKey && existing.status !== 'FAILED') {
          return existing as QueueJob<T>;
        }
      }
    }

    const job: QueueJob<T> = {
      id: `job_${crypto.randomBytes(8).toString('hex')}`,
      type: params.type,
      priority: params.priority || 'NORMAL',
      status: 'QUEUED',
      payload: params.payload,
      idempotencyKey: params.idempotencyKey,
      attempts: 0,
      maxAttempts: params.maxAttempts || 5,
      backoffMs: params.backoffMs || 1000,
      nextRunAt: Date.now(),
      createdAt: Date.now(),
    };

    this.queue.set(job.id, job);
    this.metrics.totalEnqueued++;
    return job;
  }

  /**
   * Transactional Outbox Pattern:
   * Records critical domain events atomically alongside financial operations
   */
  public recordOutboxEvent(event: Omit<OutboxEvent, 'id' | 'status' | 'attempts' | 'createdAt'>): OutboxEvent {
    const outboxItem: OutboxEvent = {
      id: `outbox_${crypto.randomBytes(8).toString('hex')}`,
      ...event,
      status: 'PENDING',
      attempts: 0,
      createdAt: new Date().toISOString(),
    };

    this.outbox.push(outboxItem);

    // Enqueue background dispatch job immediately
    this.enqueue({
      type: 'OUTBOX_DISPATCH',
      priority: 'HIGH',
      payload: { outboxId: outboxItem.id },
      idempotencyKey: `outbox_${outboxItem.id}`,
    });

    return outboxItem;
  }

  public getPendingOutboxEvents(): OutboxEvent[] {
    return this.outbox.filter((e) => e.status === 'PENDING');
  }

  public markOutboxPublished(outboxId: string): void {
    const item = this.outbox.find((e) => e.id === outboxId);
    if (item) {
      item.status = 'PUBLISHED';
      item.publishedAt = new Date().toISOString();
    }
  }

  public getQueueDepth(): { queued: number; processing: number; dlq: number; outboxPending: number } {
    let queued = 0;
    let processing = 0;

    for (const job of this.queue.values()) {
      if (job.status === 'QUEUED' || job.status === 'RETRYING') queued++;
      if (job.status === 'PROCESSING') processing++;
    }

    const outboxPending = this.outbox.filter((o) => o.status === 'PENDING').length;

    return {
      queued,
      processing,
      dlq: this.deadLetterQueue.size,
      outboxPending,
    };
  }

  public getDeadLetterJobs(): QueueJob[] {
    return Array.from(this.deadLetterQueue.values());
  }

  public retryDeadLetterJob(jobId: string): boolean {
    const job = this.deadLetterQueue.get(jobId);
    if (!job) return false;

    this.deadLetterQueue.delete(jobId);
    job.status = 'QUEUED';
    job.attempts = 0;
    job.nextRunAt = Date.now();
    this.queue.set(job.id, job);
    return true;
  }

  /**
   * Background Worker Loop
   */
  private startWorker() {
    if (this.workerInterval) return;

    this.workerInterval = setInterval(() => {
      this.processNextJobs();
    }, 250);
  }

  public stopWorker() {
    if (this.workerInterval) {
      clearInterval(this.workerInterval);
      this.workerInterval = null;
    }
  }

  private async processNextJobs() {
    if (this.isProcessing) return;
    this.isProcessing = true;

    try {
      const now = Date.now();
      const readyJobs: QueueJob[] = [];

      for (const job of this.queue.values()) {
        if ((job.status === 'QUEUED' || job.status === 'RETRYING') && job.nextRunAt <= now) {
          readyJobs.push(job);
        }
      }

      // Sort by Priority (CRITICAL > HIGH > NORMAL > LOW) then by creation time
      const priorityWeights: Record<JobPriority, number> = {
        CRITICAL: 4,
        HIGH: 3,
        NORMAL: 2,
        LOW: 1,
      };

      readyJobs.sort((a, b) => {
        const weightDiff = priorityWeights[b.priority] - priorityWeights[a.priority];
        return weightDiff !== 0 ? weightDiff : a.createdAt - b.createdAt;
      });

      const availableSlots = this.concurrencyLimit - this.activeJobsCount;
      const jobsToRun = readyJobs.slice(0, Math.max(0, availableSlots));

      for (const job of jobsToRun) {
        this.executeJob(job);
      }
    } finally {
      this.isProcessing = false;
    }
  }

  private async executeJob(job: QueueJob) {
    this.activeJobsCount++;
    job.status = 'PROCESSING';
    job.processedAt = Date.now();
    job.attempts++;

    const startTime = Date.now();

    try {
      // Simulate/Execute job handler based on type
      await this.handleJobPayload(job);

      // Succeeded
      job.status = 'COMPLETED';
      job.completedAt = Date.now();
      this.queue.delete(job.id);
      this.metrics.totalCompleted++;

      const duration = Date.now() - startTime;
      this.metrics.avgProcessingTimeMs = Math.round(
        (this.metrics.avgProcessingTimeMs * 0.9) + (duration * 0.1)
      );
    } catch (err: any) {
      job.lastError = err.message || 'Worker processing failed';

      if (job.attempts < job.maxAttempts) {
        job.status = 'RETRYING';
        this.metrics.totalRetried++;
        // Exponential backoff with jitter: backoff * 2^(attempts-1) + jitter
        const jitter = Math.floor(Math.random() * 200);
        const delay = job.backoffMs * Math.pow(2, job.attempts - 1) + jitter;
        job.nextRunAt = Date.now() + Math.min(delay, 60000); // max 60s
      } else {
        // Move to Dead Letter Queue (DLQ)
        job.status = 'DEAD_LETTER';
        this.queue.delete(job.id);
        this.deadLetterQueue.set(job.id, job);
        this.metrics.totalFailed++;
        this.metrics.totalDeadLettered++;
      }
    } finally {
      this.activeJobsCount = Math.max(0, this.activeJobsCount - 1);
    }
  }

  public registerHandler(type: QueueJob['type'], handler: (payload: any) => Promise<void>): void {
    this.jobHandlers.set(type, handler);
  }

  private async handleJobPayload(job: QueueJob): Promise<void> {
    const registeredHandler = this.jobHandlers.get(job.type);
    if (registeredHandler) {
      await registeredHandler(job.payload);
      if (job.type === 'OUTBOX_DISPATCH' && job.payload?.outboxId) {
        this.markOutboxPublished(job.payload.outboxId);
      }
      return;
    }

    switch (job.type) {
      case 'OUTBOX_DISPATCH': {
        const { outboxId } = job.payload;
        this.markOutboxPublished(outboxId);
        break;
      }
      case 'PAYMENT_VERIFICATION':
      case 'WEBHOOK_DELIVERY':
      case 'NOTIFICATION_DISPATCH':
      case 'LEDGER_POSTING':
      case 'SETTLEMENT_BATCH':
        break;
    }
  }
}

export const paymentQueue = new PaymentQueueService();
