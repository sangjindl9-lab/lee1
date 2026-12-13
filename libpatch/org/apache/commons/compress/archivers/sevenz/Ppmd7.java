package org.apache.commons.compress.archivers.sevenz;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * PPMd var.H (7z 의 PPMd 방식) 모델 + 7z 레인지 코더.
 * 7-Zip(LZMA SDK) 의 Ppmd7.c / Ppmd7Dec.c / Ppmd7Enc.c (Igor Pavlov, Public domain) 를 그대로 옮겼다.
 * C 의 포인터는 메모리 배열(mem) 안의 오프셋(int)으로 바꿨다. 0 은 NULL.
 */
final class Ppmd7 {
    static final int MIN_ORDER = 2, MAX_ORDER = 64;
    static final int MIN_MEM = 1 << 11;

    private static final int INT_BITS = 7, PERIOD_BITS = 7, BIN_SCALE = 1 << (INT_BITS + PERIOD_BITS);
    private static final int N1 = 4, N2 = 4, N3 = 4, N4 = (128 + 3 - 1 * N1 - 2 * N2 - 3 * N3) / 4;
    private static final int NUM_INDEXES = N1 + N2 + N3 + N4;
    private static final int MAX_FREQ = 124, UNIT_SIZE = 12;
    private static final int[] EXP_ESCAPE = {25, 14, 9, 7, 5, 5, 4, 4, 4, 3, 3, 3, 2, 2, 2, 2};
    private static final int[] INIT_BIN_ESC = {0x3CDD, 0x1F3F, 0x59BF, 0x48F3, 0x64A1, 0x5ABC, 0x6632, 0x6051};
    private static final int DUMMY_SEE = 25 * 16;

    private final byte[] mem;
    private final int size, alignOffset;

    private int minContext, maxContext, foundState;
    private int orderFall, initEsc, prevSuccess, maxOrder, hiBitsFlag;
    private int runLength, initRL;
    private int glueCount;
    private int loUnit, hiUnit, text, unitsStart;

    private final int[] indx2Units = new int[NUM_INDEXES];
    private final int[] units2Indx = new int[128];
    private final int[] freeList = new int[NUM_INDEXES];
    private final int[] ns2Indx = new int[256], ns2BSIndx = new int[256], hb2Flag = new int[256];
    private final int[] seeSumm = new int[25 * 16 + 1], seeShift = new int[25 * 16 + 1], seeCount = new int[25 * 16 + 1];
    private final int[] binSumm = new int[128 * 64];
    private final byte[] charMask = new byte[256];
    private final int[] ps = new int[256];

    Ppmd7(int memSize, int order) {
        // Construct
        for (int i = 0, k = 0; i < NUM_INDEXES; i++) {
            int step = (i >= 12 ? 4 : (i >> 2) + 1);
            do { units2Indx[k++] = i; } while (--step != 0);
            indx2Units[i] = k;
        }
        ns2BSIndx[0] = 0;
        ns2BSIndx[1] = 2;
        for (int i = 2; i < 11; i++) ns2BSIndx[i] = 4;
        for (int i = 11; i < 256; i++) ns2BSIndx[i] = 6;
        int i;
        for (i = 0; i < 3; i++) ns2Indx[i] = i;
        for (int m = i, k = 1; i < 256; i++) {
            ns2Indx[i] = m;
            if (--k == 0) k = (++m) - 2;
        }
        for (i = 0x40; i < 0x100; i++) hb2Flag[i] = 8;
        // Alloc
        size = memSize;
        alignOffset = 4 - (memSize & 3);
        mem = new byte[alignOffset + memSize + UNIT_SIZE];
        // Init
        maxOrder = order;
        restartModel();
        seeShift[DUMMY_SEE] = PERIOD_BITS;
        seeSumm[DUMMY_SEE] = 0;
        seeCount[DUMMY_SEE] = 64;
    }

    // ---- 메모리 접근 (리틀 엔디언)
    private int u8(int o) { return mem[o] & 0xFF; }
    private void p8(int o, int v) { mem[o] = (byte) v; }
    private int u16(int o) { return (mem[o] & 0xFF) | (mem[o + 1] & 0xFF) << 8; }
    private void p16(int o, int v) { mem[o] = (byte) v; mem[o + 1] = (byte) (v >>> 8); }
    private int u32(int o) { return (mem[o] & 0xFF) | (mem[o + 1] & 0xFF) << 8 | (mem[o + 2] & 0xFF) << 16 | (mem[o + 3] & 0xFF) << 24; }
    private void p32(int o, int v) { mem[o] = (byte) v; mem[o + 1] = (byte) (v >>> 8); mem[o + 2] = (byte) (v >>> 16); mem[o + 3] = (byte) (v >>> 24); }

