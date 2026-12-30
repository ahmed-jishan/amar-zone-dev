package com.selfsync.app;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "AzanNative")
public class AzanNativePlugin extends Plugin {
    @PluginMethod
    public void replacePlan(PluginCall call) {
        try { call.resolve(AzanAlarms.replace(getContext(), call.getData())); }
        catch (Exception error) { call.reject("Could not replace prayer alarms", error); }
    }

    @PluginMethod
    public void readMarks(PluginCall call) {
        call.resolve(AzanAlarms.readMarks(getContext()));
    }

    @PluginMethod
    public void clearMarks(PluginCall call) {
        try {
            AzanAlarms.clearMarks(getContext(), call.getData().getJSONArray("ids"));
            call.resolve();
        } catch (Exception error) { call.reject("Could not clear prayer marks", error); }
    }

    @PluginMethod
    public void refresh(PluginCall call) {
        try { call.resolve(AzanAlarms.refresh(getContext(), false)); }
        catch (Exception error) { call.reject("Could not confirm prayer alarms", error); }
    }
}
