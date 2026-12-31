package com.selfsync.app;

import static com.selfsync.app.GmailConsentPlugin.Failure.AUTHORIZATION_FAILED;
import static com.selfsync.app.GmailConsentPlugin.Failure.CANCELLED;
import static com.selfsync.app.GmailConsentPlugin.Failure.PLAY_SERVICES_UNAVAILABLE;
import static com.selfsync.app.GmailConsentPlugin.Failure.SCOPES_REJECTED;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.api.Status;
import java.util.Arrays;
import org.junit.Test;

public class GmailConsentTest {
    private static final String GMAIL = "https://www.googleapis.com/auth/gmail.modify";
    private static final String EMAIL = "https://www.googleapis.com/auth/userinfo.email";
    private static final String PKG = "example.fixture", CLIENT = "fixture-client";
    private static final byte[] CERT = { 0x61, 0x62, 0x63 };
    private static final GmailApkRegistration REGISTRATION = new GmailApkRegistration(PKG, CLIENT,
            "A9:99:3E:36:47:06:81:6A:BA:3E:25:71:78:50:C2:6C:9C:D0:D8:9D");

    @Test public void acceptsOnlyTheRegisteredCurrentApkSigner() {
        assertTrue(REGISTRATION.matches(PKG, CLIENT, () -> new byte[][] { CERT }));
        assertFalse(REGISTRATION.matches(PKG, CLIENT, () -> new byte[][] { { 0x64 } }));
        assertFalse(REGISTRATION.matches(PKG, CLIENT, () -> new byte[][] { CERT, { 0x64 } }));
    }

    @Test public void rejectsWrongPackageOrMissingOrInexactUserClientBeforeSignerLookup() {
        GmailApkRegistration.CurrentSigners mustNotRead = () -> { throw new AssertionError("Unexpected signer lookup"); };
        assertFalse(REGISTRATION.matches(PKG + ".preview", CLIENT, mustNotRead));
        for (String configured : Arrays.asList(null, "", " ", "different-client", CLIENT + " ")) {
            assertFalse(REGISTRATION.matches(PKG, configured, mustNotRead));
        }
    }

    @Test public void rejectsAbsentAndUnreadableSignerInformation() {
        assertFalse(REGISTRATION.matches(PKG, CLIENT, () -> null));
        assertFalse(REGISTRATION.matches(PKG, CLIENT, () -> new byte[0][]));
        assertFalse(REGISTRATION.matches(PKG, CLIENT, () -> new byte[][] { null }));
        assertFalse(REGISTRATION.matches(PKG, CLIENT, () -> new byte[][] { {} }));
        assertFalse(REGISTRATION.matches(PKG, CLIENT, () -> { throw new SecurityException(); }));
    }

    private AuthorizationResult result(String token, String... granted) {
        return new AuthorizationResult(null, token, null, Arrays.asList(granted), null, null);
    }

    private GmailConsentPlugin.Failure validateGrant(AuthorizationResult result) {
        return GmailConsentPlugin.validateGrant(result, false);
    }

    @Test public void permanentDeleteNeedsFullAccessAndNothingUnrelated() {
        String full = "https://mail.google.com/";
        assertNull(GmailConsentPlugin.validateGrant(result("fixture", full, EMAIL, "openid"), true));
        assertNull(GmailConsentPlugin.validateGrant(result("fixture", full, GMAIL, EMAIL, "openid"), true));
        assertEquals(SCOPES_REJECTED, GmailConsentPlugin.validateGrant(result("fixture", GMAIL, EMAIL, "openid"), true));
        assertEquals(SCOPES_REJECTED, GmailConsentPlugin.validateGrant(result("fixture", full, EMAIL), true));
        assertEquals(SCOPES_REJECTED, GmailConsentPlugin.validateGrant(result("fixture", full, EMAIL, "openid", "profile"), true));
    }

    @Test public void acceptsBothGoogleEmailRepresentationsWithoutChangingTheGrant() {
        for (String email : Arrays.asList("email", EMAIL)) {
            AuthorizationResult result = result("fixture", GMAIL, email, "openid");
            assertNull(validateGrant(result));
            assertEquals(Arrays.asList(GMAIL, email, "openid"), result.getGrantedScopes());
        }
    }

    @Test public void refusesPartialIdentityOrGmailPermission() {
        assertEquals(SCOPES_REJECTED, validateGrant(result("fixture")));
        assertEquals(SCOPES_REJECTED, validateGrant(result("fixture", EMAIL, GMAIL)));
        assertEquals(SCOPES_REJECTED, validateGrant(result("fixture", "openid", GMAIL)));
        assertEquals(SCOPES_REJECTED, validateGrant(result("fixture", "openid", "email")));
    }

    @Test public void refusesPreviouslyGrantedAndUnknownScopesRatherThanFilteringThem() {
        for (String extra : Arrays.asList("profile", "https://www.googleapis.com/auth/userinfo.profile",
                "https://www.googleapis.com/auth/drive.appdata", "https://mail.google.com/", "unknown", "", null)) {
            assertEquals(SCOPES_REJECTED, validateGrant(result("fixture", "openid", EMAIL, GMAIL, extra)));
        }
    }

    @Test public void scopesAreNotEnoughWithoutAnAccessToken() {
        assertEquals(AUTHORIZATION_FAILED, validateGrant(null));
        for (String token : Arrays.asList(null, "", " \t")) {
            assertEquals(AUTHORIZATION_FAILED, validateGrant(result(token, GMAIL, EMAIL, "openid")));
        }
    }

    @Test public void distinguishesGoogleCancellationAndUnavailableServicesWithoutForwardingErrorData() {
        assertEquals(CANCELLED, GmailConsentActivity.failure(new ApiException(new Status(CommonStatusCodes.CANCELED))));
        assertEquals(PLAY_SERVICES_UNAVAILABLE, GmailConsentActivity.failure(new ApiException(new Status(CommonStatusCodes.SERVICE_DISABLED))));
        assertEquals(AUTHORIZATION_FAILED, GmailConsentActivity.failure(new Exception("private detail")));
    }
}
