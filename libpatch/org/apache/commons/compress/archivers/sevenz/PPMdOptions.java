package org.apache.commons.compress.archivers.sevenz;

/** 7z PPMd 압축 설정: 모델 차수(2~64)와 메모리 크기(바이트). */
public final class PPMdOptions {
    final int order, memSize;

    public PPMdOptions(final int order, final int memSize) {
        this.order = order;
        this.memSize = memSize;
    }
}
