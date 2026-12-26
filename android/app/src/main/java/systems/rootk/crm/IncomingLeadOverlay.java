package systems.rootk.crm;

import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.PixelFormat;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;

/**
 * Top card over the incoming-call screen on devices that still allow it.
 * Answer / decline stay reachable because the card does not cover the bottom.
 */
final class IncomingLeadOverlay {

    interface Listener {
        void onOpen(String leadId);
        void onDismiss();
    }

    private static final Handler HANDLER = new Handler(Looper.getMainLooper());
    private static final Runnable DETACH = IncomingLeadOverlay::detachView;
    private static final long AFTER_CALL_MS = 15_000L;

    private static Listener listener;
    private static View cardView;
    private static WindowManager windowManager;
    private static Context appContext;

    private IncomingLeadOverlay() {}

    static void setListener(Listener next) {
        listener = next;
    }

    static boolean canDraw(Context context) {
        return context != null && Settings.canDrawOverlays(context);
    }

    static boolean show(Context context, IncomingLeadIndex.Card model) {
        if (context == null || model == null || !canDraw(context)) return false;
        Context app = context.getApplicationContext();
        if (Looper.myLooper() == Looper.getMainLooper()) {
            showOnMain(app, model);
            return cardView != null;
        }
        HANDLER.post(() -> showOnMain(app, model));
        return true;
    }

    static void hide(Context context) {
        if (context != null && appContext == null) {
            appContext = context.getApplicationContext();
        }
        HANDLER.post(DETACH);
    }

    /** Readable for a moment after the call, then out of the way. */
    static void hideSoon() {
        HANDLER.postDelayed(DETACH, AFTER_CALL_MS);
    }

    private static void showOnMain(Context context, IncomingLeadIndex.Card model) {
        detachView();
        appContext = context.getApplicationContext();
        windowManager = (WindowManager) appContext.getSystemService(Context.WINDOW_SERVICE);
        if (windowManager == null) return;

        View card = IncomingLeadView.build(
            appContext,
            model,
            () -> {
                detachView();
                Listener current = listener;
                if (current != null) current.onOpen(model.leadId);
                else launchApp(appContext, model.leadId, model.phone);
            },
            () -> {
                detachView();
                Listener current = listener;
                if (current != null) current.onDismiss();
            }
        );
        int screen = appContext.getResources().getDisplayMetrics().widthPixels;
        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
            Math.max(screen - IncomingLeadView.dp(appContext, 24), IncomingLeadView.dp(appContext, 280)),
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                | legacyShowWhenLocked(),
            PixelFormat.TRANSLUCENT
        );
        params.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
        params.y = topOffset(appContext);
        try {
            windowManager.addView(card, params);
            cardView = card;
        } catch (Exception ignored) {
            cardView = null;
        }
    }

    /**
     * Unlocked, Android shows a call bar with answer / decline at the top: sit under it.
     * Locked, those buttons are at the bottom of a full screen: stay at the top.
     */
    private static int topOffset(Context context) {
        KeyguardManager keyguard = context.getSystemService(KeyguardManager.class);
        if (keyguard != null && keyguard.isKeyguardLocked()) return IncomingLeadView.dp(context, 36);
        return Math.round(context.getResources().getDisplayMetrics().heightPixels * 0.24f);
    }

    private static void detachView() {
        HANDLER.removeCallbacks(DETACH);
        if (cardView == null) return;
        try {
            WindowManager wm = windowManager;
            if (wm == null && appContext != null) {
                wm = (WindowManager) appContext.getSystemService(Context.WINDOW_SERVICE);
            }
            if (wm != null) wm.removeView(cardView);
        } catch (Exception ignored) {
            /* already detached */
        }
        cardView = null;
    }

    private static void launchApp(Context context, String leadId, String number) {
        Context app = context.getApplicationContext();
        Intent launch = app.getPackageManager().getLaunchIntentForPackage(app.getPackageName());
        if (launch == null) launch = new Intent(app, MainActivity.class);
        launch.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
        );
        launch.putExtra(IncomingCallNotifier.EXTRA_LEAD, leadId == null ? "" : leadId);
        launch.putExtra(IncomingCallNotifier.EXTRA_NUMBER, number == null ? "" : number);
        try {
            app.startActivity(launch);
        } catch (RuntimeException ignored) {
            /* activity start blocked until the user returns */
        }
    }

    @SuppressWarnings("deprecation")
    private static int legacyShowWhenLocked() {
        return WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
            | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON;
    }

    @SuppressWarnings("deprecation")
    private static int overlayType() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY;
        }
        return WindowManager.LayoutParams.TYPE_PHONE;
    }
}
