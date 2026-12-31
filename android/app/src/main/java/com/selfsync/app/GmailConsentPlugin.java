package com.selfsync.app;

import android.content.Intent;
import android.os.Binder;
import android.os.Bundle;
import androidx.appcompat.app.AppCompatActivity;
import androidx.lifecycle.Lifecycle;
import com.getcapacitor.Bridge;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import java.util.List;

@CapacitorPlugin(name = "GmailConsent")
public final class GmailConsentPlugin extends Plugin {
    static final String GMAIL_MODIFY = "https://www.googleapis.com/auth/gmail.modify";
    // Required by Gmail for permanent deletion only. Requested when the user chooses that, not at sign-in.
    static final String GMAIL_FULL = "https://mail.google.com/";
    static final String REQUEST = "com.selfsync.app.gmail.REQUEST";
    private Request active;

    enum Failure {
        APK_REGISTRATION_MISMATCH("This installation does not match the registered Gmail Android client."),
        BUSY("A Gmail authorization is already in progress."),
        CANCELLED("Gmail authorization was cancelled."),
        INTERRUPTED("Gmail authorization was interrupted. Connect again from SelfSync."),
        PLAY_SERVICES_UNAVAILABLE("Google Play services is missing, disabled, or needs an update."),
        SCOPES_REJECTED("Google did not grant exactly the Gmail and identity permissions required."),
        AUTHORIZATION_FAILED("Gmail authorization was not available.");

        private final String message;
        Failure(String message) { this.message = message; }
        void reject(PluginCall call) { call.reject(message, name()); }
    }

    @PluginMethod
    public void authorize(PluginCall call) {
        if (PluginCall.CALLBACK_ID_DANGLING.equals(call.getCallbackId())) return;
        // Query the installed APK on the Capacitor plugin thread, only on an explicit request.
        boolean registered = GmailApkRegistration.matchesInstalled(getContext(), getConfig().getString("androidClientId"));
        bridge.executeOnMainThread(() -> {
            if (!registered) { Failure.APK_REGISTRATION_MISMATCH.reject(call); return; }
            AppCompatActivity activity = getActivity();
            if (active != null && active.isLive()) { Failure.BUSY.reject(call); return; }
            if (active != null) active.finish(null, Failure.INTERRUPTED);
            if (activity == null || activity.isFinishing() || activity.isDestroyed() || !activity.hasWindowFocus()
                    || !activity.getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED)) {
                Failure.INTERRUPTED.reject(call);
                return;
            }
            boolean permanentDelete = Boolean.TRUE.equals(call.getBoolean("permanentDelete"));
            if (call.getData().length() != (permanentDelete ? 1 : 0) || !privateBridge(bridge)) {
                Failure.AUTHORIZATION_FAILED.reject(call);
                return;
            }
            active = new Request(bridge, call, permanentDelete);
            bridge.saveCall(call);
            Bundle args = new Bundle();
            args.putBinder(REQUEST, active);
            try {
                activity.startActivity(new Intent(activity, GmailConsentActivity.class).putExtras(args));
            } catch (RuntimeException unavailable) {
                active.finish(null, Failure.AUTHORIZATION_FAILED);
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        if (active != null) active.finish(null, Failure.INTERRUPTED);
        active = null;
    }

    private static boolean privateBridge(Bridge bridge) {
        // A logging bridge may print the entire successful plugin response.
        if (bridge.getConfig().isLoggingEnabled() || bridge.getServerUrl() != null) return false;
        String page = bridge.getWebView().getUrl();
        String origin = bridge.getLocalUrl();
        return page != null && origin != null && (page.equals(origin) || page.startsWith(origin + "/"));
    }

    static Failure validateGrant(AuthorizationResult result, boolean permanentDelete) {
        if (result == null || result.hasResolution()) return Failure.AUTHORIZATION_FAILED;
        String token = result.getAccessToken();
        if (token == null || token.trim().isEmpty()) return Failure.AUTHORIZATION_FAILED;
        List<String> scopes = result.getGrantedScopes();
        boolean openid = false, email = false, gmail = false;
        if (scopes == null) return Failure.SCOPES_REJECTED;
        for (Object scope : scopes) {
            if ("openid".equals(scope)) openid = true;
            else if ("email".equals(scope) || "https://www.googleapis.com/auth/userinfo.email".equals(scope)) email = true;
            else if ((permanentDelete ? GMAIL_FULL : GMAIL_MODIFY).equals(scope)) gmail = true;
            else if (permanentDelete && GMAIL_MODIFY.equals(scope)) continue; // Already covered by full access.
            else return Failure.SCOPES_REJECTED;
        }
        return openid && email && gmail ? null : Failure.SCOPES_REJECTED;
    }

    // Only this process can use the original Binder object. No credential is put into an
    // activity result, saved state, or Capacitor's restored-result channel.
    static final class Request extends Binder {
        private Bridge bridge;
        private PluginCall call;
        final boolean permanentDelete;

        Request(Bridge bridge, PluginCall call, boolean permanentDelete) {
            this.bridge = bridge;
            this.call = call;
            this.permanentDelete = permanentDelete;
        }

        private boolean isBound() {
            // Capacitor clears its saved calls when the document navigates or reloads.
            return call != null && bridge.getSavedCall(call.getCallbackId()) == call;
        }

        boolean isLive() {
            return isBound() && !bridge.getActivity().isFinishing() && !bridge.getActivity().isDestroyed() && privateBridge(bridge);
        }

        void finish(AuthorizationResult result, Failure error) {
            PluginCall target = isBound() ? call : null;
            if (error == null && !isLive()) error = Failure.INTERRUPTED;
            call = null;
            bridge = null;
            if (target == null) return;
            if (error == null) error = validateGrant(result, permanentDelete);
            if (error != null) { error.reject(target); return; }
            target.resolve(new JSObject().put("accessToken", result.getAccessToken()).put("scopes", new JSArray(result.getGrantedScopes())));
        }
    }
}
