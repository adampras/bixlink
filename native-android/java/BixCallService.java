package com.bixlink.app;

import android.app.ActivityManager;
import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.service.notification.StatusBarNotification;
import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

/**
 * Incoming BIX CALL while the app is closed or the phone is locked.
 * The server sends calls to this APK as data-only messages, so this service (not the system tray)
 * decides what the member sees: a ringing call notification that opens BixCallActivity full screen.
 */
public class BixCallService extends com.capacitorjs.plugins.pushnotifications.MessagingService {
  static final String CH = "bixcall_ring_v2";
  static final String PREF = "bixcall";
  static final String END = "com.bixlink.app.BIXCALL_END";

  @Override public void onMessageReceived(RemoteMessage m) {
    Map<String, String> d = m.getData();
    String type = d.get("type");
    String id = d.get("callId");
    // Caller hung up before an answer: stop ringing and close the call screen.
    if ("call_end".equals(type) && id != null) { done(this, id); return; }
    if (!"call".equals(type) || id == null) { super.onMessageReceived(m); return; }
    long expires = 0;
    try { expires = Long.parseLong(d.get("expiresAt")); } catch (Exception e) { /* no expiry sent */ }
    long now = System.currentTimeMillis();
    if (expires > 0 && expires < now) return;
    // Already answered, declined or cancelled on this phone: a repeated ring alert must not ring again.
    if (id.equals(getSharedPreferences(PREF, MODE_PRIVATE).getString("done", ""))) return;
    // App open on screen: the in-app call screen shows Tolak/Angkat, so no banner and no second ringtone.
    ActivityManager.RunningAppProcessInfo st = new ActivityManager.RunningAppProcessInfo();
    ActivityManager.getMyMemoryState(st);
    KeyguardManager km = (KeyguardManager) getSystemService(KEYGUARD_SERVICE);
    if (st.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND && (km == null || !km.isKeyguardLocked())) return;
    NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
    String tag = "call-" + id;
    // The caller repeats the ring alert until this phone answers: keep the first one ringing.
    try {
      for (StatusBarNotification s : nm.getActiveNotifications()) if (tag.equals(s.getTag())) return;
    } catch (Exception e) { /* listing is optional */ }

    Uri tone = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
    if (Build.VERSION.SDK_INT >= 26) {
      NotificationChannel c = new NotificationChannel(CH, "BIX CALL panggilan masuk", NotificationManager.IMPORTANCE_HIGH);
      c.setSound(tone, new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
      c.enableVibration(true);
      c.setVibrationPattern(new long[]{0, 900, 700, 900, 700, 900});
      c.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
      c.setBypassDnd(true);
      nm.createNotificationChannel(c);
    }
    String title = d.get("title") == null ? "BIX CALL" : d.get("title");
    boolean video = "video".equals(d.get("kind"));
    String text = video ? "Panggilan video masuk" : "Panggilan suara masuk";
    long left = expires > 0 ? Math.max(5000, Math.min(75000, expires - now)) : 75000;

    Intent screen = new Intent(this, BixCallActivity.class)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NO_USER_ACTION)
      .putExtra("bixcallId", id).putExtra("bixcallTitle", title).putExtra("bixcallVideo", video).putExtra("bixcallUntil", now + left);
    PendingIntent show = PendingIntent.getActivity(this, id.hashCode() * 4 + 1, screen, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    PendingIntent decline = open(this, id, "decline", 2);
    PendingIntent answer = open(this, id, "answer", 3);

    // Light the screen even where the maker's battery saver delays the full-screen call screen.
    try {
      PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
      @SuppressWarnings("deprecation")
      PowerManager.WakeLock wl = pm.newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP, "bixlink:call");
      wl.acquire(10000);
    } catch (Exception e) { /* optional */ }

    int nid = id.hashCode();
    try {
      // Android's own incoming-call layout: green Answer and red Decline buttons.
      Person who = new Person.Builder().setName(title.replace("BIX CALL · ", "")).setImportant(true).build();
      Notification n = base(title, text, tone, left, show)
        .setStyle(NotificationCompat.CallStyle.forIncomingCall(who, decline, answer).setIsVideo(video)).build();
      n.flags |= Notification.FLAG_INSISTENT;
      nm.notify(tag, nid, n);
    } catch (Exception e) {
      Notification n = base(title, text, tone, left, show).addAction(0, "Tolak", decline).addAction(0, "Jawab", answer).build();
      n.flags |= Notification.FLAG_INSISTENT;
      nm.notify(tag, nid, n);
    }
  }

  private NotificationCompat.Builder base(String title, String text, Uri tone, long left, PendingIntent show) {
    return new NotificationCompat.Builder(this, CH)
      .setSmallIcon(getApplicationInfo().icon)
      .setContentTitle(title).setContentText(text)
      .setPriority(NotificationCompat.PRIORITY_MAX).setCategory(NotificationCompat.CATEGORY_CALL)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC).setOngoing(true).setAutoCancel(false)
      .setSound(tone).setVibrate(new long[]{0, 900, 700, 900}).setTimeoutAfter(left)
      .setColor(0xFFFFD700)
      .setContentIntent(show).setFullScreenIntent(show, true);
  }

  /** Opens the app on the call, answering or declining it there (the app holds the member's session). */
  static PendingIntent open(Context c, String id, String act, int req) {
    return PendingIntent.getActivity(c, id.hashCode() * 4 + req, intent(c, id, act), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
  }

  static Intent intent(Context c, String id, String act) {
    return new Intent(c, MainActivity.class).setAction("bixcall." + act)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
      .putExtra("bixcallId", id).putExtra("bixcallAct", act);
  }

  /** Stops the ringing for this call on this phone and closes the native call screen. */
  static void done(Context c, String id) {
    c.getSharedPreferences(PREF, MODE_PRIVATE).edit().putString("done", id).apply();
    ((NotificationManager) c.getSystemService(NOTIFICATION_SERVICE)).cancel("call-" + id, id.hashCode());
    c.sendBroadcast(new Intent(END).setPackage(c.getPackageName()).putExtra("bixcallId", id));
  }
}
