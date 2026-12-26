# ---- 1단계: DWG → DXF 변환기 LibreDWG (GPLv3, 별도 실행 파일로만 호출) ----
FROM python:3.13-slim AS libredwg
RUN apt-get update && apt-get install -y --no-install-recommends build-essential cmake git ca-certificates && rm -rf /var/lib/apt/lists/*
RUN git init -q /src && cd /src && git remote add origin https://github.com/LibreDWG/libredwg.git \
 && git fetch -q --depth 1 origin a8ccb1f314d9feb2215be67d1f6f2a3d64b2c9a0 && git checkout -q FETCH_HEAD \
 && cmake -S /src -B /build -DCMAKE_BUILD_TYPE=Release -DLIBREDWG_DISABLE_JSON=ON -DDISABLE_WERROR=ON \
 && cmake --build /build -j2 --target dwg2dxf dwgread \
 && mkdir -p /opt/libredwg/bin /opt/libredwg/lib && cp /build/dwg2dxf /build/dwgread /opt/libredwg/bin/ \
 && (find /build -name "libredwg*.so*" -exec cp -P {} /opt/libredwg/lib/ \; || true) && cp /src/COPYING /opt/libredwg/COPYING

# ---- 2단계: 화면 ----
FROM node:22-slim AS web
WORKDIR /w
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --legacy-peer-deps
COPY frontend ./
RUN npm run build

# ---- 3단계: 서버 ----
FROM python:3.13-slim
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-kor libglib2.0-0 && rm -rf /var/lib/apt/lists/*
COPY --from=libredwg /opt/libredwg /opt/libredwg
ENV LD_LIBRARY_PATH=/opt/libredwg/lib PATH=/opt/libredwg/bin:$PATH OMP_THREAD_LIMIT=1 PYTHONUNBUFFERED=1
RUN dwg2dxf --version
WORKDIR /app
COPY backend/requirements.txt backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt
COPY backend backend
COPY samples/example samples/example
COPY --from=web /w/dist frontend/dist
ENV DATA_DIR=/data
EXPOSE 8000
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --app-dir backend --proxy-headers --forwarded-allow-ips='*'"]
