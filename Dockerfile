# KOREA DNA — web 과 worker 가 같은 이미지를 쓰고 시작 명령만 다르다.
#   web    : pnpm start:web      (배포 전 단계에서 pnpm db:migrate 를 한 번만 실행)
#   worker : pnpm start:worker
# PDF 출력에 Chromium 이 필요해 Playwright 공식 이미지를 쓴다(playwright-core 1.66.0 과 같은 버전).
# 주의: 작성 환경에서 Docker Hub·MCR 접근이 막혀 이 이미지 빌드는 실제로 확인하지 못했다(ACCEPTANCE.md).
FROM node:22-bookworm AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1 PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN npm install -g pnpm@10.28.0 && npx -y playwright-core@1.66.0 install --with-deps chromium && chmod -R a+rx /ms-playwright
WORKDIR /app

FROM base AS build
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
COPY packages/engines/package.json packages/engines/
COPY packages/i18n/package.json packages/i18n/
COPY packages/payments/package.json packages/payments/
RUN pnpm install --frozen-lockfile
COPY . .
# 빌드 시점에는 실제 키가 필요 없다. 형식만 맞는 값을 넣는다(이미지에 남지 않는다).
RUN APP_SECRET=build-time-placeholder-not-a-real-secret-0000 DATABASE_URL=postgresql://x:x@localhost/x REDIS_URL=redis://localhost \
    S3_BUCKET=x S3_ACCESS_KEY_ID=x S3_SECRET_ACCESS_KEY=x SMTP_HOST=localhost pnpm --filter @kdna/web build

FROM base AS run
ENV NODE_ENV=production
COPY --from=build --chown=node:node /app /app
USER node
EXPOSE 3100
CMD ["pnpm", "start:web"]
