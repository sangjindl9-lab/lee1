import jdk.internal.org.objectweb.asm.*;
import jdk.internal.org.objectweb.asm.tree.*;

import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import java.util.stream.*;

/**
 * 람다 없애기(desugar): dx 는 람다(invokedynamic + LambdaMetafactory)를 안드로이드가 실행할 수 있는 코드로 바꾸지 못한다.
 * 클래스 폴더 안의 모든 람다·메서드 참조를 일반 클래스(Owner$$Lambda$N)로 바꿔 쓴다. 파일을 그 자리에서 고친다.
 * 사용: java --add-exports java.base/jdk.internal.org.objectweb.asm=ALL-UNNAMED --add-exports java.base/jdk.internal.org.objectweb.asm.tree=ALL-UNNAMED Desugar <클래스폴더>
 */
public class Desugar implements Opcodes {
    static final String LMF = "java/lang/invoke/LambdaMetafactory";
    static int total;

    public static void main(String[] a) throws IOException {
        Path root = Paths.get(a[0]);
        List<Path> files;
        try (Stream<Path> s = Files.walk(root)) { files = s.filter(p -> p.toString().endsWith(".class")).collect(Collectors.toList()); }
        for (Path p : files) process(root, p);
        System.out.println("desugared lambdas: " + total);
    }

    static void process(Path root, Path file) throws IOException {
        byte[] bytes = Files.readAllBytes(file);
        ClassNode cn = new ClassNode();
        new ClassReader(bytes).accept(cn, 0);
        boolean changed = false;
        int counter = 0;
        List<MethodNode> accessors = new ArrayList<>();
        for (MethodNode mn : new ArrayList<>(cn.methods)) {
            for (AbstractInsnNode in : mn.instructions.toArray()) {
                if (!(in instanceof InvokeDynamicInsnNode)) continue;
                InvokeDynamicInsnNode indy = (InvokeDynamicInsnNode) in;
                if (!LMF.equals(indy.bsm.getOwner())) {
                    throw new IllegalStateException("지원하지 않는 invokedynamic " + indy.bsm + " in " + cn.name);
                }
                String lname = cn.name + "$$Lambda$" + (counter++);
                Handle impl = (Handle) indy.bsmArgs[1];
                Type sam = (Type) indy.bsmArgs[0];
                List<Type> bridges = new ArrayList<>();
                List<String> markers = new ArrayList<>();
                if ("altMetafactory".equals(indy.bsm.getName())) {
                    int flags = (Integer) indy.bsmArgs[3];
                    int i = 4;
                    if ((flags & 2) != 0) { int n = (Integer) indy.bsmArgs[i++]; for (int k = 0; k < n; k++) markers.add(((Type) indy.bsmArgs[i++]).getInternalName()); }
                    if ((flags & 4) != 0) { int n = (Integer) indy.bsmArgs[i++]; for (int k = 0; k < n; k++) bridges.add((Type) indy.bsmArgs[i++]); }
                }
                // 같은 클래스의 private 대상은 패키지 범위 static 접근자를 만들어 부른다
                if (impl.getOwner().equals(cn.name)) {
                    MethodNode target = find(cn, impl.getName(), impl.getDesc());
                    if (target != null && (target.access & ACC_PRIVATE) != 0) {
                        MethodNode acc = accessor(cn, impl, accessors.size() + counter * 1000);
                        accessors.add(acc);
                        impl = new Handle(H_INVOKESTATIC, cn.name, acc.name, acc.desc, false);
                    }
                }
                Type indyType = Type.getMethodType(indy.desc);
                writeLambda(root, lname, indyType, indy.name, sam, bridges, markers, impl, cn);
                mn.instructions.set(indy, new MethodInsnNode(INVOKESTATIC, lname, "create", indy.desc, false));
                changed = true;
                total++;
            }
        }
        if (!changed) return;
        cn.methods.addAll(accessors);
        if (cn.nestMembers != null) cn.nestMembers = null;
        ClassWriter cw = new ClassWriter(ClassWriter.COMPUTE_MAXS);
        cn.accept(cw);
        Files.write(file, cw.toByteArray());
    }

