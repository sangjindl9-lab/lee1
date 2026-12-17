// 저장소 루트의 .env 를 읽는다(이미 설정된 환경변수는 덮어쓰지 않는다).
import { config } from 'dotenv';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

function findRootEnv(): string | null {
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return join(dir, '.env');
    dir = dirname(dir);
  }
  return null;
}
const p = findRootEnv();
if (p && existsSync(p)) config({ path: p, quiet: true });
