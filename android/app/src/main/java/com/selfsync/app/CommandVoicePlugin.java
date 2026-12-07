package com.selfsync.app;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.WebViewListener;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.List;

@CapacitorPlugin(name = "CommandVoice", requestCodes = { CommandVoicePlugin.SYSTEM_REQUEST })
public final class CommandVoicePlugin extends Plugin {
    static final int SYSTEM_REQUEST = 0x4356;
    private static final long LISTEN_TIMEOUT_MS = 15_000;
    private static final long HANDOFF_TIMEOUT_MS = 30_000;

    // All attempt state and SpeechRecognizer operations are confined to the main thread.
    private final Handler main = new Handler(Looper.getMainLooper());
    private ActivityResultLauncher<String[]> permissionLauncher;
    private boolean permissionPending;
    private boolean systemPending;
    private boolean resumed;
    private boolean watchingPage;
    private Attempt active;

    private static final class Attempt {
        final PluginCall call;
        final boolean onDevice;
        final Intent intent;
        final String requestId;
        boolean waitingForPermission;
        String phase;
        SpeechRecognizer recognizer;
        Runnable timeout;

        Attempt(PluginCall call, boolean onDevice, Intent intent) {
            this.call = call;
            this.onDevice = onDevice;
            this.intent = intent;
            this.requestId = call.getString("requestId");
        }
    }

    private final OnBackPressedCallback back = new OnBackPressedCallback(true) {
        @Override
        public void handleOnBackPressed() {
            finish(active, "cancelled", null);
            getActivity().getOnBackPressedDispatcher().onBackPressed();
        }
    };

    private final WebViewListener page = new WebViewListener() {
        @Override
        public void onPageStarted(WebView webView) {
            finish(active, "cancelled", null);
        }
    };

    @Override
    public void load() {
        permissionLauncher = bridge.registerForActivityResult(new ActivityResultContracts.RequestMultiplePermissions(), grants -> {
            if (!permissionPending) return;
            permissionPending = false;
            Attempt attempt = active;
            if (attempt == null || !attempt.waitingForPermission) return;
            attempt.waitingForPermission = false;
            Boolean granted = grants.get(Manifest.permission.RECORD_AUDIO);
            if (!Boolean.TRUE.equals(granted)) {
                finish(attempt, granted == null ? "cancelled" : "permission-denied", null);
            } else if (resumed) {
                listen(attempt);
            }
        });
    }

    @PluginMethod
    public void availability(PluginCall call) {
        main.post(() -> call.resolve(new JSObject().put("onDevice", onDeviceAvailable()).put("system", systemAvailable())));
    }

