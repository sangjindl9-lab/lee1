#!/bin/bash
# lib-classes/ 만들기: 라이브러리 소스를 GitHub 에서 받아 컴파일한다(Maven 을 못 쓰는 환경용).
#   commons-compress 1.25.0 (+ 7z PPMd 추가: libpatch/), xz-java 1.9, brotli 디코더, junrar 8.1.2, zip4j 2.11.5
# 빌드 도구: tools/dxc = AOSP dx 를 소스(aosp-mirror/platform_dalvik dx/src)에서 javac 로 컴파일한 것.
#           third/plat/android-{26,34}/android.jar = github.com/Sable/android-platforms
set -e
cd "$(dirname "$0")"
S=build/libsrc
mkdir -p $S
get(){ [ -d "$S/$3" ] || { git -c advice.detachedHead=false clone -q --depth 1 -b "$2" --filter=blob:none --sparse "https://github.com/$1.git" "$S/$3" && (cd "$S/$3" && git sparse-checkout set "$4"); }; }
get apache/commons-compress rel/commons-compress-1.25.0 cc src/main/java
get tukaani-project/xz-java v1.9 xz src
get google/brotli v1.1.0 brotli java/org/brotli/dec
get junrar/junrar v8.1.2 junrar src/main/java
get srikanth-lingala/zip4j v2.11.5 zip4j src/main/java

SZ=$S/cc/src/main/java/org/apache/commons/compress/archivers/sevenz
T=$S/cc/src/main/java/org/apache/commons/compress/archivers/tar/TarArchiveOutputStream.java
iconv -f UTF-8 -t UTF-8 $T >/dev/null 2>&1 || { iconv -f ISO-8859-1 -t UTF-8 $T > $T.u && mv $T.u $T; }
# PPMd 를 7z 방식 목록과 코더 표에 등록
grep -q "PPMD(" $SZ/SevenZMethod.java || sed -i 's|^    LZMA2(new byte\[\] { (byte) 0x21 }),|&\n    /** PPMd (var.H) */\n    PPMD(new byte[] { (byte) 0x03, (byte) 0x04, (byte) 0x01 }),|' $SZ/SevenZMethod.java
grep -q "PPMdDecoder" $SZ/Coders.java || sed -i 's|^            put(SevenZMethod.LZMA2, new LZMA2Decoder());|&\n            put(SevenZMethod.PPMD, new PPMdDecoder());|' $SZ/Coders.java
cp libpatch/org/apache/commons/compress/archivers/sevenz/*.java $SZ/

find $S/cc/src/main/java $S/xz/src/org $S/brotli/java/org/brotli/dec $S/junrar/src/main/java $S/zip4j/src/main/java stubs -name "*.java" \
  | grep -v "brotli/dec/.*Test\|xz/src/org/.*Demo\|module-info\|package-info\|/archivers/Lister.java\|/archivers/examples/\|/compressors/CompressorStreamProvider\|/zstandard/\|/harmony/\|/compressors/pack200/\|/java/util/jar/\|CompressorStreamFactory.java\|/changes/" > $S/files.txt
rm -rf lib-classes && mkdir lib-classes
javac -nowarn --release 8 -encoding UTF-8 -d lib-classes @$S/files.txt 2>&1 | grep -v "^Picked up\|^Note:" || true
# 안드로이드(dx)는 람다를 실행 못 하므로 일반 클래스로 바꾼다 (tools-src/Desugar.java, JDK 내장 ASM 사용)
X="--add-exports java.base/jdk.internal.org.objectweb.asm=ALL-UNNAMED --add-exports java.base/jdk.internal.org.objectweb.asm.tree=ALL-UNNAMED"
mkdir -p tools/desugar && javac -nowarn $X -d tools/desugar tools-src/Desugar.java 2>&1 | grep -v "^Picked up" || true
java $X -cp tools/desugar Desugar lib-classes 2>&1 | grep -v "^Picked up"
if grep -rlq LambdaMetafactory lib-classes; then echo "람다가 남아 있음"; exit 1; fi
echo "lib-classes: $(find lib-classes -name '*.class' | wc -l) classes"
