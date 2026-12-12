// 스토어용 스크린샷: 실서비스(eum-esim.com)를 휴대폰 크기로 찍는다.
// 테스트 운영 중에만 보이는 노란 안내 띠는 실운영에서 사라지므로 가린다.
import { chromium } from "playwright";
import fs from "node:fs";
const BASE = "https://eum-esim.com";
const pages = [
  ["1-home", "/"],
  ["2-japan", "/esim/japan"],
  ["3-recommend", "/recommend"],
  ["4-guide", "/guide"],
  ["5-orders", "/orders"],
];
const targets = [
  { dir: "out/ios", w: 430, h: 932, scale: 3, ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 EumEsimApp/1.0" },
  { dir: "out/ipad", w: 1024, h: 1366, scale: 2, ua: "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 EumEsimApp/1.0" },
  { dir: "out/android", w: 360, h: 640, scale: 3, ua: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 EumEsimApp/1.0" },
];
const b = await chromium.launch();
for (const t of targets) {
  fs.mkdirSync(t.dir, { recursive: true });
  const ctx = await b.newContext({ viewport: { width: t.w, height: t.h }, deviceScaleFactor: t.scale, isMobile: true, hasTouch: true, userAgent: t.ua, locale: "ko-KR" });
  const p = await ctx.newPage();
  for (const [name, path] of pages) {
    await p.goto(BASE + path, { waitUntil: "networkidle" });
    await p.addStyleTag({ content: "body > div:first-child.bg-signal, [data-test-banner]{display:none!important}" });
    await p.evaluate(() => {
      const el = [...document.querySelectorAll("div,p")].find((e) => e.children.length === 0 && /테스트 운영 중/.test(e.textContent || ""));
      if (el) (el.closest("div[class*='bg-']") || el).remove();
    });
    await p.waitForTimeout(800);
    await p.screenshot({ path: `${t.dir}/${name}.png` });
  }
  await ctx.close();
}
await b.close();
console.log("done");
