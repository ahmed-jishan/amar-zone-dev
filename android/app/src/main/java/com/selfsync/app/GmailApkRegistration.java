package com.selfsync.app;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

final class GmailApkRegistration {
    private final String packageName, clientId, certificateSha1;

    GmailApkRegistration(String packageName, String clientId, String certificateSha1) {
        this.packageName = packageName;
        this.clientId = clientId;
        this.certificateSha1 = certificateSha1;
    }

    interface CurrentSigners {
        byte[][] read() throws PackageManager.NameNotFoundException;
    }

    static boolean matchesInstalled(Context context, String configuredClientId) {
        GmailApkRegistration registration = new GmailApkRegistration(context.getString(R.string.gmail_registered_package),
                context.getString(R.string.gmail_registered_client_id), context.getString(R.string.gmail_registered_certificate_sha1));
        String installedPackage = context.getPackageName();
        return registration.matches(installedPackage, configuredClientId, () -> currentSigners(context.getPackageManager(), installedPackage));
    }

    boolean matches(String installedPackage, String configuredClientId, CurrentSigners lookup) {
        if (!packageName.equals(installedPackage) || configuredClientId == null || configuredClientId.trim().isEmpty()
                || !clientId.equals(configuredClientId)) return false;
        try {
            byte[][] signers = lookup.read();
            if (signers == null || signers.length != 1 || signers[0] == null || signers[0].length == 0) return false;
            byte[] digest = MessageDigest.getInstance("SHA-1").digest(signers[0]);
            StringBuilder fingerprint = new StringBuilder(59);
            for (byte b : digest) {
                if (fingerprint.length() > 0) fingerprint.append(':');
                fingerprint.append(Character.forDigit((b & 0xff) >>> 4, 16)).append(Character.forDigit(b & 15, 16));
            }
            return certificateSha1.equalsIgnoreCase(fingerprint.toString());
        } catch (PackageManager.NameNotFoundException | NoSuchAlgorithmException | RuntimeException unreadable) {
            return false;
        }
    }

    @SuppressWarnings("deprecation")
    private static byte[][] currentSigners(PackageManager manager, String installedPackage) throws PackageManager.NameNotFoundException {
        Signature[] signatures;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            int flags = PackageManager.GET_SIGNING_CERTIFICATES;
            PackageInfo info = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                    ? manager.getPackageInfo(installedPackage, PackageManager.PackageInfoFlags.of(flags))
                    : manager.getPackageInfo(installedPackage, flags);
            // OAuth identifies this installed APK, not a past signer in its rotation history.
            if (info.signingInfo == null) return null;
            signatures = info.signingInfo.getApkContentsSigners();
        } else {
            signatures = manager.getPackageInfo(installedPackage, PackageManager.GET_SIGNATURES).signatures;
        }
        if (signatures == null) return null;
        byte[][] certificates = new byte[signatures.length][];
        for (int i = 0; i < signatures.length; i++) {
            if (signatures[i] == null) return null;
            certificates[i] = signatures[i].toByteArray();
        }
        return certificates;
    }
}