    // State(6): Symbol, Freq, Successor(4)
    private int sym(int s) { return u8(s); }
    private int freq(int s) { return u8(s + 1); }
    private void setFreq(int s, int v) { p8(s + 1, v); }
    private int successor(int s) { return u32(s + 2); }
    private void setSuccessor(int s, int v) { p32(s + 2, v); }
    private void copyState(int dst, int src) { System.arraycopy(mem, src, mem, dst, 6); }

    // Context(12): NumStats(2), SummFreq(2), Stats(4), Suffix(4); OneState = offset 2
    private int numStats(int c) { return u16(c); }
    private void setNumStats(int c, int v) { p16(c, v); }
    private int summFreq(int c) { return u16(c + 2); }
    private void setSummFreq(int c, int v) { p16(c + 2, v); }
    private int stats(int c) { return u32(c + 4); }
    private void setStats(int c, int v) { p32(c + 4, v); }
    private int suffix(int c) { return u32(c + 8); }
    private void setSuffix(int c, int v) { p32(c + 8, v); }
    private static int oneState(int c) { return c + 2; }

    // Node(12): Stamp(2), NU(2), Next(4), Prev(4)
    private int u2b(int nu) { return nu * UNIT_SIZE; }
    private int u2i(int nu) { return units2Indx[nu - 1]; }
    private int i2u(int indx) { return indx2Units[indx]; }

    private void insertNode(int node, int indx) {
        p32(node, freeList[indx]);
        freeList[indx] = node;
    }

    private int removeNode(int indx) {
        int node = freeList[indx];
        freeList[indx] = u32(node);
        return node;
    }

    private void splitBlock(int ptr, int oldIndx, int newIndx) {
        int i, nu = i2u(oldIndx) - i2u(newIndx);
        ptr += u2b(i2u(newIndx));
        if (i2u(i = u2i(nu)) != nu) {
            int k = i2u(--i);
            insertNode(ptr + u2b(k), nu - k - 1);
        }
        insertNode(ptr, i);
    }

    private void glueFreeBlocks() {
        int head = alignOffset + size;
        int n = head;
        glueCount = 255;
        for (int i = 0; i < NUM_INDEXES; i++) {
            int nu = i2u(i);
            int next = freeList[i];
            freeList[i] = 0;
            while (next != 0) {
                int node = next;
                p32(node + 4, n);          // node->Next = n
                p32(n + 8, next);          // NODE(n)->Prev = next
                n = next;
                next = u32(node);          // *(Ref*)node
                p16(node, 0);              // Stamp
                p16(node + 2, nu);         // NU
            }
        }
        p16(head, 1);
        p32(head + 4, n);
        p32(n + 8, head);
        if (loUnit != hiUnit) p16(loUnit, 1);

        while (n != head) {
            int node = n;
            int nu = u16(node + 2);
            for (;;) {
                int node2 = node + nu * UNIT_SIZE;
                nu += u16(node2 + 2);
                if (u16(node2) != 0 || nu >= 0x10000) break;
                p32(u32(node2 + 8) + 4, u32(node2 + 4)); // NODE(node2->Prev)->Next = node2->Next
                p32(u32(node2 + 4) + 8, u32(node2 + 8)); // NODE(node2->Next)->Prev = node2->Prev
                p16(node + 2, nu);
            }
            n = u32(node + 4);
        }

        for (n = u32(head + 4); n != head;) {
            int node = n;
            int next = u32(node + 4);
            int nu, i;
            for (nu = u16(node + 2); nu > 128; nu -= 128, node += 128 * UNIT_SIZE) insertNode(node, NUM_INDEXES - 1);
            if (i2u(i = u2i(nu)) != nu) {
                int k = i2u(--i);
                insertNode(node + k * UNIT_SIZE, nu - k - 1);
            }
            insertNode(node, i);
            n = next;
        }
    }