    @PluginMethod
    public void recognize(PluginCall call) {
        if (PluginCall.CALLBACK_ID_DANGLING.equals(call.getCallbackId())) return;
        main.post(() -> {
            String language = call.getString("language");
            String mode = call.getString("mode");
            boolean onDevice = "on-device".equals(mode);
            if ((!"bn".equals(language) && !"en".equals(language)) || (!onDevice && !"system".equals(mode))) {
                resolve(call, "error", null);
                return;
            }
            finish(active, "cancelled", null);
            Activity activity = getActivity();
            if (!resumed || activity.isFinishing() || activity.isDestroyed() || !activity.hasWindowFocus()
                    || (onDevice ? permissionPending : systemPending)) {
                resolve(call, "cancelled", null);
                return;
            }
            if (!(onDevice ? onDeviceAvailable() : systemAvailable())) {
                resolve(call, "unavailable", null);
                return;
            }

            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "bn".equals(language) ? "bn-BD" : "en-US")
                .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
                .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false);
            Attempt attempt = new Attempt(call, onDevice, intent);
            active = attempt;
            bridge.saveCall(call);
            getActivity().getOnBackPressedDispatcher().addCallback(back);
            attempt.timeout = () -> finish(attempt, "error", null);
            main.postDelayed(attempt.timeout, HANDOFF_TIMEOUT_MS);

            if (!onDevice) {
                startSystem(attempt);
            } else if (hasMicPermission()) {
                listen(attempt);
            } else {
                permissionPending = true;
                attempt.waitingForPermission = true;
                reportPhase(attempt, "permission");
                try {
                    permissionLauncher.launch(new String[] { Manifest.permission.RECORD_AUDIO });
                } catch (RuntimeException ignored) {
                    permissionPending = false;
                    finish(attempt, "error", null);
                }
            }
        });
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        main.post(() -> {
            finish(active, "cancelled", null);
            call.resolve();
        });
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        main.post(() -> {
            String target = call.getString("target");
            boolean opened = false;
            if (active == null && resumed && !getActivity().isFinishing()) {
                if ("microphone".equals(target)) {
                    opened = open(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.fromParts("package", getContext().getPackageName(), null)));
                } else if ("voice".equals(target)) {
                    opened = open(new Intent(Settings.ACTION_VOICE_INPUT_SETTINGS))
                        || open(new Intent(Settings.ACTION_INPUT_METHOD_SETTINGS));
                }
            }
            call.resolve(new JSObject().put("opened", opened));
        });
    }

    private boolean open(Intent intent) {
        try {
            getActivity().startActivity(intent);
            return true;
        } catch (RuntimeException ignored) {
            return false;
        }
    }

    private void reportPhase(Attempt attempt, String phase) {
        if (attempt == null || attempt != active || !isBound(attempt) || attempt.requestId == null || attempt.requestId.length() > 100
                || phase.equals(attempt.phase) || "processing".equals(attempt.phase)) return;
        attempt.phase = phase;
        notifyListeners("voiceState", new JSObject().put("requestId", attempt.requestId).put("phase", phase));
    }

    private boolean onDeviceAvailable() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return false;
        try {
            return getContext().getPackageManager().hasSystemFeature(PackageManager.FEATURE_MICROPHONE)
                && SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext());
        } catch (RuntimeException ignored) {
            return false;
        }
    }

    private boolean systemAvailable() {
        try {
            return new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).resolveActivity(getContext().getPackageManager()) != null;
        } catch (RuntimeException ignored) {
            return false;
        }
    }

    private boolean hasMicPermission() {
        return ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
    }

    private void listen(Attempt attempt) {
        if (!isBound(attempt) || getActivity().isFinishing() || getActivity().isDestroyed()) {
            finish(attempt, "cancelled", null);
            return;
        }
        if (!hasMicPermission()) {
            finish(attempt, "permission-denied", null);
            return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || !onDeviceAvailable()) {
            finish(attempt, "unavailable", null);
            return;
        }

        main.removeCallbacks(attempt.timeout);
        main.postDelayed(attempt.timeout, LISTEN_TIMEOUT_MS);
        reportPhase(attempt, "starting");
        try {
            attempt.recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
            attempt.recognizer.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle params) { reportPhase(attempt, "listening"); }
                @Override public void onBeginningOfSpeech() { reportPhase(attempt, "listening"); }
                @Override public void onRmsChanged(float rms) {}
                @Override public void onBufferReceived(byte[] buffer) {}
                @Override public void onEndOfSpeech() { reportPhase(attempt, "processing"); }
                @Override public void onPartialResults(Bundle partial) {}
                @Override public void onEvent(int eventType, Bundle params) {}

                @Override
                public void onResults(Bundle results) {
                    if (attempt != active) return;
                    try {
                        transcript(attempt, results == null ? null : results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION));
                    } catch (RuntimeException ignored) {
                        finish(attempt, "error", null);
                    }
                }

                @Override
                public void onError(int error) {
                    switch (error) {
                        case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                            finish(attempt, "permission-denied", null);
                            break;
                        case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED:
                        case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE:
                            finish(attempt, "unavailable", null);
                            break;
                        default:
                            finish(attempt, "error", null);
                    }
                }
            });
            attempt.recognizer.startListening(attempt.intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true));
        } catch (SecurityException ignored) {
            finish(attempt, "permission-denied", null);
        } catch (IllegalStateException | UnsupportedOperationException ignored) {
            finish(attempt, "unavailable", null);
        } catch (RuntimeException ignored) {
            finish(attempt, "error", null);
        }
    }

    @SuppressWarnings("deprecation")
    private void startSystem(Attempt attempt) {
        systemPending = true;
        reportPhase(attempt, "system");
        try {
            // A known request code lets cancel/timeout dismiss the external UI via finishActivity.
            getActivity().startActivityForResult(attempt.intent, SYSTEM_REQUEST);
        } catch (ActivityNotFoundException | SecurityException ignored) {
            systemPending = false;
            finish(attempt, "unavailable", null);
        } catch (RuntimeException ignored) {
            systemPending = false;
            finish(attempt, "error", null);
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    protected void handleOnActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode != SYSTEM_REQUEST) return;
        savedLastCall = null;
        if (!systemPending) return;
        systemPending = false;
        Attempt attempt = active;
        if (attempt == null || attempt.onDevice) return;
        if (resultCode == Activity.RESULT_CANCELED) {
            finish(attempt, "cancelled", null);
        } else if (resultCode != Activity.RESULT_OK) {
            finish(attempt, "error", null);
        } else {
            try {
                transcript(attempt, data == null ? null : data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS));
            } catch (RuntimeException ignored) {
                finish(attempt, "error", null);
            }
        }
    }

    private void transcript(Attempt attempt, List<?> results) {
        if (results != null) {
            for (Object result : results) {
                if (result instanceof String) {
                    String text = ((String) result).trim();
                    if (!text.isEmpty()) {
                        finish(attempt, "ok", text);
                        return;
                    }
                }
            }
        }
        finish(attempt, "error", null);
    }

    private boolean isBound(Attempt attempt) {
        return bridge.getSavedCall(attempt.call.getCallbackId()) == attempt.call;
    }

    private void finish(Attempt attempt, String status, String text) {
        if (attempt == null || attempt != active) return;
        active = null;
        main.removeCallbacks(attempt.timeout);
        back.remove();
        if (attempt.recognizer != null) {
            try { attempt.recognizer.cancel(); } catch (RuntimeException ignored) {}
            try { attempt.recognizer.destroy(); } catch (RuntimeException ignored) {}
            attempt.recognizer = null;
        } else if (!attempt.onDevice && systemPending) {
            // Keep the request reserved until its result drains, even though the JS call ends now.
            try { getActivity().finishActivity(SYSTEM_REQUEST); } catch (RuntimeException ignored) {}
        }
        if (isBound(attempt)) resolve(attempt.call, status, text);
    }

    private static void resolve(PluginCall call, String status, String text) {
        JSObject result = new JSObject().put("status", status);
        if (text != null) result.put("text", text);
        call.resolve(result);
    }

    @Override
    protected void handleOnStart() {
        if (!watchingPage) {
            bridge.addWebViewListener(page);
            watchingPage = true;
        }
    }

    @Override
    protected void handleOnResume() {
        resumed = true;
        Attempt attempt = active;
        if (attempt == null) return;
        if (!attempt.onDevice) {
            // Android delivers the activity result before resuming its caller on normal return.
            finish(attempt, "cancelled", null);
        } else if (!attempt.waitingForPermission && attempt.recognizer == null) {
            listen(attempt);
        }
    }

    @Override
    protected void handleOnPause() {
        resumed = false;
        if (active != null && active.recognizer != null) finish(active, "cancelled", null);
    }

    @Override
    protected void handleOnStop() {
        // A system recognition activity can legitimately stop its caller while taking the result.
        if (active != null && (active.onDevice || getActivity().isFinishing() || getActivity().isChangingConfigurations())) {
            finish(active, "cancelled", null);
        }
    }

    @Override
    protected void handleOnConfigurationChanged(Configuration newConfig) {
        finish(active, "cancelled", null);
    }

    @Override
    protected void handleOnDestroy() {
        resumed = false;
        finish(active, "cancelled", null);
        if (watchingPage) bridge.removeWebViewListener(page);
    }
}
