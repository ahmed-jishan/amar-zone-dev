package com.selfsync.app;

import java.time.Instant;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.TimeZone;

public final class AzanScheduleTest {
    private static long at(String value) { return Instant.parse(value).toEpochMilli(); }

    private static void check(boolean value, String message) {
        if (!value) throw new AssertionError(message);
    }

    public static void main(String[] args) {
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
        System.out.println("PASS: native Azan plan rollover, duplicate protection, timing and quiet hours");
    }
}
