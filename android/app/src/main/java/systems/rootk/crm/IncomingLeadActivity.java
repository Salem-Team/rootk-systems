package systems.rootk.crm;

import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.Window;
import android.view.WindowManager;
import androidx.appcompat.app.AppCompatActivity;
import java.lang.ref.WeakReference;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Compact card above the ringing screen. Touches outside the card pass through
 * so the system answer and decline buttons stay usable.
 */
public class IncomingLeadActivity extends AppCompatActivity {

    private static final String EXTRA_CARD = "card";

    private static WeakReference<IncomingLeadActivity> open;

    static Intent intent(Context context, IncomingLeadIndex.Card card) {
        Intent launch = new Intent(context, IncomingLeadActivity.class);
        launch.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_NO_ANIMATION
        );
        launch.putExtra(EXTRA_CARD, card.toJson());
        return launch;
    }

    static boolean present(Context context, IncomingLeadIndex.Card card) {
        if (context == null || card == null || card.leadId == null || card.leadId.isEmpty()) {
            return false;
        }
        try {
            context.startActivity(intent(context, card));
            return true;
        } catch (RuntimeException ignored) {
            return false;
        }
    }

    static void close() {
        IncomingLeadActivity current = open == null ? null : open.get();
        if (current != null) current.finish();
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        open = new WeakReference<>(this);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        }
        Window window = getWindow();
        window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        window.addFlags(
            WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
        );
        bind(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        bind(intent);
    }

    @Override
    protected void onDestroy() {
        if (open != null && open.get() == this) open = null;
        super.onDestroy();
    }

    private void bind(Intent intent) {
        if (intent == null) {
            finish();
            return;
        }
        String json = intent.getStringExtra(EXTRA_CARD);
        IncomingLeadIndex.Card card;
        try {
            card = IncomingLeadIndex.Card.fromJson(new JSONObject(json == null ? "{}" : json));
        } catch (JSONException broken) {
            finish();
            return;
        }
        if (card.name.isEmpty() && card.leadId.isEmpty()) {
            finish();
            return;
        }
        setContentView(IncomingLeadView.build(this, card, () -> openLead(card), this::finish));
        WindowManager.LayoutParams lp = getWindow().getAttributes();
        int screen = getResources().getDisplayMetrics().widthPixels;
        lp.width = screen - IncomingLeadView.dp(this, 24);
        lp.height = WindowManager.LayoutParams.WRAP_CONTENT;
        lp.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
        lp.y = IncomingLeadView.dp(this, 36);
        lp.dimAmount = 0f;
        getWindow().setAttributes(lp);
    }

    private void openLead(IncomingLeadIndex.Card model) {
        Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (launch == null) launch = new Intent(this, MainActivity.class);
        launch.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
        );
        launch.putExtra(IncomingCallNotifier.EXTRA_LEAD, model.leadId);
        launch.putExtra(IncomingCallNotifier.EXTRA_NUMBER, model.phone);
        startActivity(launch);
        finish();
    }
}