    static MethodNode find(ClassNode cn, String name, String desc) {
        for (MethodNode m : cn.methods) if (m.name.equals(name) && m.desc.equals(desc)) return m;
        return null;
    }

    /** private 메서드/생성자를 부르는 static 접근자 */
    static MethodNode accessor(ClassNode cn, Handle impl, int n) {
        Type mt = Type.getMethodType(impl.getDesc());
        Type owner = Type.getObjectType(cn.name);
        List<Type> params = new ArrayList<>();
        Type ret;
        if (impl.getTag() == H_NEWINVOKESPECIAL) {
            params.addAll(Arrays.asList(mt.getArgumentTypes()));
            ret = owner;
        } else if (impl.getTag() == H_INVOKESTATIC) {
            params.addAll(Arrays.asList(mt.getArgumentTypes()));
            ret = mt.getReturnType();
        } else {
            params.add(owner);
            params.addAll(Arrays.asList(mt.getArgumentTypes()));
            ret = mt.getReturnType();
        }
        String desc = Type.getMethodDescriptor(ret, params.toArray(new Type[0]));
        MethodNode m = new MethodNode(ACC_STATIC | ACC_SYNTHETIC, "access$lambda$" + n, desc, null, null);
        InsnList il = m.instructions;
        int slot = 0;
        if (impl.getTag() == H_NEWINVOKESPECIAL) { il.add(new TypeInsnNode(NEW, cn.name)); il.add(new InsnNode(DUP)); }
        for (Type t : params) { il.add(new VarInsnNode(t.getOpcode(ILOAD), slot)); slot += t.getSize(); }
        if (impl.getTag() == H_NEWINVOKESPECIAL) il.add(new MethodInsnNode(INVOKESPECIAL, cn.name, "<init>", impl.getDesc(), false));
        else if (impl.getTag() == H_INVOKESTATIC) il.add(new MethodInsnNode(INVOKESTATIC, cn.name, impl.getName(), impl.getDesc(), impl.isInterface()));
        else il.add(new MethodInsnNode(INVOKESPECIAL, cn.name, impl.getName(), impl.getDesc(), impl.isInterface()));
        il.add(new InsnNode(ret.getOpcode(IRETURN)));
        return m;
    }

    static void writeLambda(Path root, String name, Type indyType, String samName, Type sam, List<Type> bridges,
                            List<String> markers, Handle impl, ClassNode host) throws IOException {
        Type[] captured = indyType.getArgumentTypes();
        String iface = indyType.getReturnType().getInternalName();
        List<String> ifaces = new ArrayList<>();
        ifaces.add(iface);
        ifaces.addAll(markers);
        ClassWriter cw = new ClassWriter(ClassWriter.COMPUTE_MAXS);
        cw.visit(V1_8, ACC_FINAL | ACC_SUPER | ACC_SYNTHETIC, name, null, "java/lang/Object", ifaces.toArray(new String[0]));
        for (int i = 0; i < captured.length; i++) cw.visitField(ACC_PRIVATE | ACC_FINAL, "f" + i, captured[i].getDescriptor(), null, null).visitEnd();
        // 생성자
        String ctorDesc = Type.getMethodDescriptor(Type.VOID_TYPE, captured);
        MethodVisitor mv = cw.visitMethod(ACC_PRIVATE, "<init>", ctorDesc, null, null);
        mv.visitCode();
        mv.visitVarInsn(ALOAD, 0);
        mv.visitMethodInsn(INVOKESPECIAL, "java/lang/Object", "<init>", "()V", false);
        int slot = 1;
        for (int i = 0; i < captured.length; i++) {
            mv.visitVarInsn(ALOAD, 0);
            mv.visitVarInsn(captured[i].getOpcode(ILOAD), slot);
            slot += captured[i].getSize();
            mv.visitFieldInsn(PUTFIELD, name, "f" + i, captured[i].getDescriptor());
        }
        mv.visitInsn(RETURN);
        mv.visitMaxs(0, 0);
        mv.visitEnd();
        // 팩토리
        mv = cw.visitMethod(ACC_STATIC, "create", indyType.getDescriptor(), null, null);
        mv.visitCode();
        mv.visitTypeInsn(NEW, name);
        mv.visitInsn(DUP);
        slot = 0;
        for (Type t : captured) { mv.visitVarInsn(t.getOpcode(ILOAD), slot); slot += t.getSize(); }
        mv.visitMethodInsn(INVOKESPECIAL, name, "<init>", ctorDesc, false);
        mv.visitInsn(ARETURN);
        mv.visitMaxs(0, 0);
        mv.visitEnd();
        // SAM + 브리지
        List<Type> sigs = new ArrayList<>();
        sigs.add(sam);
        for (Type b : bridges) if (!b.getDescriptor().equals(sam.getDescriptor())) sigs.add(b);
        for (Type sig : sigs) writeSam(cw, name, samName, sig, captured, impl);
        cw.visitEnd();
        Path out = root.resolve(name + ".class");
        Files.createDirectories(out.getParent());
        Files.write(out, cw.toByteArray());
    }

