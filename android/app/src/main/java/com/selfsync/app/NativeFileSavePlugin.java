package com.selfsync.app;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.PluginMethod;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import android.util.Base64;

@CapacitorPlugin(name = "NativeFileSave")
public class NativeFileSavePlugin extends Plugin {

    @PluginMethod
    public void saveText(PluginCall call) {
        begin(call);
    }

    @PluginMethod
    public void saveBase64(PluginCall call) {
        begin(call);
    }

    static String exportName(String name) {
        String cleaned = name == null ? "" : name.replaceAll("[\\p{Cntrl}\\\\/:*?\"<>|]", "-").trim();
        if (cleaned.isEmpty() || cleaned.equals(".") || cleaned.equals("..")) return "selfsync-export.txt";
        return cleaned.length() > 120 ? cleaned.substring(0, 120) : cleaned;
    }

    private void begin(PluginCall call) {
        String name = exportName(call.getString("filename"));
        String mime = call.getString("mimeType", "application/octet-stream").split(";", 2)[0];
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, name);
                values.put(MediaStore.Downloads.MIME_TYPE, mime);
                values.put(MediaStore.Downloads.IS_PENDING, 1);
                Uri uri = getContext().getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) throw new IllegalStateException("Downloads collection is unavailable");
                write(call, uri, true);
            } else {
                Intent pick = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(mime).putExtra(Intent.EXTRA_TITLE, name);
                startActivityForResult(call, pick, "documentChosen");
            }
        } catch (Exception error) {
            call.reject("Could not open a file destination", error);
        }
    }

    @ActivityCallback
    private void documentChosen(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri uri = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            call.reject("File save cancelled", "CANCELLED");
            return;
        }
        getBridge().execute(() -> write(call, uri, false));
    }

    private void write(PluginCall call, Uri uri, boolean pending) {
        try {
            boolean binary = "saveBase64".equals(call.getMethodName());
            String data = call.getString(binary ? "base64" : "text", "");
            if (data.length() > 32 * 1024 * 1024) throw new IllegalArgumentException("File is too large for one export");
            byte[] bytes = binary ? Base64.decode(data, Base64.DEFAULT) : data.getBytes(StandardCharsets.UTF_8);
            try (OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt")) {
                if (out == null) throw new IllegalStateException("Could not open output");
                out.write(bytes);
            }
            if (pending && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.IS_PENDING, 0);
                if (getContext().getContentResolver().update(uri, values, null, null) != 1) throw new IllegalStateException("Could not publish download");
            }
            JSObject result = new JSObject();
            result.put("uri", uri.toString());
            result.put("filename", exportName(call.getString("filename")));
            call.resolve(result);
        } catch (Exception error) {
            // Only remove our new pending entry, never an existing document chosen by the user.
            if (pending) {
                try { getContext().getContentResolver().delete(uri, null, null); } catch (Exception ignored) { }
            }
            call.reject("Could not save file", error);
        }
    }
}
