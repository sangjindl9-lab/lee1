package org.apache.commons.compress.archivers.sevenz;

import java.io.FilterOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

import org.apache.commons.compress.MemoryLimitException;
import org.apache.commons.compress.utils.ByteUtils;

/** 7z 의 PPMd 코더(방식 ID 03 04 01). 속성 5바이트 = order(1) + 메모리 크기(4, 리틀 엔디언). */
final class PPMdDecoder extends AbstractCoder {
    PPMdDecoder() {
        super(PPMdOptions.class);
    }

    @Override
    InputStream decode(final String archiveName, final InputStream in, final long uncompressedLength,
            final Coder coder, final byte[] password, final int maxMemoryLimitInKb) throws IOException {
        if (coder.properties == null || coder.properties.length < 5) {
            throw new IOException("Missing PPMd properties in " + archiveName);
        }
        final int order = coder.properties[0] & 0xFF;
        final long mem = ByteUtils.fromLittleEndian(coder.properties, 1, 4);
        if (order < Ppmd7.MIN_ORDER || order > Ppmd7.MAX_ORDER || mem < Ppmd7.MIN_MEM || mem > Integer.MAX_VALUE - 64) {
            throw new IOException("Unsupported PPMd properties in " + archiveName);
        }
        final long memKb = mem / 1024 + 1;
        if (memKb > maxMemoryLimitInKb) {
            throw new MemoryLimitException(memKb, maxMemoryLimitInKb);
        }
        return new Ppmd7.Decoder(in, order, (int) mem, uncompressedLength);
    }

    @Override
    OutputStream encode(final OutputStream out, final Object options) {
        final PPMdOptions o = options instanceof PPMdOptions ? (PPMdOptions) options : new PPMdOptions(6, 16 << 20);
        final Ppmd7.Encoder enc = new Ppmd7.Encoder(out, o.order, o.memSize);
        // SevenZOutputFile 은 close() 로 끝을 알린다. 아래 스트림(파일)은 닫지 않고 데이터만 마무리한다.
        return new FilterOutputStream(enc) {
            @Override public void write(final byte[] b, final int off, final int len) throws IOException { enc.write(b, off, len); }
            @Override public void flush() { }
            @Override public void close() throws IOException { enc.finish(); }
        };
    }

    @Override
    byte[] getOptionsAsProperties(final Object options) {
        final PPMdOptions o = options instanceof PPMdOptions ? (PPMdOptions) options : new PPMdOptions(6, 16 << 20);
        final byte[] p = new byte[5];
        p[0] = (byte) o.order;
        ByteUtils.toLittleEndian(p, o.memSize, 1, 4);
        return p;
    }

    @Override
    Object getOptionsFromCoder(final Coder coder, final InputStream in) {
        return new PPMdOptions(coder.properties[0] & 0xFF, (int) ByteUtils.fromLittleEndian(coder.properties, 1, 4));
    }
}
