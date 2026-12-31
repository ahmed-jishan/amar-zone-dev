package com.selfsync.app;

import android.accounts.Account;
import android.accounts.AccountManager;
import android.app.Activity;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.IntentSender;
import android.os.Bundle;
import android.os.IBinder;
import com.google.android.gms.auth.api.identity.AuthorizationClient;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.AccountPicker;
import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.api.Scope;
import com.google.android.gms.common.api.UnsupportedApiCallException;
import com.selfsync.app.GmailConsentPlugin.Failure;
import java.util.Arrays;
import java.util.Collections;

public final class GmailConsentActivity extends Activity {
    private static final int CHOOSE_ACCOUNT = 1, CONSENT = 2;
    private static final String GOOGLE = "com.google";
    private GmailConsentPlugin.Request request;
    private Runnable nextStep;
    private int awaiting;
    private boolean resumed;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Bundle args = getIntent().getExtras();
        IBinder binder = args == null ? null : args.getBinder(GmailConsentPlugin.REQUEST);
        if (!(binder instanceof GmailConsentPlugin.Request)) { finish(); return; }
        request = (GmailConsentPlugin.Request) binder;
        if (state != null || !request.isLive()) { end(null, Failure.INTERRUPTED); return; }
        nextStep = this::chooseAccount;
    }

    @Override
    protected void onResume() {
        super.onResume();
        resumed = true;
        runNextStep();
    }

    private void runNextStep() {
        if (!resumed || isFinishing()) return;
        if (request == null || !request.isLive()) { end(null, Failure.INTERRUPTED); return; }
        Runnable step = nextStep;
        nextStep = null;
        try {
            if (step != null) step.run();
        } catch (ActivityNotFoundException unavailable) {
            end(null, Failure.PLAY_SERVICES_UNAVAILABLE);
        } catch (RuntimeException failed) {
            end(null, Failure.AUTHORIZATION_FAILED);
        }
    }

    private void chooseAccount() {
        if (GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(this) != ConnectionResult.SUCCESS) {
            end(null, Failure.PLAY_SERVICES_UNAVAILABLE);
            return;
        }
        AccountPicker.AccountChooserOptions options = new AccountPicker.AccountChooserOptions.Builder()
                .setAllowableAccountsTypes(Collections.singletonList(GOOGLE)).setAlwaysShowAccountPicker(true).build();
        awaiting = CHOOSE_ACCOUNT;
        startActivityForResult(AccountPicker.newChooseAccountIntent(options), CHOOSE_ACCOUNT);
    }

    @Override
    protected void onActivityResult(int code, int status, Intent data) {
        super.onActivityResult(code, status, data);
        if (code != awaiting || (code != CHOOSE_ACCOUNT && code != CONSENT)) { end(null, Failure.INTERRUPTED); return; }
        awaiting = 0;
        if (status == RESULT_CANCELED) { end(null, Failure.CANCELLED); return; }
        if (status != RESULT_OK || data == null) { end(null, Failure.AUTHORIZATION_FAILED); return; }
        // Android normally delivers a result just before resume. Never start another UI
        // or hand over a token in the background, and never persist the returned intent.
        nextStep = () -> {
            if (code == CHOOSE_ACCOUNT) {
                String name = data.getStringExtra(AccountManager.KEY_ACCOUNT_NAME);
                if (name == null || name.trim().isEmpty() || !GOOGLE.equals(data.getStringExtra(AccountManager.KEY_ACCOUNT_TYPE))) {
                    end(null, Failure.AUTHORIZATION_FAILED);
                    return;
                }
                authorize(new Account(name, GOOGLE));
            } else {
                try {
                    end(Identity.getAuthorizationClient(this).getAuthorizationResultFromIntent(data), null);
                } catch (ApiException failed) {
                    end(null, failure(failed));
                }
            }
        };
        runNextStep();
    }

    private void authorize(Account selected) {
        AuthorizationClient client = Identity.getAuthorizationClient(this);
        String gmail = request.permanentDelete ? GmailConsentPlugin.GMAIL_FULL : GmailConsentPlugin.GMAIL_MODIFY;
        AuthorizationRequest grant = AuthorizationRequest.builder().setAccount(selected)
                .setRequestedScopes(Arrays.asList(new Scope("openid"), new Scope("email"), new Scope(gmail)))
                .setOptOutIncludingGrantedScopes(true).build();
        client.authorize(grant).addOnCompleteListener(this, task -> {
            if (!resumed || isFinishing() || request == null || !request.isLive()) { end(null, Failure.INTERRUPTED); return; }
            if (task.isCanceled()) { end(null, Failure.CANCELLED); return; }
            if (!task.isSuccessful()) { end(null, failure(task.getException())); return; }
            try {
                AuthorizationResult result = task.getResult();
                if (result == null || !result.hasResolution()) { end(result, null); return; }
                PendingIntent pending = result.getPendingIntent();
                if (pending == null) { end(null, Failure.AUTHORIZATION_FAILED); return; }
                awaiting = CONSENT;
                startIntentSenderForResult(pending.getIntentSender(), CONSENT, null, 0, 0, 0);
            } catch (IntentSender.SendIntentException | RuntimeException failed) {
                end(null, Failure.AUTHORIZATION_FAILED);
            }
        });
    }

    static Failure failure(Exception error) {
        if (error instanceof UnsupportedApiCallException) return Failure.PLAY_SERVICES_UNAVAILABLE;
        if (error instanceof ApiException) {
            int status = ((ApiException) error).getStatusCode();
            if (status == CommonStatusCodes.CANCELED) return Failure.CANCELLED;
            if (status == CommonStatusCodes.SERVICE_DISABLED || status == CommonStatusCodes.SERVICE_VERSION_UPDATE_REQUIRED) {
                return Failure.PLAY_SERVICES_UNAVAILABLE;
            }
        }
        return Failure.AUTHORIZATION_FAILED;
    }

    @Override
    protected void onPause() {
        resumed = false;
        if (awaiting == 0 && !isFinishing()) end(null, Failure.INTERRUPTED);
        super.onPause();
    }

    private void end(AuthorizationResult result, Failure error) {
        if (request != null) request.finish(result, error);
        request = null;
        nextStep = null;
        finish();
    }

    @Override
    protected void onDestroy() {
        if (request != null) request.finish(null, Failure.INTERRUPTED);
        nextStep = null;
        super.onDestroy();
    }
}
