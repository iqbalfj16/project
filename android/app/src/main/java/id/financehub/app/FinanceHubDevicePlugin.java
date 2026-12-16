package id.financehub.app;

import android.Manifest;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.provider.Settings;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.fragment.app.FragmentActivity;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.concurrent.Executor;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(
    name = "FinanceHubDevice",
    permissions = {
        @Permission(
            alias = "audio",
            strings = { Manifest.permission.RECORD_AUDIO, Manifest.permission.MODIFY_AUDIO_SETTINGS }
        )
    }
)
public class FinanceHubDevicePlugin extends Plugin {

    private static final int ALLOWED_BIOMETRIC_AUTHENTICATORS =
        BiometricManager.Authenticators.BIOMETRIC_STRONG |
        BiometricManager.Authenticators.BIOMETRIC_WEAK;

    @PluginMethod
    public void checkAudioPermission(PluginCall call) {
        PermissionState state = getPermissionState("audio");
        JSObject result = new JSObject();
        result.put("state", state.toString());
        call.resolve(result);
    }

    @PluginMethod
    public void requestAudioPermission(PluginCall call) {
        if (getPermissionState("audio") == PermissionState.GRANTED) {
            JSObject result = new JSObject();
            result.put("state", PermissionState.GRANTED.toString());
            call.resolve(result);
            return;
        }
        requestPermissionForAlias("audio", call, "audioPermissionCallback");
    }

    @PermissionCallback
    private void audioPermissionCallback(PluginCall call) {
        PermissionState state = getPermissionState("audio");
        JSObject result = new JSObject();
        result.put("state", state.toString());
        call.resolve(result);
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        if (getActivity() == null) {
            call.reject("Activity unavailable");
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                Uri uri = Uri.fromParts("package", getActivity().getPackageName(), null);
                intent.setData(uri);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getActivity().startActivity(intent);
                call.resolve();
            } catch (Exception ex) {
                call.reject("Gagal membuka pengaturan aplikasi.", ex);
            }
        });
    }

    @PluginMethod
    public void syncSystemBars(PluginCall call) {
        if (getActivity() == null) {
            call.resolve();
            return;
        }
        boolean isDark = Boolean.TRUE.equals(call.getBoolean("isDark", true));
        getActivity().runOnUiThread(() -> {
            try {
                Window window = getActivity().getWindow();
                if (window == null) {
                    call.resolve();
                    return;
                }
                int navColor = Color.parseColor(isDark ? "#060B17" : "#FFFFFF");
                window.setNavigationBarColor(navColor);
                View decorView = window.getDecorView();
                WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decorView);
                if (controller != null) {
                    controller.setAppearanceLightNavigationBars(!isDark);
                }
                call.resolve();
            } catch (Exception ex) {
                call.resolve();
            }
        });
    }

    /**
     * Keeps Android screenshots allowed even when the in-app privacy curtain is enabled.
     * Always clears FLAG_SECURE so users can capture screenshots freely.
     */
    @PluginMethod
    public void setPrivacyScreen(PluginCall call) {
        if (getActivity() == null) {
            call.resolve();
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                Window window = getActivity().getWindow();
                if (window != null) {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
                }
            } catch (Exception ignored) {
                // Ignore if window unavailable
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void checkBiometricSupport(PluginCall call) {
        JSObject result = new JSObject();
        try {
            BiometricManager manager = BiometricManager.from(getContext());
            int status = manager.canAuthenticate(ALLOWED_BIOMETRIC_AUTHENTICATORS);
            if (status == BiometricManager.BIOMETRIC_SUCCESS) {
                result.put("available", true);
                result.put("status", "READY");
            } else if (status == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED) {
                result.put("available", false);
                result.put("status", "NONE_ENROLLED");
                result.put("reason", "Belum ada sidik jari yang didaftarkan di Pengaturan Android.");
            } else if (status == BiometricManager.BIOMETRIC_ERROR_NO_HARDWARE) {
                result.put("available", false);
                result.put("status", "NO_HARDWARE");
                result.put("reason", "Perangkat tidak memiliki sensor sidik jari.");
            } else {
                result.put("available", false);
                result.put("status", "UNAVAILABLE");
                result.put("reason", "Sensor sidik jari sedang tidak tersedia.");
            }
        } catch (Exception ex) {
            result.put("available", false);
            result.put("status", "UNAVAILABLE");
            result.put("reason", "Sensor biometrik tidak dapat diakses.");
        }
        call.resolve(result);
    }

    @PluginMethod
    public void authenticateBiometric(PluginCall call) {
        if (!(getActivity() instanceof FragmentActivity)) {
            JSObject res = new JSObject();
            res.put("authenticated", false);
            res.put("error", "Activity tidak mendukung dialog biometrik.");
            call.resolve(res);
            return;
        }

        final FragmentActivity activity = (FragmentActivity) getActivity();
        final String title = call.getString("title", "Buka Kunci FINANCE HUB");
        final String subtitle = call.getString(
            "subtitle",
            "Tempelkan sidik jari Anda untuk membuka aplikasi"
        );
        final AtomicBoolean settled = new AtomicBoolean(false);

        activity.runOnUiThread(() -> {
            try {
                Executor executor = ContextCompat.getMainExecutor(activity);
                BiometricPrompt prompt = new BiometricPrompt(
                    activity,
                    executor,
                    new BiometricPrompt.AuthenticationCallback() {
                        @Override
                        public void onAuthenticationSucceeded(
                            @NonNull BiometricPrompt.AuthenticationResult authResult
                        ) {
                            if (settled.compareAndSet(false, true)) {
                                JSObject res = new JSObject();
                                res.put("authenticated", true);
                                call.resolve(res);
                            }
                        }

                        @Override
                        public void onAuthenticationError(
                            int errorCode,
                            @NonNull CharSequence errString
                        ) {
                            if (settled.compareAndSet(false, true)) {
                                boolean cancelled =
                                    errorCode == BiometricPrompt.ERROR_NEGATIVE_BUTTON ||
                                    errorCode == BiometricPrompt.ERROR_USER_CANCELED ||
                                    errorCode == BiometricPrompt.ERROR_CANCELED;
                                JSObject res = new JSObject();
                                res.put("authenticated", false);
                                res.put("cancelled", cancelled);
                                res.put(
                                    "error",
                                    cancelled
                                        ? "Verifikasi sidik jari dibatalkan. Silakan gunakan PIN 6 digit."
                                        : errString.toString()
                                );
                                call.resolve(res);
                            }
                        }
                    }
                );

                BiometricPrompt.PromptInfo promptInfo = new BiometricPrompt.PromptInfo.Builder()
                    .setTitle(title)
                    .setSubtitle(subtitle)
                    .setNegativeButtonText("Gunakan PIN")
                    .setAllowedAuthenticators(ALLOWED_BIOMETRIC_AUTHENTICATORS)
                    .build();

                prompt.authenticate(promptInfo);
            } catch (Exception ex) {
                if (settled.compareAndSet(false, true)) {
                    JSObject res = new JSObject();
                    res.put("authenticated", false);
                    res.put("error", "Gagal membuka dialog sidik jari.");
                    call.resolve(res);
                }
            }
        });
    }
}