    static void writeSam(ClassWriter cw, String name, String samName, Type sig, Type[] captured, Handle impl) {
        MethodVisitor mv = cw.visitMethod(ACC_PUBLIC, samName, sig.getDescriptor(), null, null);
        mv.visitCode();
        Type implType = Type.getMethodType(impl.getDesc());
        List<Type> implParams = new ArrayList<>();
        int tag = impl.getTag();
        boolean instance = tag == H_INVOKEVIRTUAL || tag == H_INVOKEINTERFACE || tag == H_INVOKESPECIAL;
        if (instance) implParams.add(Type.getObjectType(impl.getOwner()));
        implParams.addAll(Arrays.asList(implType.getArgumentTypes()));
        if (tag == H_NEWINVOKESPECIAL) {
            mv.visitTypeInsn(NEW, impl.getOwner());
            mv.visitInsn(DUP);
        }
        int pi = 0;
        for (int i = 0; i < captured.length; i++) {
            mv.visitVarInsn(ALOAD, 0);
            mv.visitFieldInsn(GETFIELD, name, "f" + i, captured[i].getDescriptor());
            convert(mv, captured[i], implParams.get(pi++));
        }
        int slot = 1;
        for (Type t : sig.getArgumentTypes()) {
            mv.visitVarInsn(t.getOpcode(ILOAD), slot);
            slot += t.getSize();
            convert(mv, t, implParams.get(pi++));
        }
        Type implRet;
        switch (tag) {
            case H_INVOKESTATIC: mv.visitMethodInsn(INVOKESTATIC, impl.getOwner(), impl.getName(), impl.getDesc(), impl.isInterface()); implRet = implType.getReturnType(); break;
            case H_INVOKEVIRTUAL: mv.visitMethodInsn(INVOKEVIRTUAL, impl.getOwner(), impl.getName(), impl.getDesc(), false); implRet = implType.getReturnType(); break;
            case H_INVOKEINTERFACE: mv.visitMethodInsn(INVOKEINTERFACE, impl.getOwner(), impl.getName(), impl.getDesc(), true); implRet = implType.getReturnType(); break;
            case H_INVOKESPECIAL: mv.visitMethodInsn(INVOKEVIRTUAL, impl.getOwner(), impl.getName(), impl.getDesc(), false); implRet = implType.getReturnType(); break;
            case H_NEWINVOKESPECIAL: mv.visitMethodInsn(INVOKESPECIAL, impl.getOwner(), "<init>", impl.getDesc(), false); implRet = Type.getObjectType(impl.getOwner()); break;
            default: throw new IllegalStateException("handle " + tag);
        }
        Type ret = sig.getReturnType();
        if (ret.getSort() == Type.VOID) {
            if (implRet.getSize() == 2) mv.visitInsn(POP2); else if (implRet.getSize() == 1) mv.visitInsn(POP);
            mv.visitInsn(RETURN);
        } else {
            convert(mv, implRet, ret);
            mv.visitInsn(ret.getOpcode(IRETURN));
        }
        mv.visitMaxs(0, 0);
        mv.visitEnd();
    }

