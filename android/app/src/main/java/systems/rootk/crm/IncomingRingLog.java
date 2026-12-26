package systems.rootk.crm;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.Set;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Rings from known clients, kept on the phone until ROOTK has saved them.
 * Stored on disk because the app may be closed during the call.
 */
final class IncomingRingLog {

    private static final String PREFS = "rootk_incoming_rings";
    private static final String KEY = "rings";
    private static final String BUSY = "line_busy";
    private static final int MAX = 200;
    private static final long SAME_CALL_MS = 60_000L;
    private static final long SETTLED_MS = 180_000L;

    private IncomingRingLog() {}

    static synchronized void ring(Context context, String leadId, String phone) {
        if (leadId == null || leadId.isEmpty()) return;
        JSONArray rings = read(context);
        long now = System.currentTimeMillis();
        JSONObject last = rings.optJSONObject(rings.length() - 1);
        // Call screening and phone state both report the same call.
        if (
            last != null
                && leadId.equals(last.optString("leadId"))
                && !last.optBoolean("ended")
                && now - last.optLong("at") < SAME_CALL_MS
        ) return;
        try {
            rings.put(
                new JSONObject()
                    .put("id", "ring-" + UUID.randomUUID())
                    .put("leadId", leadId)
                    .put("phone", phone)
                    .put("at", now)
                    // Already on another call: "off hook" says nothing about this one.
                    .put("busy", prefs(context).getBoolean(BUSY, false))
            );
        } catch (JSONException impossible) {
            return;
        }
        while (rings.length() > MAX) rings.remove(0);
        write(context, rings);
    }

    static synchronized void offhook(Context context) {
        prefs(context).edit().putBoolean(BUSY, true).apply();
        mark(context, "answered");
    }

    static synchronized void idle(Context context) {
        prefs(context).edit().putBoolean(BUSY, false).apply();
        mark(context, "ended");
    }

    /** Rings whose outcome is known, or old enough that it never will be. */
    static synchronized JSONArray settled(Context context) {
        JSONArray out = new JSONArray();
        JSONArray rings = read(context);
        long now = System.currentTimeMillis();
        for (int i = 0; i < rings.length(); i++) {
            JSONObject ring = rings.optJSONObject(i);
            if (ring == null) continue;
            boolean answered = ring.optBoolean("answered");
            boolean ended = ring.optBoolean("ended");
            if (!answered && !ended && now - ring.optLong("at") < SETTLED_MS) continue;
            String status = answered ? "answered" : ended ? "missed" : "unknown";
            if (ring.optBoolean("busy")) status = "unknown";
            try {
                out.put(
                    new JSONObject()
                        .put("id", ring.optString("id"))
                        .put("leadId", ring.optString("leadId"))
                        .put("phone", ring.optString("phone"))
                        .put("at", ring.optLong("at"))
                        .put("status", status)
                );
            } catch (JSONException impossible) {
                /* plain values */
            }
        }
        return out;
    }

    static synchronized void remove(Context context, Set<String> ids) {
        JSONArray kept = new JSONArray();
        JSONArray rings = read(context);
        for (int i = 0; i < rings.length(); i++) {
            JSONObject ring = rings.optJSONObject(i);
            if (ring != null && !ids.contains(ring.optString("id"))) kept.put(ring);
        }
        write(context, kept);
    }

    /** Signed out: the next person on this phone must not inherit these rings. */
    static synchronized void clear(Context context) {
        prefs(context).edit().remove(KEY).apply();
    }

    private static void mark(Context context, String flag) {
        JSONArray rings = read(context);
        JSONObject last = rings.optJSONObject(rings.length() - 1);
        if (last == null || last.optBoolean("ended") || last.optBoolean(flag)) return;
        try {
            last.put(flag, true);
        } catch (JSONException impossible) {
            return;
        }
        write(context, rings);
    }

    private static JSONArray read(Context context) {
        try {
            return new JSONArray(prefs(context).getString(KEY, "[]"));
        } catch (JSONException broken) {
            return new JSONArray();
        }
    }

    private static void write(Context context, JSONArray rings) {
        prefs(context).edit().putString(KEY, rings.toString()).apply();
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
