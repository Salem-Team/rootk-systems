package systems.rootk.crm;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONException;
import org.json.JSONObject;

/** Phone → lead snapshot so a ringing call can show the client without the WebView. */
final class IncomingLeadIndex {

    static final class Card {
        String leadId = "";
        String title = "";
        String name = "";
        String phone = "";
        String company = "";
        String requestLabel = "";
        String request = "";
        String budgetLabel = "";
        String budget = "";
        String industryLabel = "";
        String industry = "";
        String feedbackLabel = "";
        String feedback = "";
        String openLabel = "";
        String dismissLabel = "";
        boolean rtl = true;

        String notificationBody() {
            StringBuilder body = new StringBuilder();
            line(body, feedbackLabel, feedback);
            line(body, budgetLabel, budget);
            line(body, requestLabel, request);
            line(body, industryLabel, industry);
            return body.toString();
        }

        private static void line(StringBuilder body, String label, String value) {
            if (value.isEmpty()) return;
            if (body.length() > 0) body.append('\n');
            if (!label.isEmpty()) body.append(label).append(": ");
            body.append(value);
        }

        static Card fromJson(JSONObject json) {
            Card card = new Card();
            card.leadId = json.optString("leadId", "");
            card.title = json.optString("title", "");
            card.name = json.optString("name", "");
            card.phone = json.optString("phone", "");
            card.company = json.optString("company", "");
            card.requestLabel = json.optString("requestLabel", "");
            card.request = json.optString("request", "");
            card.budgetLabel = json.optString("budgetLabel", "");
            card.budget = json.optString("budget", "");
            card.industryLabel = json.optString("industryLabel", "");
            card.industry = json.optString("industry", "");
            card.feedbackLabel = json.optString("feedbackLabel", "");
            card.feedback = json.optString("feedback", "");
            card.openLabel = json.optString("openLabel", "");
            card.dismissLabel = json.optString("dismissLabel", "");
            card.rtl = json.optBoolean("rtl", true);
            return card;
        }

        String toJson() {
            try {
                return new JSONObject()
                    .put("leadId", leadId)
                    .put("title", title)
                    .put("name", name)
                    .put("phone", phone)
                    .put("company", company)
                    .put("requestLabel", requestLabel)
                    .put("request", request)
                    .put("budgetLabel", budgetLabel)
                    .put("budget", budget)
                    .put("industryLabel", industryLabel)
                    .put("industry", industry)
                    .put("feedbackLabel", feedbackLabel)
                    .put("feedback", feedback)
                    .put("openLabel", openLabel)
                    .put("dismissLabel", dismissLabel)
                    .put("rtl", rtl)
                    .toString();
            } catch (JSONException impossible) {
                return "{}";
            }
        }
    }

    private static final String PREFS = "rootk_incoming_leads";
    private static final String KEY = "index";

    private IncomingLeadIndex() {}

    static void save(Context context, String json) {
        if (context == null) return;
        SharedPreferences prefs = context.getApplicationContext()
            .getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY, json == null ? "" : json).apply();
    }

    static Card match(Context context, String rawNumber) {
        if (context == null) return null;
        String json = context.getApplicationContext()
            .getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY, "");
        return matchStored(json, rawNumber);
    }

    /** Longest key first. Last-9 lines up 010… with +20 / 0020. */
    static List<String> phoneKeys(String raw) {
        String digits = digitsOnly(raw);
        ArrayList<String> keys = new ArrayList<>();
        if (digits.length() < 7) return keys;
        if (digits.length() >= 10) addKey(keys, digits.substring(digits.length() - 10));
        if (digits.length() >= 9) addKey(keys, digits.substring(digits.length() - 9));
        if (digits.length() < 9) addKey(keys, digits);
        return keys;
    }

    static Card matchStored(String json, String rawNumber) {
        if (json == null || json.isEmpty() || phoneKeys(rawNumber).isEmpty()) return null;
        try {
            JSONObject root = new JSONObject(json);
            JSONObject byTail = root.optJSONObject("byTail");
            if (byTail == null) return null;
            JSONObject row = null;
            for (String key : phoneKeys(rawNumber)) {
                row = byTail.optJSONObject(key);
                if (row != null) break;
            }
            if (row == null) return null;
            return cardFrom(root, row, rawNumber);
        } catch (Exception ignored) {
            return null;
        }
    }

    private static Card cardFrom(JSONObject root, JSONObject row, String rawNumber) {
        JSONObject labels = root.optJSONObject("labels");
        Card card = new Card();
        card.leadId = row.optString("id", "");
        card.name = row.optString("name", "");
        card.phone = row.optString("phone", rawNumber == null ? "" : rawNumber);
        card.company = row.optString("company", "");
        card.request = row.optString("request", "");
        card.budget = row.optString("budget", "");
        card.industry = row.optString("industry", "");
        card.feedback = row.optString("feedback", "");
        card.rtl = root.optBoolean("rtl", true);
        if (labels != null) {
            card.title = labels.optString("title", "");
            card.requestLabel = labels.optString("request", "");
            card.budgetLabel = labels.optString("budget", "");
            card.industryLabel = labels.optString("industry", "");
            card.feedbackLabel = labels.optString("feedback", "");
            card.openLabel = labels.optString("open", "");
            card.dismissLabel = labels.optString("hide", "");
            String empty = labels.optString("empty", "");
            if (card.request.isEmpty()) card.request = empty;
            if (card.budget.isEmpty()) card.budget = empty;
        }
        return card;
    }

    private static void addKey(List<String> keys, String key) {
        if (key.length() >= 7 && !keys.contains(key)) keys.add(key);
    }

    private static String digitsOnly(String raw) {
        if (raw == null || raw.isEmpty()) return "";
        StringBuilder sb = new StringBuilder(raw.length());
        for (int i = 0; i < raw.length(); i++) {
            char c = raw.charAt(i);
            if (c >= '0' && c <= '9') sb.append(c);
        }
        return sb.toString();
    }
}