    static boolean prim(Type t) { return t.getSort() != Type.OBJECT && t.getSort() != Type.ARRAY && t.getSort() != Type.VOID; }

    static String box(Type p) {
        switch (p.getSort()) {
            case Type.BOOLEAN: return "java/lang/Boolean";
            case Type.CHAR: return "java/lang/Character";
            case Type.BYTE: return "java/lang/Byte";
            case Type.SHORT: return "java/lang/Short";
            case Type.INT: return "java/lang/Integer";
            case Type.LONG: return "java/lang/Long";
            case Type.FLOAT: return "java/lang/Float";
            case Type.DOUBLE: return "java/lang/Double";
        }
        throw new IllegalStateException(p.toString());
    }

    /** 스택 맨 위 값을 from 형에서 to 형으로 바꾼다(형변환·박싱·언박싱·넓히기) */
    static void convert(MethodVisitor mv, Type from, Type to) {
        if (from.equals(to)) return;
        if (!prim(from) && !prim(to)) {
            if (!to.getInternalName().equals("java/lang/Object")) mv.visitTypeInsn(CHECKCAST, to.getInternalName());
            return;
        }
        if (prim(from) && !prim(to)) {
            String b = box(from);
            mv.visitMethodInsn(INVOKESTATIC, b, "valueOf", "(" + from.getDescriptor() + ")L" + b + ";", false);
            if (!to.getInternalName().equals("java/lang/Object") && !to.getInternalName().equals(b)) mv.visitTypeInsn(CHECKCAST, to.getInternalName());
            return;
        }
        if (!prim(from) && prim(to)) {
            String b = box(to);
            String owner = from.getInternalName();
            if (owner.equals("java/lang/Object") || owner.equals("java/lang/Number") || !owner.startsWith("java/lang/")) {
                if (to.getSort() == Type.BOOLEAN || to.getSort() == Type.CHAR) { mv.visitTypeInsn(CHECKCAST, b); owner = b; }
                else { mv.visitTypeInsn(CHECKCAST, "java/lang/Number"); owner = "java/lang/Number"; }
            }
            if (owner.equals("java/lang/Number")) mv.visitMethodInsn(INVOKEVIRTUAL, owner, to.getClassName() + "Value", "()" + to.getDescriptor(), false);
            else {
                Type unboxed = unboxedOf(owner);
                mv.visitMethodInsn(INVOKEVIRTUAL, owner, unboxed.getClassName() + "Value", "()" + unboxed.getDescriptor(), false);
                widen(mv, unboxed, to);
            }
            return;
        }
        widen(mv, from, to);
    }

    static Type unboxedOf(String owner) {
        switch (owner) {
            case "java/lang/Boolean": return Type.BOOLEAN_TYPE;
            case "java/lang/Character": return Type.CHAR_TYPE;
            case "java/lang/Byte": return Type.BYTE_TYPE;
            case "java/lang/Short": return Type.SHORT_TYPE;
            case "java/lang/Integer": return Type.INT_TYPE;
            case "java/lang/Long": return Type.LONG_TYPE;
            case "java/lang/Float": return Type.FLOAT_TYPE;
            case "java/lang/Double": return Type.DOUBLE_TYPE;
        }
        throw new IllegalStateException(owner);
    }

    static void widen(MethodVisitor mv, Type from, Type to) {
        if (from.equals(to)) return;
        int f = from.getSort() <= Type.INT ? Type.INT : from.getSort();
        int t = to.getSort();
        if (f == Type.INT && t == Type.LONG) mv.visitInsn(I2L);
        else if (f == Type.INT && t == Type.FLOAT) mv.visitInsn(I2F);
        else if (f == Type.INT && t == Type.DOUBLE) mv.visitInsn(I2D);
        else if (f == Type.LONG && t == Type.FLOAT) mv.visitInsn(L2F);
        else if (f == Type.LONG && t == Type.DOUBLE) mv.visitInsn(L2D);
        else if (f == Type.FLOAT && t == Type.DOUBLE) mv.visitInsn(F2D);
        else if (f == Type.INT && t <= Type.INT) { }
        else throw new IllegalStateException("widen " + from + " -> " + to);
    }
}