    private int allocUnitsRare(int indx) {
        if (glueCount == 0) {
            glueFreeBlocks();
            if (freeList[indx] != 0) return removeNode(indx);
        }
        int i = indx;
        do {
            if (++i == NUM_INDEXES) {
                int numBytes = u2b(i2u(indx));
                glueCount--;
                return (unitsStart - text > numBytes) ? (unitsStart -= numBytes) : 0;
            }
        } while (freeList[i] == 0);
        int retVal = removeNode(i);
        splitBlock(retVal, i, indx);
        return retVal;
    }

    private int allocUnits(int indx) {
        if (freeList[indx] != 0) return removeNode(indx);
        int numBytes = u2b(i2u(indx));
        if (numBytes <= hiUnit - loUnit) {
            int r = loUnit;
            loUnit += numBytes;
            return r;
        }
        return allocUnitsRare(indx);
    }

    private int shrinkUnits(int oldPtr, int oldNU, int newNU) {
        int i0 = u2i(oldNU), i1 = u2i(newNU);
        if (i0 == i1) return oldPtr;
        if (freeList[i1] != 0) {
            int ptr = removeNode(i1);
            System.arraycopy(mem, oldPtr, mem, ptr, newNU * UNIT_SIZE);
            insertNode(oldPtr, i0);
            return ptr;
        }
        splitBlock(oldPtr, i0, i1);
        return oldPtr;
    }

    private void restartModel() {
        java.util.Arrays.fill(freeList, 0);
        text = alignOffset;
        hiUnit = text + size;
        loUnit = unitsStart = hiUnit - size / 8 / UNIT_SIZE * 7 * UNIT_SIZE;
        glueCount = 0;

        orderFall = maxOrder;
        runLength = initRL = -(maxOrder < 12 ? maxOrder : 12) - 1;
        prevSuccess = 0;

        minContext = maxContext = (hiUnit -= UNIT_SIZE);
        setSuffix(minContext, 0);
        setNumStats(minContext, 256);
        setSummFreq(minContext, 256 + 1);
        foundState = loUnit;
        loUnit += u2b(256 / 2);
        setStats(minContext, foundState);
        for (int i = 0; i < 256; i++) {
            int s = foundState + i * 6;
            p8(s, i);
            setFreq(s, 1);
            setSuccessor(s, 0);
        }
        for (int i = 0; i < 128; i++)
            for (int k = 0; k < 8; k++) {
                int val = BIN_SCALE - INIT_BIN_ESC[k] / (i + 2);
                for (int m = 0; m < 64; m += 8) binSumm[i * 64 + k + m] = val & 0xFFFF;
            }
        for (int i = 0; i < 25; i++)
            for (int k = 0; k < 16; k++) {
                int s = i * 16 + k;
                seeShift[s] = PERIOD_BITS - 4;
                seeSumm[s] = ((5 * i + 10) << seeShift[s]) & 0xFFFF;
                seeCount[s] = 4;
            }
    }

    private int createSuccessors(boolean skip) {
        int c = minContext;
        int upBranch = successor(foundState);
        int numPs = 0;
        int fsym = sym(foundState);
        if (!skip) ps[numPs++] = foundState;
        while (suffix(c) != 0) {
            int s;
            c = suffix(c);
            if (numStats(c) != 1) {
                for (s = stats(c); sym(s) != fsym; s += 6) { }
            } else s = oneState(c);
            int succ = successor(s);
            if (succ != upBranch) {
                c = succ;
                if (numPs == 0) return c;
                break;
            }
            ps[numPs++] = s;
        }
        int upSym = u8(upBranch);
        int upSucc = upBranch + 1;
        int upFreq;
        if (numStats(c) == 1) upFreq = freq(oneState(c));
        else {
            int s;
            for (s = stats(c); sym(s) != upSym; s += 6) { }
            long cf = freq(s) - 1;
            long s0 = summFreq(c) - numStats(c) - cf;
            upFreq = (int) (1 + ((2 * cf <= s0) ? (5 * cf > s0 ? 1 : 0) : ((2 * cf + 3 * s0 - 1) / (2 * s0))));
        }
        do {
            int c1;
            if (hiUnit != loUnit) c1 = (hiUnit -= UNIT_SIZE);
            else if (freeList[0] != 0) c1 = removeNode(0);
            else {
                c1 = allocUnitsRare(0);
                if (c1 == 0) return 0;
            }
            setNumStats(c1, 1);
            int os = oneState(c1);
            p8(os, upSym);
            setFreq(os, upFreq);
            setSuccessor(os, upSucc);
            setSuffix(c1, c);
            setSuccessor(ps[--numPs], c1);
            c = c1;
        } while (numPs != 0);
        return c;
    }

