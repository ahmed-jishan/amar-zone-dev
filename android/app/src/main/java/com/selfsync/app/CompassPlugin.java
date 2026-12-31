package com.selfsync.app;

import android.content.Context;
import android.hardware.GeomagneticField;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.SystemClock;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;
import org.json.JSONException;

/** Streams the phone's attitude to the Qibla compass. It reads only motion and magnetic sensors. */
@CapacitorPlugin(name = "Compass")
public class CompassPlugin extends Plugin implements SensorEventListener {
    private static final long INTERVAL = 60L;
    private final float[] rotation = new float[9];
    private SensorManager sensors;
    private Sensor attitude, magnet;
    private boolean started, listening;
    private double declination;
    private double field = -1;
    private int accuracy = -1;
    private long sentAt;

    @Override public void load() {
        sensors = (SensorManager) getContext().getSystemService(Context.SENSOR_SERVICE);
        if (sensors == null) return;
        attitude = sensors.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
        if (attitude == null) attitude = sensors.getDefaultSensor(Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR);
        magnet = sensors.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD);
    }

    @PluginMethod
    public synchronized void start(PluginCall call) {
        Double latitude = call.getDouble("latitude"), longitude = call.getDouble("longitude");
        if (latitude == null || longitude == null || !(Math.abs(latitude) <= 90) || !(Math.abs(longitude) <= 180)) {
            call.reject("A location is needed to find true north");
            return;
        }
        // Magnetic north differs from true north by this angle, and the Qibla bearing is from true north.
        declination = new GeomagneticField(latitude.floatValue(), longitude.floatValue(), 0, System.currentTimeMillis()).getDeclination();
        started = true;
        // Without a magnetometer a rotation vector has no fixed north.
        call.resolve(new JSObject().put("available", magnet != null && listen()));
    }

    @PluginMethod
    public synchronized void stop(PluginCall call) {
        started = false;
        silence();
        call.resolve();
    }

    private boolean listen() {
        if (listening) return true;
        if (attitude == null) return false;
        accuracy = -1;
        field = -1;
        listening = sensors.registerListener(this, attitude, SensorManager.SENSOR_DELAY_GAME);
        if (listening && magnet != null) sensors.registerListener(this, magnet, SensorManager.SENSOR_DELAY_UI);
        return listening;
    }

    private void silence() {
        if (listening) sensors.unregisterListener(this);
        listening = false;
    }

    @Override protected synchronized void handleOnPause() { silence(); super.handleOnPause(); }
    @Override protected synchronized void handleOnResume() { super.handleOnResume(); if (started) listen(); }
    @Override protected synchronized void handleOnDestroy() { started = false; silence(); super.handleOnDestroy(); }

    @Override public synchronized void onAccuracyChanged(Sensor sensor, int value) {
        if (sensor.getType() == Sensor.TYPE_MAGNETIC_FIELD) accuracy = value;
    }

    @Override public synchronized void onSensorChanged(SensorEvent event) {
        if (!listening) return;
        if (event.sensor.getType() == Sensor.TYPE_MAGNETIC_FIELD) {
            accuracy = event.accuracy;
            field = Math.sqrt(event.values[0] * event.values[0] + event.values[1] * event.values[1] + event.values[2] * event.values[2]);
            return;
        }
        long now = SystemClock.elapsedRealtime();
        if (now - sentAt < INTERVAL) return;
        sentAt = now;
        SensorManager.getRotationMatrixFromVector(rotation, event.values);
        try {
            JSONArray matrix = new JSONArray();
            for (float value : rotation) matrix.put((double) value);
            JSObject reading = new JSObject();
            reading.put("matrix", matrix);
            reading.put("declination", declination);
            reading.put("accuracy", accuracy);
            reading.put("field", field);
            notifyListeners("reading", reading);
        } catch (JSONException ignored) { /* A non-finite sample is skipped; the next one follows within milliseconds. */ }
    }
}
