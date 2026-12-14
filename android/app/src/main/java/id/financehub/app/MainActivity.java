package id.financehub.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        ensureFallbackFirebaseApp();
        registerPlugin(FinanceHubDevicePlugin.class);
        super.onCreate(savedInstanceState);
    }

    private void ensureFallbackFirebaseApp() {
        try {
            if (FirebaseApp.getApps(this).isEmpty()) {
                FirebaseOptions options = new FirebaseOptions.Builder()
                    .setProjectId(getString(R.string.fh_firebase_project_id))
                    .setApplicationId(getString(R.string.fh_firebase_app_id))
                    .setApiKey(getString(R.string.fh_firebase_api_key))
                    .setStorageBucket(getString(R.string.fh_firebase_storage_bucket))
                    .build();
                FirebaseApp.initializeApp(this, options);
            }
        } catch (Exception ignored) {
            // If google-services.json already initialized FirebaseApp or config is overridden, ignore cleanly
        }
    }
}
