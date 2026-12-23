package io.github.ab40d.se7enx;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.List;

/**
 * Thin client for a SE7ENX Hub: it shows the hub's own web interface, so there is exactly one
 * implementation and one API. No data is stored besides the hub address and the web session.
 */
public class MainActivity extends Activity {
    private static final String KEY = "hubUrl";
    private SharedPreferences prefs;
    private WebView web;
    private PermissionRequest pending;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        prefs = getSharedPreferences("se7enx", MODE_PRIVATE);
        String url = prefs.getString(KEY, null);
        if (url == null) showConnect(null);
        else showHub(url);
    }

    private void showConnect(String error) {
        web = null;
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_VERTICAL);
        int pad = (int) (24 * getResources().getDisplayMetrics().density);
        box.setPadding(pad, pad, pad, pad);

        TextView title = new TextView(this);
        title.setText(R.string.connect_title);
        title.setTextSize(22);
        final EditText input = new EditText(this);
        input.setHint(R.string.connect_hint);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setTextDirection(View.TEXT_DIRECTION_LTR);
        input.setText(prefs.getString(KEY, ""));
        final TextView message = new TextView(this);
        if (error != null) message.setText(error);
        Button button = new Button(this);
        button.setText(R.string.connect);
        button.setOnClickListener(v -> {
            String url = HubAddress.normalize(input.getText().toString());
            if (url == null) {
                message.setText(R.string.bad_address);
                return;
            }
            prefs.edit().putString(KEY, url).apply();
            showHub(url);
        });
        TextView about = new TextView(this);
        about.setText(R.string.about);
        about.setTextSize(12);

        box.addView(title);
        box.addView(input);
        box.addView(button);
        box.addView(message);
        box.addView(about);
        setContentView(box);
    }

    private void showHub(String url) {
        final Uri hub = Uri.parse(url);
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri target = request.getUrl();
                if (HubAddress.sameOrigin(hub, target)) return false;
                startActivity(new Intent(Intent.ACTION_VIEW, target)); // everything else: real browser
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showConnect(getString(R.string.unreachable));
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> askFor(hub, request));
            }
        });
        setContentView(web);
        web.loadUrl(url);
    }

    /** Camera and microphone: only for the configured hub, only after Android's own prompt. */
    private void askFor(Uri hub, PermissionRequest request) {
        if (!HubAddress.sameOrigin(hub, request.getOrigin())) {
            request.deny();
            return;
        }
        List<String> needed = new ArrayList<>();
        for (String r : request.getResources()) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) needed.add(Manifest.permission.CAMERA);
            else if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) needed.add(Manifest.permission.RECORD_AUDIO);
            else {
                request.deny();
                return;
            }
        }
        needed.removeIf(p -> checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED);
        if (needed.isEmpty()) {
            request.grant(request.getResources());
            return;
        }
        pending = request;
        requestPermissions(needed.toArray(new String[0]), 1);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        if (pending == null) return;
        boolean ok = results.length > 0;
        for (int r : results) ok &= r == PackageManager.PERMISSION_GRANTED;
        if (ok) pending.grant(pending.getResources());
        else pending.deny();
        pending = null;
    }

    /** Back navigates inside the app; from the first page it returns to the address screen. */
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web == null) super.onBackPressed();
        else if (web.canGoBack()) web.goBack();
        else showConnect(null);
    }
}
