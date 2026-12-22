package kr.eumsoft.docs;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.OpenableColumns;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/** 휴대폰 파일 열기·저장·인쇄·공유를 편집기 화면(JS)에 이어 주는 플러그인. */
@CapacitorPlugin(name = "EumFiles")
public class EumFilesPlugin extends Plugin {

    private static final int RW = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
    private Intent pendingLaunch;
    private boolean launchTaken; // 화면(JS)이 시작 파일을 이미 받아 갔는가

    @Override
    public void load() {
        pendingLaunch = getActivity().getIntent();
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        getActivity().setIntent(intent);
        synchronized (this) {
            // 꺼져 있던 앱이 예전 파일 정보로 되살아난 직후에 새 파일이 오면, 화면이 아직 준비 전이라
            // 알림을 놓친다 → 시작 파일을 새 파일로 바꿔 두면 화면이 준비됐을 때 이것을 연다.
            if (!launchTaken) { pendingLaunch = intent; return; }
        }
        JSObject file = fileFromIntent(intent);
        if (file != null) bridge.triggerWindowJSEvent("eumLaunch", file.toString());
    }

    /** 다른 앱(파일 관리자·카카오톡 등)에서 "이음과 문서로 열기"로 넘어온 파일. 한 번만 돌려준다. */
    @PluginMethod
    public void getLaunch(PluginCall call) {
        Intent launch;
        synchronized (this) {
            launch = pendingLaunch;
            pendingLaunch = null;
            launchTaken = true;
        }
        JSObject file = fileFromIntent(launch);
        call.resolve(file != null ? file : new JSObject());
    }

    private JSObject fileFromIntent(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction()) || intent.getData() == null) return null;
        Uri uri = intent.getData();
        JSObject o = new JSObject();
        o.put("uri", uri.toString());
        o.put("name", displayName(uri));
        try {
            // 보낸 앱이 허락한 경우에만 성공한다. 성공하면 앱을 다시 켜도 최근 문서에서 열 수 있다.
            getContext().getContentResolver().takePersistableUriPermission(uri, intent.getFlags() & RW);
        } catch (Exception notPersistable) {
            // 잠시만 열어 준 파일(카카오톡·다운로드 알림 등)은 앱을 다시 켜면 못 읽으므로 앱 안에 복사본을 둔다.
            try (InputStream in = getContext().getContentResolver().openInputStream(uri)) {
                File dir = new File(getContext().getFilesDir(), "recent");
                dir.mkdirs();
                File f = new File(dir, System.currentTimeMillis() + "_" + displayName(uri));
                try (OutputStream out = new FileOutputStream(f)) { out.write(readAll(in)); }
                o.put("copy", Uri.fromFile(f).toString());
            } catch (Exception ignored) {}
        }
        return o;
    }

    @PluginMethod
    public void pickOpen(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("*/*");
        i.addFlags(RW | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, i, "onPicked");
    }

    @PluginMethod
    public void pickSave(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType(call.getString("mime", "application/octet-stream"));
        i.putExtra(Intent.EXTRA_TITLE, call.getString("name", "문서.hwp"));
        i.addFlags(RW | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, i, "onPicked");
    }

    @ActivityCallback
    private void onPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.resolve(new JSObject());
            return;
        }
        Uri uri = data.getData();
        try {
            // 앱을 껐다 켜도 "최근 문서"에서 다시 열고 저장할 수 있게 권한을 유지한다.
            getContext().getContentResolver().takePersistableUriPermission(uri, data.getFlags() & RW);
        } catch (Exception ignored) {}
        JSObject o = new JSObject();
        o.put("uri", uri.toString());
        o.put("name", displayName(uri));
        call.resolve(o);
    }

    /** 지금 이 파일을 읽을 권한이 있는지 */
    @PluginMethod
    public void canRead(PluginCall call) {
        JSObject o = new JSObject();
        try (InputStream in = getContext().getContentResolver().openInputStream(Uri.parse(call.getString("uri")))) {
            o.put("ok", in != null);
        } catch (Exception e) {
            o.put("ok", false);
        }
        call.resolve(o);
    }

    @PluginMethod
    public void read(PluginCall call) {
        Uri uri = Uri.parse(call.getString("uri"));
        try (InputStream in = getContext().getContentResolver().openInputStream(uri)) {
            JSObject o = new JSObject();
            o.put("data", Base64.encodeToString(readAll(in), Base64.NO_WRAP));
            o.put("name", displayName(uri));
            call.resolve(o);
            InAppReview.success(getActivity()); // 문서를 읽어 열어 봤다
        } catch (Exception e) {
            call.reject("파일을 읽을 수 없습니다: " + e.getMessage());
        }
    }

    @PluginMethod
    public void write(PluginCall call) {
        Uri uri = Uri.parse(call.getString("uri"));
        byte[] bytes = Base64.decode(call.getString("data"), Base64.DEFAULT);
        try (OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt")) {
            out.write(bytes);
            call.resolve();
            InAppReview.success(getActivity()); // 문서를 저장했다
        } catch (Exception e) {
            call.reject("파일을 저장할 수 없습니다: " + e.getMessage());
        }
    }

    /** 지금 화면(인쇄용으로 바꿔 둔 쪽들)을 안드로이드 인쇄 창으로 보낸다. 거기서 PDF 저장·프린터 선택. */
    @PluginMethod
    public void print(PluginCall call) {
        String name = call.getString("name", "문서");
        getActivity().runOnUiThread(() -> {
            PrintManager pm = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
            pm.print(name, bridge.getWebView().createPrintDocumentAdapter(name), new PrintAttributes.Builder().build());
            call.resolve();
        });
    }

    @PluginMethod
    public void share(PluginCall call) {
        Uri src = Uri.parse(call.getString("uri"));
        String name = call.getString("name", "문서.hwp");
        try (InputStream in = getContext().getContentResolver().openInputStream(src)) {
            File dir = new File(getContext().getCacheDir(), "share");
            dir.mkdirs();
            File f = new File(dir, name);
            try (FileOutputStream out = new FileOutputStream(f)) {
                out.write(readAll(in));
            }
            Uri shared = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("application/octet-stream");
            send.putExtra(Intent.EXTRA_STREAM, shared);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            // app=kakao 이면 카카오톡으로 바로 보낸다. 카카오톡이 없으면 앱 고르는 창으로.
            if ("kakao".equals(call.getString("app"))) {
                try {
                    getActivity().startActivity(new Intent(send).setPackage("com.kakao.talk"));
                    call.resolve();
                    return;
                } catch (android.content.ActivityNotFoundException e) { /* 아래 고르는 창으로 */ }
            }
            getActivity().startActivity(Intent.createChooser(send, name));
            call.resolve();
        } catch (Exception e) {
            call.reject("공유할 수 없습니다: " + e.getMessage());
        }
    }

    @PluginMethod
    public void exit(PluginCall call) {
        call.resolve();
        getActivity().finish();
    }

    private static byte[] readAll(InputStream in) throws Exception {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        byte[] chunk = new byte[65536];
        int n;
        while ((n = in.read(chunk)) > 0) buf.write(chunk, 0, n);
        return buf.toByteArray();
    }

    private String displayName(Uri uri) {
        if (ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) {
            try (Cursor c = getContext().getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
                if (c != null && c.moveToFirst() && !c.isNull(0)) return c.getString(0);
            } catch (Exception ignored) {}
        }
        String last = uri.getLastPathSegment();
        return last == null ? "문서.hwp" : last.substring(last.lastIndexOf('/') + 1);
    }
}
