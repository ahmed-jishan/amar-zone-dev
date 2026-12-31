package com.selfsync.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.app.NotificationManager;
import android.media.AudioManager;
import java.time.Instant;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.TimeZone;
import org.junit.Test;

public class AzanScheduleTest {
    private static long at(String value) { return Instant.parse(value).toEpochMilli(); }

    private static void check(boolean value, String message) {
        assertTrue(message, value);
    }

    @Test public void onlyAPrayersOwnAlertCanBeMarked() {
        assertTrue(AzanSchedule.markable("prayer:2026-12-30:fajr:azan"));
        for (String id : new String[] { null, "", "prayer:2026-12-30:fajr:reminder", "prayer:2026-12-30:witr:azan", "x:prayer:2026-12-30:fajr:azan" }) {
            assertTrue(!AzanSchedule.markable(id));
        }
    }

    @Test public void azanStartsAloudOnlyWhenThePhoneMaySound() {
        int normal = AudioManager.RINGER_MODE_NORMAL, all = NotificationManager.INTERRUPTION_FILTER_ALL,
                high = NotificationManager.IMPORTANCE_HIGH, idle = AudioManager.MODE_NORMAL;
        assertTrue(AzanSound.mayStartAloud(normal, all, high, idle));
        assertTrue(!AzanSound.mayStartAloud(AudioManager.RINGER_MODE_VIBRATE, all, high, idle));
        assertTrue(!AzanSound.mayStartAloud(AudioManager.RINGER_MODE_SILENT, all, high, idle));
        assertTrue(!AzanSound.mayStartAloud(normal, NotificationManager.INTERRUPTION_FILTER_PRIORITY, high, idle));
        assertTrue(!AzanSound.mayStartAloud(normal, all, NotificationManager.IMPORTANCE_LOW, idle));
        assertTrue(!AzanSound.mayStartAloud(normal, all, high, AudioManager.MODE_IN_CALL));
    }

    @Test public void showsTwelveHourTimes() {
        assertEquals("12:05 AM", AzanSchedule.clock12("00:05"));
        assertEquals("5:52 AM", AzanSchedule.clock12("05:52"));
        assertEquals("12:00 PM", AzanSchedule.clock12("12:00"));
        assertEquals("5:21 PM", AzanSchedule.clock12("17:21"));
    }

    @Test public void rollsOverOnceAndHonoursQuietHours() {
        TimeZone zone = TimeZone.getTimeZone("Asia/Dhaka");
        AzanSchedule.Event first = new AzanSchedule.Event("prayer:2026-12-09:fajr:azan",
                at("2026-12-08T23:52:00Z"), "azan", "Fajr", "05:52");
        AzanSchedule.Event second = new AzanSchedule.Event("prayer:2026-12-10:fajr:azan",
                at("2026-12-09T23:53:00Z"), "azan", "Fajr", "05:53");
        AzanSchedule.Coverage coverage = new AzanSchedule.Coverage("2026-12-09", "2027-12-09", "Asia/Dhaka", "en");
        AzanSchedule plan = new AzanSchedule(coverage, Arrays.asList(first, second), "22:00", "05:00");
        Map<String, String> consumed = new HashMap<>();
        check(plan.next(first.time - 1, zone, consumed, Collections.emptySet(), 1).get(0) == first, "Initial window");
        consumed.put(first.slot, first.date);
        check(plan.next(first.time + 1000, zone, consumed, Collections.emptySet(), 1).get(0) == second, "Reloading the saved plan arms tomorrow");
        check(plan.next(first.time - 1000, zone, consumed, Collections.emptySet(), 1).get(0) == second, "Clock rollback cannot replay today's Azan");
        check(plan.match(second.id, first.time) == null, "Stale intent cannot deliver a different event instant");
        check(!plan.canDeliver(first, first.time + 60000, zone), "Do not play missed alarms later");
        check(plan.canDeliver(second, second.time + 1000, zone), "Tomorrow's on-time Azan is eligible");
        check(plan.quiet(at("2026-12-09T21:00:00Z"), zone), "Quiet hours span midnight");
        check(plan.next(first.time, zone, consumed, Collections.singleton("azan"), 8).isEmpty(), "A muted channel is not armed");
    }
}
