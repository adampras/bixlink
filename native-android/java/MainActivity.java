package com.bixlink.app;

import android.Manifest;
import android.app.AlertDialog;
import android.app.NotificationManager;
import android.app.PictureInPictureParams;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.Rational;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebView;
import android.widget.Toast;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

public class MainActivity extends BridgeActivity {
  private long lastBack = 0;
  /** True while a BIXTOK LIVE is open: leaving the app then shrinks it into a floating window instead of stopping it. */
  private boolean pipLive = false;

  /** Reached from the page as window.BixPip; it only switches the floating window on or off. */
  public class PipBridge {
    @JavascriptInterface public void setActive(final boolean on) { runOnUiThread(() -> pipSet(on)); }
    @JavascriptInterface public void enter() { runOnUiThread(() -> pipEnter()); }
  }

  private PictureInPictureParams pipParams() {
    PictureInPictureParams.Builder b = new PictureInPictureParams.Builder().setAspectRatio(new Rational(9, 16));
    if (Build.VERSION.SDK_INT >= 31) { b.setAutoEnterEnabled(pipLive); b.setSeamlessResizeEnabled(true); }
    return b.build();
  }

  void pipSet(boolean on) {
    pipLive = on;
    if (Build.VERSION.SDK_INT >= 26) { try { setPictureInPictureParams(pipParams()); } catch (Exception e) { /* phone without floating windows */ } }
  }

  void pipEnter() {
    if (Build.VERSION.SDK_INT < 26 || !pipLive) return;
    try { if (!isInPictureInPictureMode()) enterPictureInPictureMode(pipParams()); } catch (Exception e) { /* floating windows switched off for this app */ }
  }

  /** Home / recent-apps on Android 8–11; Android 12+ shrinks by itself through setAutoEnterEnabled. */
  @Override protected void onUserLeaveHint() { super.onUserLeaveHint(); if (Build.VERSION.SDK_INT < 31) pipEnter(); }

  @Override public void onPictureInPictureModeChanged(boolean in, Configuration c) {
    super.onPictureInPictureModeChanged(in, c);
    final String js = "window.dispatchEvent(new CustomEvent('bixpip',{detail:" + (in ? "true" : "false") + "}))";
    getBridge().getWebView().post(() -> getBridge().getWebView().evaluateJavascript(js, null));
  }

  @Override public void onBackPressed() {
    WebView w = getBridge().getWebView();
    String u = w.getUrl() == null ? "" : w.getUrl();
    String path = u.replaceFirst("^https?://[^/]+", "").split("[?#]")[0];
    boolean home = path.isEmpty() || path.equals("/");
    if (w.canGoBack()) { w.goBack(); return; }
    if (!home) { w.loadUrl("https://bixlink.com/"); return; }
    long now = System.currentTimeMillis();
    if (now - lastBack < 2000) { finish(); return; }
    lastBack = now;
    Toast.makeText(this, "Tekan sekali lagi untuk keluar dari BIXLINK", Toast.LENGTH_SHORT).show();
  }

  @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); bixCall(i); }

  /** A tap on Jawab/Tolak (call screen or notification): stop the ringing and let the web call screen act. */
  void bixCall(Intent i) {
    String id = i == null ? null : i.getStringExtra("bixcallId");
    if (id == null) return;
    String act = i.getStringExtra("bixcallAct");
    i.removeExtra("bixcallId");
    BixCallService.done(this, id);
    String q = "answer".equals(act) || "decline".equals(act) ? "?bixcall=" + act + "&id=" + id : "";
    getBridge().getWebView().post(() -> getBridge().getWebView().loadUrl("https://bixlink.com/call" + q));
  }

  @Override public void onCreate(Bundle b) {
    super.onCreate(b);
    // Incoming BIX CALL: light up the screen and draw the answer/decline card over the lock screen.
    if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true); }
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    bixCall(getIntent());
    requestPermissions(new String[]{ Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO }, 7);
    getBridge().getWebView().setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
      @Override public void onPermissionRequest(final PermissionRequest r) { runOnUiThread(() -> r.grant(r.getResources())); }
    });
    getBridge().getWebView().addJavascriptInterface(new PipBridge(), "BixPip");
    askCallAccess();
  }

  /** Asks once for the two phone settings that let a call ring on a locked or sleeping phone. */
  private void askCallAccess() {
    final SharedPreferences p = getSharedPreferences(BixCallService.PREF, MODE_PRIVATE);
    final Uri pkg = Uri.parse("package:" + getPackageName());
    if (Build.VERSION.SDK_INT >= 34 && !p.getBoolean("askedScreen", false)) {
      NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
      if (!nm.canUseFullScreenIntent()) {
        p.edit().putBoolean("askedScreen", true).apply();
        ask("Layar panggilan saat HP terkunci", "Izinkan BIXLINK menampilkan layar panggilan penuh agar panggilan BIX CALL terlihat dan berdering saat HP terkunci.",
          new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, pkg));
        return;
      }
    }
    if (!p.getBoolean("askedBattery", false)) {
      PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
      if (pm != null && !pm.isIgnoringBatteryOptimizations(getPackageName())) {
        p.edit().putBoolean("askedBattery", true).apply();
        ask("Panggilan tetap masuk", "Izinkan BIXLINK berjalan tanpa pembatasan baterai agar panggilan dan pesan tetap masuk saat aplikasi ditutup.",
          new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, pkg));
      }
    }
  }

  private void ask(String title, String text, final Intent go) {
    try {
      new AlertDialog.Builder(this).setTitle(title).setMessage(text)
        .setPositiveButton("Izinkan", (d, w) -> { try { startActivity(go); } catch (Exception e) { /* setting page missing on this phone */ } })
        .setNegativeButton("Nanti", null).show();
    } catch (Exception e) { /* activity closing */ }
  }
}
