package com.selfsync.app;

import android.content.Intent;
import android.os.SystemClock;
import android.view.Window;
import android.view.WindowManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "CaptureInbox")
public class CaptureInboxPlugin extends Plugin {
    private boolean resumed;
    private int previewId;
    private boolean addedSecureFlag;

    private void signal() {
        if (resumed && CaptureRequest.hasPending() && hasListeners("pending")) notifyListeners("pending", new JSObject());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        if (CaptureRequest.WAKE.equals(intent.getAction())) signal();
    }

    @Override
    protected void handleOnResume() { resumed = true; signal(); }

    @Override
    protected void handleOnPause() { resumed = false; }

    @PluginMethod
    public void take(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            long now = SystemClock.elapsedRealtime();
            CaptureRequest item = resumed ? CaptureRequest.take(now) : null;
            JSObject result = new JSObject();
            if (item != null) {
                result.put("id", item.id);
                result.put("expiresAt", System.currentTimeMillis() + (item.expiresAt - now));
                if (Intent.ACTION_SEND.equals(item.action)) {
                    // Capacitor's debug JS bridge normally logs entire plugin replies.
                    if (getBridge().getConfig().isLoggingEnabled()) { call.resolve(new JSObject().put("unavailable", true)); return; }
                    Window window = getActivity().getWindow();
                    if ((window.getAttributes().flags & WindowManager.LayoutParams.FLAG_SECURE) == 0) {
                        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE);
                        addedSecureFlag = true;
                    }
                    previewId = item.id;
                    result.put("source", "share").put("action", "send").put("mime", "text/plain")
                            .put("text", item.text).put("truncated", item.truncated);
                } else if (CaptureRequest.TASK.equals(item.action) || CaptureRequest.EXPENSE.equals(item.action)) {
                    result.put("source", "widget").put("action", CaptureRequest.TASK.equals(item.action) ? "task" : "expense");
                }
            }
            call.resolve(result);
        });
    }

    @PluginMethod
    public void closePreview(PluginCall call) {
        int id = call.getInt("id", 0);
        getActivity().runOnUiThread(() -> {
            if (id != 0 && id == previewId) {
                if (addedSecureFlag) getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
                previewId = 0;
                addedSecureFlag = false;
            }
            call.resolve();
        });
    }
}
