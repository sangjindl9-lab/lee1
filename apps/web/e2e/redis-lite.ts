// 테스트에서 속도 제한 키를 지우는 데만 쓰는 아주 작은 Redis 클라이언트(의존성 추가 없이 RESP 직접 전송).
import { createConnection } from 'node:net';

export function createClient(url: string) {
  const u = new URL(url);
  const send = (args: string[]): Promise<string> => new Promise((resolve, reject) => {
    const s = createConnection({ host: u.hostname, port: Number(u.port || 6379) });
    let buf = '';
    s.on('data', (d) => { buf += d.toString('utf8'); });
    s.on('error', reject);
    s.on('connect', () => {
      s.write(`*${args.length}\r\n` + args.map((a) => `$${Buffer.byteLength(a)}\r\n${a}\r\n`).join(''));
      setTimeout(() => { s.end(); resolve(buf); }, 150);
    });
  });
  return {
    async delPattern(pattern: string): Promise<void> {
      const raw = await send(['KEYS', pattern]);
      const keys = raw.split('\r\n').filter((l) => l && !l.startsWith('*') && !l.startsWith('$'));
      if (keys.length) await send(['DEL', ...keys]);
    },
    async set(key: string, value: string): Promise<void> { await send(['SET', key, value, 'EX', '3600']); },
  };
}
