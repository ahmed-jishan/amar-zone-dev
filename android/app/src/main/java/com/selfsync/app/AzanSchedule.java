package com.selfsync.app;

import java.text.ParsePosition;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class AzanSchedule {
    static final int DAYS = 366, WINDOW = 8, MAX_EVENTS = (DAYS + 1) * 10, MAX_LEGACY_EVENTS = 80;
    static final long DAY = 86_400_000L, LATE = 60_000L;
    private static final Pattern DATE = Pattern.compile("[0-9]{4}-[0-9]{2}-[0-9]{2}");
    private static final Pattern CLOCK = Pattern.compile("(?:[01][0-9]|2[0-3]):[0-5][0-9]");
    private static final Pattern EVENT_ID = Pattern.compile("prayer:(" + DATE + "):(fajr|dhuhr|asr|maghrib|isha):(azan|reminder)");
    private static final Pattern ZONE = Pattern.compile("[A-Za-z][A-Za-z0-9_+/-]{0,79}|[+-](?:[01][0-9]|2[0-3]):[0-5][0-9]");

    static final class Coverage {
        final String from, through, timezone, language;
        final long first, last;

        Coverage(String from, String through, String timezone, String language) {
            first = date(from);
            last = date(through);
            // The zone was validated by the calculator. Native uses the supplied instants, never
            // a fallback zone from a potentially older Android timezone database.
            if (last < first || last - first >= DAYS * DAY || !ZONE.matcher(timezone).matches()
                    || !("en".equals(language) || "bn".equals(language))) throw new IllegalArgumentException("Invalid prayer coverage");
            this.from = from;
            this.through = through;
            this.timezone = timezone;
            this.language = language;
        }

        void validateNew(long now) {
            if (Math.abs(first - now) >= 2 * DAY) throw new IllegalArgumentException("Prayer coverage does not start today");
        }
    }

    static final class Event {
        final String id, date, slot, kind, label, timeString;
        final long time;

        Event(String id, long time, String kind, String label, String timeString) {
            Matcher match = EVENT_ID.matcher(id);
            if (!match.matches() || !kind.equals(match.group(3)) || time <= 0 || time % LATE != 0
                    || label.length() > 48 || label.trim().isEmpty() || !CLOCK.matcher(timeString).matches()) {
                throw new IllegalArgumentException("Invalid prayer event");
            }
            for (int i = 0; i < label.length(); i++) {
                if (Character.isISOControl(label.charAt(i))) throw new IllegalArgumentException("Invalid prayer name");
            }
            this.id = id;
            this.date = match.group(1);
            this.slot = match.group(2) + ":" + kind;
            this.time = time;
            this.kind = kind;
            this.label = label;
            this.timeString = timeString;
        }

        boolean consumed(Map<String, ?> history) {
            Object previous = history.get(slot);
            // Each prayer/kind can alert once per prayer date, even after a wall-clock rollback.
            return previous instanceof String && date.compareTo((String) previous) <= 0;
        }
    }

    final Coverage coverage;
    final List<Event> events;
    private final Map<String, Event> byId = new HashMap<>();
    private final int quietStart, quietEnd;

    AzanSchedule(Coverage coverage, List<Event> events, String start, String end) {
        if (events.size() > (coverage == null ? MAX_LEGACY_EVENTS : MAX_EVENTS)
                || (start == null) != (end == null)) throw new IllegalArgumentException("Invalid prayer plan");
        this.coverage = coverage;
        this.events = Collections.unmodifiableList(new ArrayList<>(events));
        quietStart = start == null ? -1 : minute(start);
        quietEnd = end == null ? -1 : minute(end);
        Map<String, Long> days = new HashMap<>();
        long previousTime = 0;
        for (Event event : this.events) {
            Long day = days.get(event.date);
            if (day == null) {
                day = date(event.date);
                days.put(event.date, day);
            }
            if (event.time < previousTime || byId.put(event.id, event) != null || Math.abs(event.time - day) >= 2 * DAY
                    || (coverage != null && (day < coverage.first - DAY || day > coverage.last))) {
                throw new IllegalArgumentException("Inconsistent prayer event");
            }
            String other = event.id.substring(0, event.id.length() - event.kind.length()) + ("azan".equals(event.kind) ? "reminder" : "azan");
            Event samePrayer = byId.get(other);
            if (samePrayer != null && samePrayer.time == event.time) throw new IllegalArgumentException("Duplicate prayer instant");
            previousTime = event.time;
        }
    }

    Event match(String id, long time) {
        Event event = byId.get(id);
        return event != null && event.time == time ? event : null;
    }

    boolean quiet(long time, TimeZone deviceZone) {
        if (quietStart == -1) return false;
        int wall = (int) (((time + deviceZone.getOffset(time)) % DAY + DAY) % DAY / 60_000L);
        return quietStart < quietEnd ? wall >= quietStart && wall < quietEnd : wall >= quietStart || wall < quietEnd;
    }

    boolean canDeliver(Event event, long now, TimeZone deviceZone) {
        return now >= event.time && now - event.time < LATE && !quiet(event.time, deviceZone) && !quiet(now, deviceZone);
    }

    List<Event> next(long now, TimeZone deviceZone, Map<String, ?> history, Set<String> blocked, int limit) {
        List<Event> next = new ArrayList<>();
        for (Event event : events) {
            if (next.size() >= limit) break;
            if (event.time > now && !event.consumed(history) && !blocked.contains(event.kind) && !quiet(event.time, deviceZone)) next.add(event);
        }
        return next;
    }

    /** Only a prayer's own alert can be answered with "Prayed"; a reminder comes before it starts. */
    static boolean markable(String id) {
        return id != null && EVENT_ID.matcher(id).matches() && id.endsWith(":azan");
    }

    static String clock12(String time) {
        int hour = Integer.parseInt(time.substring(0, 2));
        return (hour % 12 == 0 ? 12 : hour % 12) + time.substring(2) + (hour < 12 ? " AM" : " PM");
    }

    private static long date(String value) {
        if (!DATE.matcher(value).matches()) throw new IllegalArgumentException("Invalid prayer date");
        SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        format.setTimeZone(TimeZone.getTimeZone("UTC"));
        format.setLenient(false);
        java.util.Date day = format.parse(value, new ParsePosition(0));
        if (day == null) throw new IllegalArgumentException("Invalid prayer date");
        return day.getTime();
    }

    private static int minute(String clock) {
        if (!CLOCK.matcher(clock).matches()) throw new IllegalArgumentException("Invalid quiet hours");
        return Integer.parseInt(clock.substring(0, 2)) * 60 + Integer.parseInt(clock.substring(3));
    }
}