    private final byte[] tmp = new byte[6];

    private void swapStates(int a, int b) {
        System.arraycopy(mem, a, tmp, 0, 6);
        System.arraycopy(mem, b, mem, a, 6);
        System.arraycopy(tmp, 0, mem, b, 6);
    }

    private void updateModel() {
        int fSuccessor = successor(foundState);
        int successor;
        int c;
        int fsym = sym(foundState);
        int ffreq = freq(foundState);

        if (ffreq < MAX_FREQ / 4 && suffix(minContext) != 0) {
            c = suffix(minContext);
            if (numStats(c) == 1) {
                int s = oneState(c);
                if (freq(s) < 32) setFreq(s, freq(s) + 1);
            } else {
                int s = stats(c);
                if (sym(s) != fsym) {
                    do { s += 6; } while (sym(s) != fsym);
                    if (freq(s) >= freq(s - 6)) {
                        swapStates(s, s - 6);
                        s -= 6;
                    }
                }
                if (freq(s) < MAX_FREQ - 9) {
                    setFreq(s, freq(s) + 2);
                    setSummFreq(c, summFreq(c) + 2);
                }
            }
        }

        if (orderFall == 0) {
            minContext = maxContext = createSuccessors(true);
            if (minContext == 0) {
                restartModel();
                return;
            }
            setSuccessor(foundState, minContext);
            return;
        }

        p8(text++, fsym);
        successor = text;
        if (text >= unitsStart) {
            restartModel();
            return;
        }

        if (fSuccessor != 0) {
            if (fSuccessor <= successor) {
                int cs = createSuccessors(false);
                if (cs == 0) {
                    restartModel();
                    return;
                }
                fSuccessor = cs;
            }
            if (--orderFall == 0) {
                successor = fSuccessor;
                if (maxContext != minContext) text--;
            }
        } else {
            setSuccessor(foundState, successor);
            fSuccessor = minContext;
        }

        int ns = numStats(minContext);
        int s0 = summFreq(minContext) - ns - (ffreq - 1);

        for (c = maxContext; c != minContext; c = suffix(c)) {
            int ns1;
            long cf, sf;
            if ((ns1 = numStats(c)) != 1) {
                if ((ns1 & 1) == 0) {
                    int oldNU = ns1 >>> 1;
                    int i = u2i(oldNU);
                    if (i != u2i(oldNU + 1)) {
                        int ptr = allocUnits(i + 1);
                        if (ptr == 0) {
                            restartModel();
                            return;
                        }
                        int oldPtr = stats(c);
                        System.arraycopy(mem, oldPtr, mem, ptr, oldNU * UNIT_SIZE);
                        insertNode(oldPtr, i);
                        setStats(c, ptr);
                    }
                }
                int sfq = summFreq(c);
                setSummFreq(c, sfq + (2 * ns1 < ns ? 1 : 0) + 2 * (((4 * ns1 <= ns) ? 1 : 0) & ((sfq <= 8 * ns1) ? 1 : 0)));
            } else {
                int s = allocUnits(0);
                if (s == 0) {
                    restartModel();
                    return;
                }
                copyState(s, oneState(c));
                setStats(c, s);
                int f = freq(s);
                if (f < MAX_FREQ / 4 - 1) setFreq(s, f << 1);
                else setFreq(s, MAX_FREQ - 4);
                setSummFreq(c, freq(s) + initEsc + (ns > 3 ? 1 : 0));
            }
            cf = 2L * ffreq * (summFreq(c) + 6);
            sf = (long) s0 + summFreq(c);
            if (cf < 6 * sf) {
                cf = 1 + (cf > sf ? 1 : 0) + (cf >= 4 * sf ? 1 : 0);
                setSummFreq(c, summFreq(c) + 3);
            } else {
                cf = 4 + (cf >= 9 * sf ? 1 : 0) + (cf >= 12 * sf ? 1 : 0) + (cf >= 15 * sf ? 1 : 0);
                setSummFreq(c, (int) (summFreq(c) + cf));
            }
            int s = stats(c) + ns1 * 6;
            setSuccessor(s, successor);
            p8(s, fsym);
            setFreq(s, (int) cf);
            setNumStats(c, ns1 + 1);
        }
        maxContext = minContext = fSuccessor;
    }

