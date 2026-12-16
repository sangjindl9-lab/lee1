import jdk.internal.org.objectweb.asm.*;
import java.io.*; import java.nio.file.*; import java.util.*; import java.util.zip.*;
public class ApiCheck {
  static Map<String, byte[]> plat = new HashMap<>();
  static Map<String, Set<String>> memo = new HashMap<>();
  static Set<String> members(String cls) {
    if (memo.containsKey(cls)) return memo.get(cls); String c = cls; Set<String> s = new HashSet<>(); byte[] b = plat.get(c); if (b == null) { memo.put(cls, null); return null; }
      ClassReader r = new ClassReader(b); final String[] sup = {r.getSuperName()}; final String[] itf = r.getInterfaces();
      r.accept(new ClassVisitor(Opcodes.ASM9){ public MethodVisitor visitMethod(int a,String n,String d,String si,String[] e){ s.add(n+d); return null;} public FieldVisitor visitField(int a,String n,String d,String si,Object v){ s.add(n+":"+d); return null;} }, ClassReader.SKIP_CODE);
      if (sup[0]!=null){ Set<String> p=members(sup[0]); if(p!=null) s.addAll(p);} for(String i:itf){Set<String> p=members(i); if(p!=null) s.addAll(p);} memo.put(cls, s); return s;
  }
  public static void main(String[] a) throws Exception {
    try (ZipFile z = new ZipFile(a[0])) { for (Enumeration<? extends ZipEntry> e = z.entries(); e.hasMoreElements();) { ZipEntry en = e.nextElement(); if (en.getName().endsWith(".class")) plat.put(en.getName().replace(".class",""), z.getInputStream(en).readAllBytes()); } }
    Set<String> bad = new TreeSet<>();
    for (int i = 1; i < a.length; i++) Files.walk(Paths.get(a[i])).filter(p -> p.toString().endsWith(".class")).forEach(p -> { try {
      new ClassReader(Files.readAllBytes(p)).accept(new ClassVisitor(Opcodes.ASM9){ public MethodVisitor visitMethod(int ac,String n,String d,String si,String[] ex){ return new MethodVisitor(Opcodes.ASM9){
        void chk(String o, String k){ if(!(o.startsWith("java/")||o.startsWith("javax/"))) return; if(o.startsWith("[")) return; Set<String> m=members(o); if(m==null){bad.add("CLASS "+o);return;} if(!m.contains(k)) bad.add(o+"."+k); }
        public void visitMethodInsn(int op,String o,String nm,String d,boolean itf){ chk(o,nm+d);} public void visitFieldInsn(int op,String o,String nm,String d){ chk(o,nm+":"+d);} public void visitInvokeDynamicInsn(String n,String d,Handle h,Object... args){ bad.add("INDY "+h);} };}}, 0);
    } catch (IOException ex) { throw new UncheckedIOException(ex);} });
    bad.forEach(System.out::println); System.out.println("missing: " + bad.size());
  }
}
