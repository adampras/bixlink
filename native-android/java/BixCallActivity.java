package com.bixlink.app;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.view.animation.AlphaAnimation;
import android.view.animation.Animation;
import android.view.animation.AnimationSet;
import android.view.animation.ScaleAnimation;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.core.content.ContextCompat;

/**
 * Native incoming-call screen drawn over the lock screen. It is plain Android views (no web page),
 * so it appears the moment the call arrives; Jawab/Tolak then hand the call to the app.
 */
public class BixCallActivity extends Activity {
  private static final int GOLD = 0xFFFFD700;
  private String id;
  private final Handler h = new Handler(Looper.getMainLooper());
  private final Runnable expire = this::finish;
  private BroadcastReceiver ended;

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true); }
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    getWindow().setStatusBarColor(0xFF040507);
    getWindow().setNavigationBarColor(0xFF040507);
    ended = new BroadcastReceiver() {
      @Override public void onReceive(Context c, Intent i) { if (id != null && id.equals(i.getStringExtra("bixcallId"))) finish(); }
    };
    ContextCompat.registerReceiver(this, ended, new IntentFilter(BixCallService.END), ContextCompat.RECEIVER_NOT_EXPORTED);
    show(getIntent());
  }

  @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); show(i); }

  private void show(Intent i) {
    id = i == null ? null : i.getStringExtra("bixcallId");
    if (id == null || id.equals(getSharedPreferences(BixCallService.PREF, MODE_PRIVATE).getString("done", ""))) { finish(); return; }
    long left = i.getLongExtra("bixcallUntil", 0) - System.currentTimeMillis();
    if (left <= 0) { finish(); return; }
    h.removeCallbacks(expire);
    h.postDelayed(expire, Math.min(left, 75000));
    String title = i.getStringExtra("bixcallTitle");
    String who = title == null ? "Member" : title.replace("BIX CALL · ", "");
    boolean video = i.getBooleanExtra("bixcallVideo", false);

    LinearLayout root = new LinearLayout(this);
    root.setOrientation(LinearLayout.VERTICAL);
    root.setGravity(Gravity.CENTER_HORIZONTAL);
    root.setPadding(dp(28), dp(72), dp(28), dp(56));
    root.setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, new int[]{0xFF12081F, 0xFF040507, 0xFF040507}));

    root.addView(label("B I X   C A L L", 13, GOLD, true));
    root.addView(label(video ? "Panggilan video masuk" : "Panggilan suara masuk", 15, 0xFFCBD5E1, false), top(10));

    // Fox mark inside a gold ring with a slow pulse behind it.
    FrameLayout mark = new FrameLayout(this);
    View pulse = new View(this);
    pulse.setBackground(ring(0x00000000, 0x66FFD700, 2));
    mark.addView(pulse, new FrameLayout.LayoutParams(dp(150), dp(150), Gravity.CENTER));
    AnimationSet wave = new AnimationSet(true);
    wave.addAnimation(new ScaleAnimation(1f, 1.45f, 1f, 1.45f, Animation.RELATIVE_TO_SELF, 0.5f, Animation.RELATIVE_TO_SELF, 0.5f));
    wave.addAnimation(new AlphaAnimation(0.9f, 0f));
    wave.setDuration(1600);
    for (Animation a : wave.getAnimations()) { a.setRepeatCount(Animation.INFINITE); a.setRepeatMode(Animation.RESTART); }
    pulse.startAnimation(wave);
    ImageView fox = new ImageView(this);
    fox.setImageResource(getApplicationInfo().icon);
    fox.setScaleType(ImageView.ScaleType.CENTER_INSIDE);
    fox.setPadding(dp(22), dp(22), dp(22), dp(22));
    fox.setBackground(ring(0xFF000000, GOLD, 3));
    mark.addView(fox, new FrameLayout.LayoutParams(dp(150), dp(150), Gravity.CENTER));
    LinearLayout.LayoutParams ml = new LinearLayout.LayoutParams(dp(230), dp(230));
    ml.topMargin = dp(36);
    root.addView(mark, ml);

    TextView name = label(who, 26, Color.WHITE, true);
    name.setMaxLines(2);
    root.addView(name, top(20));
    root.addView(label("BIXLINK · panggilan terenkripsi", 12, 0xFF94A3B8, false), top(8));

    View gap = new View(this);
    root.addView(gap, new LinearLayout.LayoutParams(1, 0, 1f));

    LinearLayout row = new LinearLayout(this);
    row.setOrientation(LinearLayout.HORIZONTAL);
    row.setGravity(Gravity.CENTER);
    row.addView(key("✕", "Tolak", 0xFFE11D48, v -> act("decline")), new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
    row.addView(key(video ? "▶" : "✆", "Jawab", 0xFF16A34A, v -> act("answer")), new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
    root.addView(row, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
    setContentView(root);
  }

  /** Stops the ringing here and lets the app (which holds the member's session) answer or decline. */
  private void act(String a) {
    String call = id;
    if (call == null) { finish(); return; }
    BixCallService.done(this, call);
    startActivity(BixCallService.intent(this, call, a));
    finish();
  }

  private LinearLayout key(String glyph, String text, int color, View.OnClickListener on) {
    LinearLayout box = new LinearLayout(this);
    box.setOrientation(LinearLayout.VERTICAL);
    box.setGravity(Gravity.CENTER_HORIZONTAL);
    TextView dot = label(glyph, 30, Color.WHITE, true);
    dot.setGravity(Gravity.CENTER);
    dot.setBackground(ring(color, 0x55FFFFFF, 1));
    dot.setContentDescription(text);
    dot.setClickable(true);
    dot.setOnClickListener(on);
    box.addView(dot, new LinearLayout.LayoutParams(dp(76), dp(76)));
    box.addView(label(text, 14, 0xFFE2E8F0, false), top(10));
    return box;
  }

  private TextView label(String s, int sp, int color, boolean bold) {
    TextView t = new TextView(this);
    t.setText(s);
    t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
    t.setTextColor(color);
    t.setGravity(Gravity.CENTER);
    if (bold) t.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
    return t;
  }

  private GradientDrawable ring(int fill, int stroke, int width) {
    GradientDrawable g = new GradientDrawable();
    g.setShape(GradientDrawable.OVAL);
    g.setColor(fill);
    g.setStroke(dp(width), stroke);
    return g;
  }

  private LinearLayout.LayoutParams top(int margin) {
    LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
    p.topMargin = dp(margin);
    return p;
  }

  private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }

  @Override protected void onDestroy() {
    h.removeCallbacks(expire);
    try { unregisterReceiver(ended); } catch (Exception e) { /* not registered */ }
    super.onDestroy();
  }
}