    private void rescale() {
        int st = stats(minContext);
        int s = foundState;
        {
            System.arraycopy(mem, s, tmp, 0, 6);
            for (; s != st; s -= 6) copyState(s, s - 6);
            System.arraycopy(tmp, 0, mem, s, 6);
        }
        int escFreq = summFreq(minContext) - freq(s);
        setFreq(s, freq(s) + 4);
        int adder = (orderFall != 0) ? 1 : 0;
        setFreq(s, (freq(s) + adder) >>> 1);
        int sumFreq = freq(s);

        int i = numStats(minContext) - 1;
        do {
            s += 6;
            escFreq -= freq(s);
            setFreq(s, (freq(s) + adder) >>> 1);
            sumFreq += freq(s);
            if (freq(s) > freq(s - 6)) {
                int s1 = s;
                System.arraycopy(mem, s1, tmp, 0, 6);
                int tf = tmp[1] & 0xFF;
                do copyState(s1, s1 - 6);
                while ((s1 -= 6) != st && tf > freq(s1 - 6));
                System.arraycopy(tmp, 0, mem, s1, 6);
            }
        } while (--i != 0);

        if (freq(s) == 0) {
            int nStats = numStats(minContext);
            int n0, n1;
            do { i++; } while (freq(s -= 6) == 0);
            escFreq += i;
            setNumStats(minContext, numStats(minContext) - i);
            if (numStats(minContext) == 1) {
                System.arraycopy(mem, st, tmp, 0, 6);
                int tf = tmp[1] & 0xFF;
                do {
                    tf = tf - (tf >>> 1);
                    escFreq >>>= 1;
                } while (escFreq > 1);
                tmp[1] = (byte) tf;
                insertNode(st, u2i((nStats + 1) >>> 1));
                foundState = oneState(minContext);
                System.arraycopy(tmp, 0, mem, foundState, 6);
                return;
            }
            n0 = (nStats + 1) >>> 1;
            n1 = (numStats(minContext) + 1) >>> 1;
            if (n0 != n1) setStats(minContext, shrinkUnits(st, n0, n1));
        }
        setSummFreq(minContext, sumFreq + escFreq - (escFreq >>> 1));
        foundState = stats(minContext);
    }

    /** 반환: see 인덱스. escFreq 는 escOut[0] 에. */
    private int makeEscFreq(int numMasked, int[] escOut) {
        int see;
        int ns = numStats(minContext);
        int nonMasked = ns - numMasked;
        if (ns != 256) {
            see = ns2Indx[nonMasked - 1] * 16
                    + (nonMasked < ((numStats(suffix(minContext)) - ns) & 0xFFFFFFFFL) ? 1 : 0) // C 의 unsigned 뺄셈
                    + 2 * (summFreq(minContext) < 11 * ns ? 1 : 0)
                    + 4 * (numMasked > nonMasked ? 1 : 0)
                    + hiBitsFlag;
            int r = seeSumm[see] >>> seeShift[see];
            seeSumm[see] = (seeSumm[see] - r) & 0xFFFF;
            escOut[0] = r + (r == 0 ? 1 : 0);
        } else {
            see = DUMMY_SEE;
            escOut[0] = 1;
        }
        return see;
    }

    private void seeUpdate(int see) {
        if (seeShift[see] < PERIOD_BITS && (seeCount[see] = (seeCount[see] - 1) & 0xFF) == 0) {
            seeSumm[see] = (seeSumm[see] << 1) & 0xFFFF;
            seeCount[see] = (3 << seeShift[see]++) & 0xFF;
        }
    }

    private void nextContext() {
        int c = successor(foundState);
        if (orderFall == 0 && c > text) minContext = maxContext = c;
        else updateModel();
    }

    private void update1() {
        int s = foundState;
        setFreq(s, freq(s) + 4);
        setSummFreq(minContext, summFreq(minContext) + 4);
        if (freq(s) > freq(s - 6)) {
            swapStates(s, s - 6);
            foundState = s -= 6;
            if (freq(s) > MAX_FREQ) rescale();
        }
        nextContext();
    }

