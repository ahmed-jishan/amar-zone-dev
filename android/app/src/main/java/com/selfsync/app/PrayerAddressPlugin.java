package com.selfsync.app;

import android.location.Address;
import android.location.Geocoder;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "PrayerAddress")
public class PrayerAddressPlugin extends Plugin {
    private static final int MAX_MATCHES = 5;
    private final ExecutorService legacyWorker = Executors.newSingleThreadExecutor();
    private final Handler deadlines = new Handler(Looper.getMainLooper());
    private volatile boolean closed;

    private interface AddressResult {
        void complete(List<Address> addresses);
    }

    @PluginMethod
    @SuppressWarnings("deprecation")
    public void reverse(PluginCall call) {
        Double latitude = call.getDouble("latitude");
        Double longitude = call.getDouble("longitude");
        if (latitude == null || longitude == null ||
            !(latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180)) {
            call.reject("Invalid coordinates", "INVALID_COORDINATES");
            return;
        }
        if (!Geocoder.isPresent()) {
            call.resolve();
            return;
        }

        AtomicBoolean finished = new AtomicBoolean(false);
        Runnable expired = () -> {
            if (!closed && finished.compareAndSet(false, true)) call.resolve();
        };
        AddressResult result = addresses -> {
            if (closed || !finished.compareAndSet(false, true)) return;
            deadlines.removeCallbacks(expired);
            if (addresses == null || addresses.isEmpty()) {
                call.resolve();
                return;
            }
            JSArray matches = new JSArray();
            for (Address address : addresses) {
                if (address != null) matches.put(addressParts(address));
                if (matches.length() == MAX_MATCHES) break;
            }
            call.resolve(new JSObject().put("matches", matches));
        };
        deadlines.postDelayed(expired, 8000);

        try {
            Locale locale = Locale.forLanguageTag("bn".equals(call.getString("language")) ? "bn-BD" : "en");
            Geocoder geocoder = new Geocoder(getContext(), locale);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                geocoder.getFromLocation(latitude, longitude, MAX_MATCHES, new Geocoder.GeocodeListener() {
                    @Override
                    public void onGeocode(List<Address> addresses) {
                        result.complete(addresses);
                    }

                    @Override
                    public void onError(String ignored) {
                        result.complete(null);
                    }
                });
            } else {
                legacyWorker.execute(() -> {
                    if (closed || finished.get()) return;
                    try {
                        result.complete(geocoder.getFromLocation(latitude, longitude, MAX_MATCHES));
                    } catch (IOException | RuntimeException ignored) {
                        result.complete(null);
                    }
                });
            }
        } catch (RuntimeException ignored) {
            result.complete(null);
        }
    }

    private static JSObject addressParts(Address address) {
        JSObject parts = new JSObject();
        parts.put("building", address.getPremises());
        parts.put("feature", address.getFeatureName());
        parts.put("houseNumber", address.getSubThoroughfare());
        parts.put("road", address.getThoroughfare());
        parts.put("neighborhood", address.getSubLocality());
        parts.put("city", address.getLocality());
        parts.put("district", address.getSubAdminArea());
        parts.put("region", address.getAdminArea());
        parts.put("postalCode", address.getPostalCode());
        parts.put("country", address.getCountryName());
        if (address.hasLatitude()) parts.put("latitude", address.getLatitude());
        if (address.hasLongitude()) parts.put("longitude", address.getLongitude());
        StringBuilder formatted = new StringBuilder();
        for (int i = 0; i <= address.getMaxAddressLineIndex(); i++) {
            String line = address.getAddressLine(i);
            if (line == null || line.trim().isEmpty()) continue;
            if (formatted.length() > 0) formatted.append(", ");
            formatted.append(line.trim());
        }
        if (formatted.length() > 0) parts.put("formatted", formatted.toString());
        return parts;
    }

    @Override
    protected void handleOnDestroy() {
        closed = true;
        deadlines.removeCallbacksAndMessages(null);
        legacyWorker.shutdownNow();
        super.handleOnDestroy();
    }
}
