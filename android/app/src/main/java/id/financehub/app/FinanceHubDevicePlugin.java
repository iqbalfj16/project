package id.financehub.app;

import android.Manifest;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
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
import java.util.ArrayList;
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

    private SpeechRecognizer activeSpeechRecognizer;
    private PluginCall activeSpeechCall;
    private final AtomicBoolean speechSettled = new AtomicBoolean(true);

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

    @PluginMethod
    public void checkSpeechSupport(PluginCall call) {
        JSObject result = new JSObject();
        try {
            boolean available =
                getContext() != null && SpeechRecognizer.isRecognitionAvailable(getContext());
            result.put("available", available);
        } catch (Exception ex) {
            result.put("available", false);
        }
        call.resolve(result);
    }

    @PluginMethod
    public void startSpeechRecognition(PluginCall call) {
        if (getActivity() == null) {
            JSObject res = new JSObject();
            res.put("ok", false);
            res.put("error", "Aktivitas aplikasi tidak tersedia untuk dikte suara.");
            call.resolve(res);
            return;
        }
        if (getPermissionState("audio") != PermissionState.GRANTED) {
            requestPermissionForAlias("audio", call, "speechPermissionCallback");
            return;
        }
        beginSpeechRecognition(call);
    }

    @PermissionCallback
    private void speechPermissionCallback(PluginCall call) {
        if (getPermissionState("audio") == PermissionState.GRANTED) {
            beginSpeechRecognition(call);
            return;
        }
        JSObject res = new JSObject();
        res.put("ok", false);
        res.put("permissionDenied", true);
        res.put(
            "error",
            "Izin mikrofon ditolak di perangkat Android. Aktifkan izin Mikrofon di Pengaturan Aplikasi."
        );
        call.resolve(res);
    }

    private void beginSpeechRecognition(PluginCall call) {
        if (getActivity() == null) {
            JSObject res = new JSObject();
            res.put("ok", false);
            res.put("error", "Aktivitas aplikasi tidak tersedia untuk dikte suara.");
            call.resolve(res);
            return;
        }

        final FragmentActivity activity = (FragmentActivity) getActivity();
        final String requestedLocale = call.getString("locale", "id-ID");
        final String locale =
            (requestedLocale == null || requestedLocale.trim().isEmpty())
                ? "id-ID"
                : requestedLocale.trim();

        activity.runOnUiThread(() -> {
            try {
                if (!SpeechRecognizer.isRecognitionAvailable(activity)) {
                    JSObject res = new JSObject();
                    res.put("ok", false);
                    res.put("unavailable", true);
                    res.put(
                        "error",
                        "Layanan pengenalan suara Google belum tersedia di perangkat ini."
                    );
                    call.resolve(res);
                    return;
                }

                if (activeSpeechCall != null && speechSettled.compareAndSet(false, true)) {
                    JSObject prev = new JSObject();
                    prev.put("ok", false);
                    prev.put("cancelled", true);
                    prev.put("error", "Dikte sebelumnya dibatalkan.");
                    activeSpeechCall.resolve(prev);
                }
                cleanupSpeechRecognizerOnUiThread();

                activeSpeechCall = call;
                speechSettled.set(false);

                SpeechRecognizer recognizer = SpeechRecognizer.createSpeechRecognizer(activity);
                activeSpeechRecognizer = recognizer;

                recognizer.setRecognitionListener(
                    new RecognitionListener() {
                        @Override
                        public void onReadyForSpeech(Bundle params) {}

                        @Override
                        public void onBeginningOfSpeech() {}

                        @Override
                        public void onRmsChanged(float rmsdB) {}

                        @Override
                        public void onBufferReceived(byte[] buffer) {}

                        @Override
                        public void onEndOfSpeech() {}

                        @Override
                        public void onError(int error) {
                            if (speechSettled.compareAndSet(false, true)) {
                                PluginCall target = activeSpeechCall;
                                activeSpeechCall = null;
                                cleanupSpeechRecognizerOnUiThread();
                                if (target != null) {
                                    JSObject res = new JSObject();
                                    res.put("ok", false);
                                    res.put("error", mapSpeechError(error));
                                    if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                                        res.put("permissionDenied", true);
                                    }
                                    if (error == SpeechRecognizer.ERROR_CLIENT) {
                                        res.put("cancelled", true);
                                    }
                                    target.resolve(res);
                                }
                            }
                        }

                        @Override
                        public void onResults(Bundle results) {
                            if (speechSettled.compareAndSet(false, true)) {
                                PluginCall target = activeSpeechCall;
                                activeSpeechCall = null;
                                String transcript = "";
                                if (results != null) {
                                    ArrayList<String> matches =
                                        results.getStringArrayList(
                                            SpeechRecognizer.RESULTS_RECOGNITION
                                        );
                                    if (matches != null && !matches.isEmpty() && matches.get(0) != null) {
                                        transcript = matches.get(0).trim();
                                    }
                                }
                                cleanupSpeechRecognizerOnUiThread();
                                if (target != null) {
                                    JSObject res = new JSObject();
                                    if (!transcript.isEmpty()) {
                                        res.put("ok", true);
                                        res.put("transcript", transcript);
                                    } else {
                                        res.put("ok", false);
                                        res.put(
                                            "error",
                                            "Suara tidak terdengar jelas. Coba ucapkan lebih dekat ke mikrofon."
                                        );
                                    }
                                    target.resolve(res);
                                }
                            }
                        }

                        @Override
                        public void onPartialResults(Bundle partialResults) {}

                        @Override
                        public void onEvent(int eventType, Bundle params) {}
                    }
                );

                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(
                    RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                    RecognizerIntent.LANGUAGE_MODEL_FREE_FORM
                );
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, locale);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, locale);
                intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);

                recognizer.startListening(intent);
            } catch (Exception ex) {
                if (speechSettled.compareAndSet(false, true)) {
                    activeSpeechCall = null;
                    cleanupSpeechRecognizerOnUiThread();
                    JSObject res = new JSObject();
                    res.put("ok", false);
                    res.put("error", "Gagal memulai dikte suara perangkat.");
                    call.resolve(res);
                }
            }
        });
    }

    @PluginMethod
    public void stopSpeechRecognition(PluginCall call) {
        if (getActivity() == null) {
            call.resolve();
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                if (activeSpeechRecognizer != null) {
                    activeSpeechRecognizer.stopListening();
                }
            } catch (Exception ignored) {
                // Ignore if already stopped
            }
            call.resolve();
        });
    }

    private void cleanupSpeechRecognizerOnUiThread() {
        if (activeSpeechRecognizer != null) {
            try {
                activeSpeechRecognizer.cancel();
            } catch (Exception ignored) {
                // Ignore cancel failure
            }
            try {
                activeSpeechRecognizer.destroy();
            } catch (Exception ignored) {
                // Ignore destroy failure
            }
            activeSpeechRecognizer = null;
        }
    }

    private String mapSpeechError(int errorCode) {
        switch (errorCode) {
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                return "Izin mikrofon ditolak. Aktifkan izin Mikrofon di Pengaturan Aplikasi.";
            case SpeechRecognizer.ERROR_NO_MATCH:
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                return "Tidak ada suara yang terdeteksi. Coba tekan Dikte Cepat lalu ucapkan lebih jelas.";
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                return "Koneksi layanan dikte suara terganggu. Periksa jaringan internet lalu coba lagi.";
            case SpeechRecognizer.ERROR_AUDIO:
                return "Mikrofon sedang tidak dapat menangkap suara. Pastikan tidak dipakai aplikasi lain.";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                return "Layanan suara sedang sibuk. Tunggu sebentar lalu coba lagi.";
            case SpeechRecognizer.ERROR_SERVER:
                return "Layanan pengenalan suara sedang bermasalah. Coba beberapa saat lagi.";
            default:
                return "Dikte suara dibatalkan atau belum berhasil. Silakan coba lagi.";
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (getActivity() != null) {
            getActivity().runOnUiThread(this::cleanupSpeechRecognizerOnUiThread);
        }
        activeSpeechCall = null;
        speechSettled.set(true);
        super.handleOnDestroy();
    }
}
