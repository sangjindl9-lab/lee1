#!/bin/bash
# 앱을 빌드해 public/ 에 넣고 새 버전 번호를 매깁니다. 커밋·푸시하면 Railway가 배포하고 exe가 받아갑니다.
set -e
cd "$(dirname "$0")/../app"
npm install --silent
npx vite build
cp vendor/libredwg-web.js vendor/libredwg-web.wasm dist/
cp dist/index.html dist/libredwg-web.js dist/libredwg-web.wasm ../public/
echo "{\"version\":\"$(TZ=Asia/Seoul date +%Y%m%d%H%M)\"}" > ../public/version.json
cat ../public/version.json