    private void update1_0() {
        prevSuccess = (2 * freq(foundState) > summFreq(minContext)) ? 1 : 0;
        runLength += prevSuccess;
        setSummFreq(minContext, summFreq(minContext) + 4);
        setFreq(foundState, freq(foundState) + 4);
        if (freq(foundState) > MAX_FREQ) rescale();
        nextContext();
    }

    private void updateBin() {
        int f = freq(foundState);
        setFreq(foundState, f + (f < 128 ? 1 : 0));
        prevSuccess = 1;
        runLength++;
        nextContext();
    }

    private void update2() {
        setSummFreq(minContext, summFreq(minContext) + 4);
        setFreq(foundState, freq(foundState) + 4);
        if (freq(foundState) > MAX_FREQ) rescale();
        runLength = initRL;
        updateModel();
    }

    private int binSummIndex() {
        int os = oneState(minContext);
        hiBitsFlag = hb2Flag[sym(foundState)];
        return (freq(os) - 1) * 64
                + prevSuccess
                + ns2BSIndx[numStats(suffix(minContext)) - 1]
                + hiBitsFlag
                + 2 * hb2Flag[sym(os)]
                + ((runLength >> 26) & 0x20);
    }

    private static int updateProb0(int prob) { return prob + (1 << INT_BITS) - ((prob + (1 << (PERIOD_BITS - 2))) >>> PERIOD_BITS); }
    private static int updateProb1(int prob) { return prob - ((prob + (1 << (PERIOD_BITS - 2))) >>> PERIOD_BITS); }

    private final int[] escOut = new int[1];

    // ================= 디코더 =================
    static final class Decoder extends InputStream {
        private final Ppmd7 p;
        private final InputStream in;
        private long range, code;
        private long remaining;
        private boolean error;

        Decoder(InputStream in, int order, int memSize, long size) throws IOException {
            this.in = in;
            this.p = new Ppmd7(memSize, order);
            this.remaining = size;
            code = 0;
            range = 0xFFFFFFFFL;
            if (in.read() != 0) throw new IOException("PPMd 데이터가 손상되었습니다");
            for (int i = 0; i < 4; i++) code = ((code << 8) | nextByte()) & 0xFFFFFFFFL;
            if (code == 0xFFFFFFFFL) throw new IOException("PPMd 데이터가 손상되었습니다");
        }

        private int nextByte() throws IOException {
            int b = in.read();
            return b < 0 ? 0 : b;
        }

        private long getThreshold(long total) {
            range = range / total;
            return code / range;
        }

        private void normalize() throws IOException {
            if (range < (1L << 24)) {
                code = ((code << 8) | nextByte()) & 0xFFFFFFFFL;
                range = (range << 8) & 0xFFFFFFFFL;
                if (range < (1L << 24)) {
                    code = ((code << 8) | nextByte()) & 0xFFFFFFFFL;
                    range = (range << 8) & 0xFFFFFFFFL;
                }
            }
        }

        private void decode(long start, long size) throws IOException {
            code = (code - start * range) & 0xFFFFFFFFL;
            range = (range * size) & 0xFFFFFFFFL;
            normalize();
        }

        private int decodeBit(int size0) throws IOException {
            long newBound = (range >>> 14) * size0;
            int symbol;
            if (code < newBound) {
                symbol = 0;
                range = newBound;
            } else {
                symbol = 1;
                code -= newBound;
                range -= newBound;
            }
            normalize();
            return symbol;
        }

