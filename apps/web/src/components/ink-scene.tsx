/** 수묵 능선과 달. 먼 산일수록 옅고, 산자락은 안개에 풀린다. 정적 그림이라 저사양·모션 감소에서도 같다. */
export function InkScene({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 1440 760" preserveAspectRatio="xMidYMax slice" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="ridge-far" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2a3a5a" /><stop offset="0.55" stopColor="#1b2740" /><stop offset="1" stopColor="#101827" /></linearGradient>
        <linearGradient id="ridge-mid" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1e2b47" /><stop offset="0.6" stopColor="#141e34" /><stop offset="1" stopColor="#101827" /></linearGradient>
        <linearGradient id="ridge-near" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#0e1628" /><stop offset="1" stopColor="#0b1120" /></linearGradient>
        <radialGradient id="moon" cx="0.42" cy="0.4" r="0.7"><stop offset="0" stopColor="#f7f3ea" /><stop offset="1" stopColor="#e6dcc3" /></radialGradient>
      </defs>
      <circle cx="1052" cy="268" r="176" fill="url(#moon)" />
      {/* 먼 산: 뾰족한 봉우리가 이어진 능선 */}
      <path d="M0 470 L70 440 Q120 418 150 432 L210 392 Q236 376 258 394 L330 356 Q352 344 372 362 L430 410 Q470 438 520 420 L590 372 Q612 358 634 376 L700 330 Q724 314 746 334 L820 392 Q860 420 900 404 L960 362 Q984 346 1008 366 L1080 420 Q1120 446 1160 430 L1230 384 Q1254 368 1278 388 L1350 436 Q1396 462 1440 444 L1440 760 L0 760 Z" fill="url(#ridge-far)" />
      {/* 가운데 산 */}
      <path d="M0 590 L90 548 Q124 532 152 548 L236 500 Q262 486 286 504 L372 556 Q416 580 462 562 L548 506 Q576 490 602 510 L700 574 Q748 600 800 580 L884 528 Q912 512 938 532 L1030 590 Q1080 616 1132 596 L1210 548 Q1238 532 1266 552 L1350 600 Q1398 622 1440 606 L1440 760 L0 760 Z" fill="url(#ridge-mid)" />
      {/* 앞 언덕: 화면의 땅 */}
      <path d="M0 704 Q180 664 380 684 Q560 700 760 668 Q960 640 1160 688 Q1320 722 1440 690 L1440 760 L0 760 Z" fill="url(#ridge-near)" />
    </svg>
  );
}
