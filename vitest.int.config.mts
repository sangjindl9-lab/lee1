import { defineConfig } from 'vitest/config';

// 통합 시험: 실제 PostgreSQL(kdna_test)·Redis 를 쓴다. 파일을 순서대로 하나씩 실행한다.
export default defineConfig({
  test: { include: ['packages/**/*.int.test.ts'], testTimeout: 60000, hookTimeout: 120000, fileParallelism: false },
});
