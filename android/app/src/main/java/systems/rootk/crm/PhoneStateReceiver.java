package systems.rootk.crm;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.telephony.TelephonyManager;

/**
 * Ringing number even when ROOTK is closed and the caller is a saved contact.
 * Call screening is the other source; IncomingCallBus keeps one card per call.
 */
public class PhoneStateReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        if (!TelephonyManager.ACTION_PHONE_STATE_CHANGED.equals(intent.getAction())) return;
        String state = intent.getStringExtra(TelephonyManager.EXTRA_STATE);
        if (TelephonyManager.EXTRA_STATE_RINGING.equals(state)) {
            IncomingCallBus.publishRinging(
                context,
                intent.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER)
            );
        } else if (TelephonyManager.EXTRA_STATE_OFFHOOK.equals(state)) {
            IncomingCallBus.publishOffhook(context);
        } else if (TelephonyManager.EXTRA_STATE_IDLE.equals(state)) {
            IncomingCallBus.publishIdle(context);
        }
    }
}
