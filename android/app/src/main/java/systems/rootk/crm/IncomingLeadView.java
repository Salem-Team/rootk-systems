package systems.rootk.crm;

import android.content.Context;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.regex.Pattern;

/** The caller card. One design for the overlay and the lock-screen activity. */
final class IncomingLeadView {

    private static final String SOFT = "#9BB6E0";
    private static final String TEXT = "#FFFFFF";
    private static final String GOLD_SOFT = "#E7C27A";
    private static final String GOLD = "#FFE3A3";

    /** Phones and ranges keep their left-to-right order inside Arabic. */
    private static final Pattern NUMBERS = Pattern.compile("\\+?\\d[\\d .,–-]*\\d");

    private IncomingLeadView() {}

    static LinearLayout build(
        Context context,
        IncomingLeadIndex.Card model,
        Runnable onOpen,
        Runnable onDismiss
    ) {
        LinearLayout card = column(context);
        card.setLayoutDirection(model.rtl ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);
        // The card follows the CRM language, which can differ from the phone's.
        card.setTextDirection(model.rtl ? View.TEXT_DIRECTION_RTL : View.TEXT_DIRECTION_LTR);
        int pad = dp(context, 16);
        card.setPadding(pad, dp(context, 14), pad, dp(context, 12));
        card.setBackground(round(context, "#0E1A33", 18));
        card.setElevation(dp(context, 10));
        card.setClickable(true);

        text(card, model.title, 12, SOFT, false, 1);
        text(card, model.name, 20, TEXT, true, 1);
        String contact = model.company.isEmpty() ? model.phone : model.phone + "  •  " + model.company;
        text(card, contact, 13, "#C5D0E6", false, 1);

        field(card, model.feedbackLabel, model.feedback, SOFT, TEXT, 15, 3);
        field(card, model.budgetLabel, model.budget, GOLD_SOFT, GOLD, 18, 1);
        field(card, model.requestLabel, model.request, SOFT, TEXT, 15, 2);
        field(card, model.industryLabel, model.industry, SOFT, TEXT, 15, 1);

        LinearLayout actions = new LinearLayout(context);
        actions.setGravity(Gravity.END);
        actions.setPadding(0, dp(context, 12), 0, 0);
        if (!model.leadId.isEmpty()) {
            actions.addView(button(context, model.openLabel, "#1A5BB8", onOpen));
        }
        actions.addView(button(context, model.dismissLabel, "#243656", onDismiss));
        card.addView(actions);
        return card;
    }

    private static void field(
        LinearLayout card,
        String label,
        String value,
        String labelColor,
        String valueColor,
        int size,
        int lines
    ) {
        // A card cached by an older web version has no feedback or industry.
        if (value.isEmpty()) return;
        LinearLayout row = column(card.getContext());
        row.setPadding(0, dp(card.getContext(), 8), 0, 0);
        text(row, label, 12, labelColor, false, 1);
        text(row, value, size, valueColor, true, lines);
        card.addView(row);
    }

    private static void text(
        LinearLayout parent,
        String value,
        int size,
        String color,
        boolean bold,
        int lines
    ) {
        if (value.isEmpty()) return;
        TextView view = new TextView(parent.getContext());
        view.setText(NUMBERS.matcher(value).replaceAll("\u2066$0\u2069"));
        view.setTextColor(Color.parseColor(color));
        view.setTextSize(TypedValue.COMPLEX_UNIT_SP, size);
        view.setTypeface(bold ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT);
        view.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START);
        view.setMaxLines(lines);
        view.setEllipsize(TextUtils.TruncateAt.END);
        parent.addView(view);
    }

    private static TextView button(Context context, String label, String color, Runnable onClick) {
        TextView button = new TextView(context);
        button.setText(label);
        button.setTextColor(Color.WHITE);
        button.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        button.setTypeface(Typeface.DEFAULT_BOLD);
        button.setGravity(Gravity.CENTER);
        button.setMinHeight(dp(context, 44));
        button.setPadding(dp(context, 16), 0, dp(context, 16), 0);
        button.setBackground(round(context, color, 12));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        params.setMarginStart(dp(context, 8));
        button.setLayoutParams(params);
        button.setOnClickListener((view) -> onClick.run());
        return button;
    }

    private static LinearLayout column(Context context) {
        LinearLayout layout = new LinearLayout(context);
        layout.setOrientation(LinearLayout.VERTICAL);
        return layout;
    }

    private static GradientDrawable round(Context context, String color, int radius) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(Color.parseColor(color));
        shape.setCornerRadius(dp(context, radius));
        return shape;
    }

    static int dp(Context context, int value) {
        return Math.round(value * context.getResources().getDisplayMetrics().density);
    }
}