        private int decodeSymbol() throws IOException {
            Ppmd7 p = this.p;
            byte[] mask = p.charMask;
            int mc = p.minContext;
            if (p.numStats(mc) != 1) {
                int s = p.stats(mc);
                long count, hiCnt;
                if ((count = getThreshold(p.summFreq(mc))) < (hiCnt = p.freq(s))) {
                    decode(0, p.freq(s));
                    p.foundState = s;
                    int symbol = p.sym(s);
                    p.update1_0();
                    return symbol;
                }
                p.prevSuccess = 0;
                int i = p.numStats(mc) - 1;
                do {
                    s += 6;
                    if ((hiCnt += p.freq(s)) > count) {
                        decode(hiCnt - p.freq(s), p.freq(s));
                        p.foundState = s;
                        int symbol = p.sym(s);
                        p.update1();
                        return symbol;
                    }
                } while (--i != 0);
                if (count >= p.summFreq(mc)) return -2;
                p.hiBitsFlag = p.hb2Flag[p.sym(p.foundState)];
                decode(hiCnt, p.summFreq(mc) - hiCnt);
                java.util.Arrays.fill(mask, (byte) -1);
                mask[p.sym(s)] = 0;
                i = p.numStats(mc) - 1;
                do { s -= 6; mask[p.sym(s)] = 0; } while (--i != 0);
            } else {
                int bi = p.binSummIndex();
                int prob = p.binSumm[bi];
                if (decodeBit(prob) == 0) {
                    p.binSumm[bi] = updateProb0(prob) & 0xFFFF;
                    p.foundState = oneState(mc);
                    int symbol = p.sym(p.foundState);
                    p.updateBin();
                    return symbol;
                }
                p.binSumm[bi] = prob = updateProb1(prob) & 0xFFFF;
                p.initEsc = EXP_ESCAPE[prob >>> 10];
                java.util.Arrays.fill(mask, (byte) -1);
                mask[p.sym(oneState(mc))] = 0;
                p.prevSuccess = 0;
            }
            int[] ps = p.ps;
            for (;;) {
                long freqSum, count, hiCnt;
                int i, num, numMasked = p.numStats(p.minContext);
                do {
                    p.orderFall++;
                    if (p.suffix(p.minContext) == 0) return -1;
                    p.minContext = p.suffix(p.minContext);
                } while (p.numStats(p.minContext) == numMasked);
                hiCnt = 0;
                int s = p.stats(p.minContext);
                i = 0;
                num = p.numStats(p.minContext) - numMasked;
                do {
                    int k = mask[p.sym(s)];
                    hiCnt += (p.freq(s) & k);
                    ps[i] = s;
                    s += 6;
                    i -= k;
                } while (i != num);

                int see = p.makeEscFreq(numMasked, p.escOut);
                freqSum = p.escOut[0] + hiCnt;
                count = getThreshold(freqSum);

                if (count < hiCnt) {
                    int k = 0;
                    for (hiCnt = 0; (hiCnt += p.freq(ps[k])) <= count; k++) { }
                    s = ps[k];
                    decode(hiCnt - p.freq(s), p.freq(s));
                    p.seeUpdate(see);
                    p.foundState = s;
                    int symbol = p.sym(s);
                    p.update2();
                    return symbol;
                }
                if (count >= freqSum) return -2;
                decode(hiCnt, freqSum - hiCnt);
                p.seeSumm[see] = (int) ((p.seeSumm[see] + freqSum) & 0xFFFF);
                do { mask[p.sym(ps[--i])] = 0; } while (i != 0);
            }
        }

        @Override
        public int read() throws IOException {
            if (remaining <= 0) return -1;
            if (error) throw new IOException("PPMd 데이터가 손상되었습니다");
            int c = decodeSymbol();
            if (c < 0) {
                error = true;
                throw new IOException("PPMd 데이터가 손상되었습니다");
            }
            remaining--;
            return c;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            if (len == 0) return 0;
            if (remaining <= 0) return -1;
            int n = (int) Math.min(len, remaining);
            for (int i = 0; i < n; i++) b[off + i] = (byte) read();
            return n;
        }

        @Override
        public void close() throws IOException {
            in.close();
        }
    }

    // ================= 인코더 =================
    static final class Encoder extends OutputStream {
        private final Ppmd7 p;
        private final OutputStream out;
        private long low, cacheSize;
        private long range;
        private int cache;
        private boolean finished;

        Encoder(OutputStream out, int order, int memSize) {
            this.out = out;
            this.p = new Ppmd7(memSize, order);
            low = 0;
            range = 0xFFFFFFFFL;
            cache = 0;
            cacheSize = 1;
        }

        private void shiftLow() throws IOException {
            if ((low & 0xFFFFFFFFL) < 0xFF000000L || (low >>> 32) != 0) {
                int temp = cache;
                do {
                    out.write((temp + (int) (low >>> 32)) & 0xFF);
                    temp = 0xFF;
                } while (--cacheSize != 0);
                cache = (int) ((low & 0xFFFFFFFFL) >>> 24) & 0xFF;
            }
            cacheSize++;
            low = (low << 8) & 0xFFFFFFFFL;
        }

        private void encode(long start, long size, long total) throws IOException {
            range = range / total;
            low += start * range;
            range = (range * size) & 0xFFFFFFFFL;
            while (range < (1L << 24)) {
                range = (range << 8) & 0xFFFFFFFFL;
                shiftLow();
            }
        }

