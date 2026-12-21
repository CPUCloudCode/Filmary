package app.taleshelf;

import android.webkit.CookieManager;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    /**
     * The WebView writes cookies to disk only every few seconds. Leaving the app (and having it
     * closed from the recents list) right after signing in would otherwise lose the session.
     */
    @Override
    public void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }
}
