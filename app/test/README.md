# 화면 자동 점검

```
npm i -D playwright@1.55   # 저장소에는 넣지 않음(브라우저를 내려받음)
node test/make-samples.mjs      # PDF·DXF·3D 모델(STL/OBJ/GLB) 샘플
node test/make-big-dxf.mjs      # 대용량 DXF(엔티티 19,200) 샘플
node test/run.mjs               # 전체 점검(35개 항목)
node test/bench.mjs --tag=now   # 대용량 도면 열기 시간·프레임 측정
```
결과 화면은 `test/out/*.png`, 저장된 표는 `test/out/qty*.csv`, 점검 결과는 `test/out/results.json`.