        private void encodeBit0(int size0) throws IOException {
            range = (range >>> 14) * size0;
            while (range < (1L << 24)) {
                range = (range << 8) & 0xFFFFFFFFL;
                shiftLow();
            }
        }

        private void encodeBit1(int size0) throws IOException {
            long newBound = (range >>> 14) * size0;
            low += newBound;
            range -= newBound;
            while (range < (1L << 24)) {
                range = (range << 8) & 0xFFFFFFFFL;
                shiftLow();
            }
        }

        private void encodeSymbol(int symbol) throws IOException {
            Ppmd7 p = this.p;
            byte[] mask = p.charMask;
            int mc = p.minContext;
            if (p.numStats(mc) != 1) {
                int s = p.stats(mc);
                long sum;
                if (p.sym(s) == symbol) {
                    encode(0, p.freq(s), p.summFreq(mc));
                    p.foundState = s;
                    p.update1_0();
                    return;
                }
                p.prevSuccess = 0;
                sum = p.freq(s);
                int i = p.numStats(mc) - 1;
                do {
                    s += 6;
                    if (p.sym(s) == symbol) {
                        encode(sum, p.freq(s), p.summFreq(mc));
                        p.foundState = s;
                        p.update1();
                        return;
                    }
                    sum += p.freq(s);
                } while (--i != 0);
                p.hiBitsFlag = p.hb2Flag[p.sym(p.foundState)];
                java.util.Arrays.fill(mask, (byte) -1);
                mask[p.sym(s)] = 0;
                i = p.numStats(mc) - 1;
                do { s -= 6; mask[p.sym(s)] = 0; } while (--i != 0);
                encode(sum, p.summFreq(mc) - sum, p.summFreq(mc));
            } else {
                int bi = p.binSummIndex();
                int prob = p.binSumm[bi];
                int s = oneState(mc);
                if (p.sym(s) == symbol) {
                    encodeBit0(prob);
                    p.binSumm[bi] = updateProb0(prob) & 0xFFFF;
                    p.foundState = s;
                    p.updateBin();
                    return;
                }
                encodeBit1(prob);
                p.binSumm[bi] = prob = updateProb1(prob) & 0xFFFF;
                p.initEsc = EXP_ESCAPE[prob >>> 10];
                java.util.Arrays.fill(mask, (byte) -1);
                mask[p.sym(s)] = 0;
                p.prevSuccess = 0;
            }
            for (;;) {
                int numMasked = p.numStats(p.minContext);
                do {
                    p.orderFall++;
                    if (p.suffix(p.minContext) == 0) return; // 끝 표시(-1)
                    p.minContext = p.suffix(p.minContext);
                } while (p.numStats(p.minContext) == numMasked);

                int see = p.makeEscFreq(numMasked, p.escOut);
                long escFreq = p.escOut[0];
                int s = p.stats(p.minContext);
                long sum = 0;
                int i = p.numStats(p.minContext);
                do {
                    int cur = p.sym(s);
                    if (cur == symbol) {
                        long low = sum;
                        int s1 = s;
                        do {
                            sum += (p.freq(s) & mask[p.sym(s)]);
                            s += 6;
                        } while (--i != 0);
                        encode(low, p.freq(s1), sum + escFreq);
                        p.seeUpdate(see);
                        p.foundState = s1;
                        p.update2();
                        return;
                    }
                    sum += (p.freq(s) & mask[cur]);
                    mask[cur] = 0;
                    s += 6;
                } while (--i != 0);
                encode(sum, escFreq, sum + escFreq);
                p.seeSumm[see] = (int) ((p.seeSumm[see] + sum + escFreq) & 0xFFFF);
            }
        }

        @Override
        public void write(int b) throws IOException {
            encodeSymbol(b & 0xFF);
        }

        @Override
        public void write(byte[] b, int off, int len) throws IOException {
            for (int i = 0; i < len; i++) encodeSymbol(b[off + i] & 0xFF);
        }

        /** 데이터를 마무리한다(스트림은 닫지 않음). */
        void finish() throws IOException {
            if (finished) return;
            finished = true;
            for (int i = 0; i < 5; i++) shiftLow();
        }

        @Override
        public void flush() { }

        @Override
        public void close() throws IOException {
            finish();
            out.close();
        }
    }
}
