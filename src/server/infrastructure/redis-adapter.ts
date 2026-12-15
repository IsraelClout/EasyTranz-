import net from 'net';
import tls from 'tls';
import crypto from 'crypto';
import type { DistributedCacheAdapter } from '../security/distributed-rate-limiter.ts';

interface PendingCommand {
  resolve: (value: any) => void;
  reject: (reason?: any) => void;
}

/**
 * Lightweight zero-dependency Redis RESP2 client supporting redis:// and rediss://.
 * Enables horizontal multi-instance synchronization for rate limits, sessions, locks, and replay protection.
 */
export class RedisRespClient implements DistributedCacheAdapter {
  private url: URL;
  private socket: net.Socket | tls.TLSSocket | null = null;
  private buffer: Buffer = Buffer.alloc(0);
  private pending: PendingCommand[] = [];
  private connected = false;
  private connecting: Promise<void> | null = null;

  constructor(redisUrl: string) {
    this.url = new URL(redisUrl);
  }

  public async connect(): Promise<void> {
    if (this.connected && this.socket && !this.socket.destroyed) return;
    if (this.connecting) return this.connecting;

    this.connecting = new Promise<void>((resolve, reject) => {
      const port = this.url.port ? Number(this.url.port) : 6379;
      const host = this.url.hostname || '127.0.0.1';
      const useTls = this.url.protocol === 'rediss:';

      const onError = (err: Error) => {
        this.connected = false;
        this.connecting = null;
        reject(err);
      };

      const sock = useTls
        ? tls.connect({ host, port, servername: host, rejectUnauthorized: true })
        : net.connect({ host, port });

      sock.setTimeout(5000);
      sock.once('error', onError);

      sock.once('connect', async () => {
        sock.removeListener('error', onError);
        this.socket = sock;
        this.connected = true;
        this.bindSocketListeners(sock);

        try {
          const password = decodeURIComponent(this.url.password || '');
          const username = decodeURIComponent(this.url.username || '');
          if (password) {
            if (username && username !== 'default') {
              await this.command('AUTH', username, password);
            } else {
              await this.command('AUTH', password);
            }
          }
          const dbIndex = this.url.pathname?.replace(/^\//, '');
          if (dbIndex && /^\d+$/.test(dbIndex) && dbIndex !== '0') {
            await this.command('SELECT', dbIndex);
          }
          this.connecting = null;
          resolve();
        } catch (authErr) {
          this.connected = false;
          this.connecting = null;
          sock.destroy();
          reject(authErr);
        }
      });
    });

    return this.connecting;
  }

  private bindSocketListeners(sock: net.Socket | tls.TLSSocket): void {
    sock.on('data', (chunk: Buffer) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      this.drainBuffer();
    });
    sock.on('error', (err) => {
      this.connected = false;
      while (this.pending.length > 0) {
        this.pending.shift()?.reject(err);
      }
    });
    sock.on('close', () => {
      this.connected = false;
      this.socket = null;
      while (this.pending.length > 0) {
        this.pending.shift()?.reject(new Error('Redis connection closed'));
      }
    });
  }

  private drainBuffer(): void {
    while (this.pending.length > 0) {
      const parsed = this.tryParseResp(this.buffer, 0);
      if (!parsed) break;
      this.buffer = this.buffer.subarray(parsed.nextOffset);
      const item = this.pending.shift()!;
      if (parsed.isError) {
        item.reject(new Error(String(parsed.value)));
      } else {
        item.resolve(parsed.value);
      }
    }
  }

  private tryParseResp(buf: Buffer, offset: number): { value: any; nextOffset: number; isError?: boolean } | null {
    if (offset >= buf.length) return null;
    const prefix = String.fromCharCode(buf[offset]);
    const crlf = buf.indexOf('\r\n', offset);
    if (crlf === -1) return null;

    const line = buf.subarray(offset + 1, crlf).toString('utf8');
    if (prefix === '+') return { value: line, nextOffset: crlf + 2 };
    if (prefix === '-') return { value: line, nextOffset: crlf + 2, isError: true };
    if (prefix === ':') return { value: parseInt(line, 10), nextOffset: crlf + 2 };
    if (prefix === '$') {
      const len = parseInt(line, 10);
      if (len === -1) return { value: null, nextOffset: crlf + 2 };
      const start = crlf + 2;
      const end = start + len;
      if (buf.length < end + 2) return null;
      return { value: buf.subarray(start, end).toString('utf8'), nextOffset: end + 2 };
    }
    if (prefix === '*') {
      const count = parseInt(line, 10);
      if (count === -1) return { value: null, nextOffset: crlf + 2 };
      let cursor = crlf + 2;
      const arr: any[] = [];
      for (let i = 0; i < count; i++) {
        const elem = this.tryParseResp(buf, cursor);
        if (!elem) return null;
        arr.push(elem.value);
        cursor = elem.nextOffset;
      }
      return { value: arr, nextOffset: cursor };
    }
    return null;
  }

  public async command(...args: (string | number)[]): Promise<any> {
    await this.connect();
    if (!this.socket || this.socket.destroyed) {
      throw new Error('Redis socket unavailable');
    }

    const parts: Buffer[] = [Buffer.from(`*${args.length}\r\n`, 'utf8')];
    for (const arg of args) {
      const str = String(arg);
      const byteLen = Buffer.byteLength(str, 'utf8');
      parts.push(Buffer.from(`$${byteLen}\r\n${str}\r\n`, 'utf8'));
    }

    return new Promise((resolve, reject) => {
      this.pending.push({ resolve, reject });
      this.socket!.write(Buffer.concat(parts));
    });
  }

  public async ping(): Promise<boolean> {
    const res = await this.command('PING');
    return res === 'PONG';
  }

  public async get(key: string): Promise<string | null> {
    const val = await this.command('GET', key);
    return val === null || val === undefined ? null : String(val);
  }

  public async set(key: string, value: string, ttlSec: number): Promise<void> {
    if (ttlSec > 0) {
      await this.command('SET', key, value, 'EX', Math.ceil(ttlSec));
    } else {
      await this.command('SET', key, value);
    }
  }

  public async incr(key: string): Promise<number> {
    const val = await this.command('INCR', key);
    return Number(val);
  }

  public async expire(key: string, ttlSec: number): Promise<void> {
    await this.command('EXPIRE', key, Math.max(1, Math.ceil(ttlSec)));
  }

  public async del(key: string): Promise<void> {
    await this.command('DEL', key);
  }

  public async acquireLock(lockKey: string, ttlMs = 10000): Promise<string | null> {
    const token = crypto.randomBytes(16).toString('hex');
    const res = await this.command('SET', lockKey, token, 'NX', 'PX', Math.max(500, ttlMs));
    return res === 'OK' ? token : null;
  }

  public async releaseLock(lockKey: string, token: string): Promise<void> {
    const current = await this.get(lockKey);
    if (current === token) {
      await this.del(lockKey);
    }
  }

  public close(): void {
    if (this.socket && !this.socket.destroyed) {
      this.socket.end();
    }
    this.connected = false;
  }
}

let sharedRedisClient: RedisRespClient | null = null;

export function isRedisConfigured(): boolean {
  return Boolean(process.env.REDIS_URL && process.env.REDIS_URL.trim().length > 0);
}

export function getSharedRedisClient(): RedisRespClient | null {
  if (!isRedisConfigured()) return null;
  if (!sharedRedisClient) {
    sharedRedisClient = new RedisRespClient(process.env.REDIS_URL!.trim());
  }
  return sharedRedisClient;
}
