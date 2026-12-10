package com.fabio.estudobiblico.plugins;

import android.content.Context;
import android.os.Build;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

/**
 * Motor Tri-Híbrido de Text-to-Speech (TTS) 100% offline e gratuito em Português do Brasil:
 * 1) Piper VITS PT-BR via sherpa-onnx (EstudoBiblico/Vozes/piper/) — leve e rápido;
 * 2) Kokoro-82M PT-BR via sherpa-onnx (EstudoBiblico/Vozes/kokoro/) — alta naturalidade;
 * 3) Android TextToSpeech nativo — instantâneo quando houver motor PT-BR no aparelho.
 */
public class NativeTtsEngine {

    public interface EventCallback {
        void onUtteranceDone(String utteranceId);
        void onUtteranceError(String utteranceId, String message);
    }

    private final Context appContext;
    private final PiperTtsEngine piperEngine;
    private final KokoroTtsEngine kokoroEngine;
    private TextToSpeech tts;
    private volatile boolean ready = false;
    private volatile boolean initializing = false;
    private volatile EventCallback eventCallback;

    public NativeTtsEngine(Context context, EventCallback callback) {
        this.appContext = context.getApplicationContext();
        this.eventCallback = callback;
        this.piperEngine = new PiperTtsEngine(this.appContext, callback);
        this.kokoroEngine = new KokoroTtsEngine(this.appContext, callback);
        initIfNeeded();
    }

    public synchronized void initIfNeeded() {
        if (ready || initializing) return;
        initializing = true;
        tts = new TextToSpeech(appContext, status -> {
            synchronized (NativeTtsEngine.this) {
                initializing = false;
                if (status == TextToSpeech.SUCCESS && tts != null) {
                    Locale ptBr = new Locale("pt", "BR");
                    int langRes = tts.setLanguage(ptBr);
                    if (langRes == TextToSpeech.LANG_MISSING_DATA || langRes == TextToSpeech.LANG_NOT_SUPPORTED) {
                        tts.setLanguage(new Locale("pt"));
                    }
                    tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                        @Override
                        public void onStart(String utteranceId) {
                            // no-op
                        }

                        @Override
                        public void onDone(String utteranceId) {
                            EventCallback cb = eventCallback;
                            if (cb != null) cb.onUtteranceDone(utteranceId);
                        }

                        @Override
                        public void onError(String utteranceId) {
                            EventCallback cb = eventCallback;
                            if (cb != null) cb.onUtteranceError(utteranceId, "Erro na síntese de voz do Android.");
                        }

                        @Override
                        public void onError(String utteranceId, int errorCode) {
                            EventCallback cb = eventCallback;
                            if (cb != null) cb.onUtteranceError(utteranceId, "Erro TTS Android código " + errorCode);
                        }
                    });
                    ready = true;
                } else {
                    ready = false;
                }
            }
        });
    }

    public boolean isReady() {
        return ready && tts != null;
    }

    public boolean isSpeaking() {
        return isReady() && tts.isSpeaking();
    }

    public JSObject listPortugueseVoices() {
        initIfNeeded();
        JSObject out = new JSObject();
        JSArray voicesArr = new JSArray();

        boolean piperReady = piperEngine.hasAnyVoiceInstalled();
        boolean kokoroReady = kokoroEngine.isModelInstalled();
        out.put("piperInstalled", piperReady);
        out.put("piperDir", piperEngine.getExpectedBaseDirPath());
        out.put("kokoroInstalled", kokoroReady);
        out.put("kokoroDir", kokoroEngine.getExpectedBaseDirPath());
        out.put("androidReady", isReady());
        out.put("ready", piperReady || kokoroReady || isReady());

        // 1. Lista primeiro as vozes Piper VITS PT-BR (leves e rápidas)
        if (piperReady) {
            piperEngine.appendVoicesTo(voicesArr);
        }

        // 2. Lista em seguida as 3 vozes neurais Kokoro-82M PT-BR (se instaladas)
        if (kokoroReady) {
            kokoroEngine.appendVoicesTo(voicesArr);
        }

        // 3. Lista as vozes PT-BR / PT do sistema Android
        if (isReady() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            Set<Voice> allVoices = null;
            try {
                allVoices = tts.getVoices();
            } catch (Exception ignored) {}

            if (allVoices != null && !allVoices.isEmpty()) {
                List<Voice> ptVoices = new ArrayList<>();
                for (Voice v : allVoices) {
                    if (v == null || v.getLocale() == null) continue;
                    String lang = v.getLocale().getLanguage();
                    if ("pt".equalsIgnoreCase(lang)) {
                        ptVoices.add(v);
                    }
                }

                Collections.sort(ptVoices, new Comparator<Voice>() {
                    @Override
                    public int compare(Voice a, Voice b) {
                        int offCmp = Boolean.compare(a.isNetworkConnectionRequired(), b.isNetworkConnectionRequired());
                        if (offCmp != 0) return offCmp;
                        boolean aBr = "BR".equalsIgnoreCase(a.getLocale().getCountry());
                        boolean bBr = "BR".equalsIgnoreCase(b.getLocale().getCountry());
                        int brCmp = Boolean.compare(bBr, aBr);
                        if (brCmp != 0) return brCmp;
                        int qCmp = Integer.compare(b.getQuality(), a.getQuality());
                        if (qCmp != 0) return qCmp;
                        return a.getName().compareToIgnoreCase(b.getName());
                    }
                });

                int idx = 1;
                for (Voice v : ptVoices) {
                    JSObject obj = new JSObject();
                    String country = v.getLocale().getCountry();
                    boolean isOffline = !v.isNetworkConnectionRequired();
                    String qualityLabel = v.getQuality() >= Voice.QUALITY_HIGH
                        ? "Alta"
                        : (v.getQuality() >= Voice.QUALITY_NORMAL ? "Normal" : "Básica");

                    String friendly = "Android Voz " + idx + " (" + ("BR".equalsIgnoreCase(country) ? "PT-BR" : "PT") +
                        " • " + qualityLabel + (isOffline ? " • Offline" : " • Online") + ")";

                    obj.put("name", v.getName());
                    obj.put("label", friendly);
                    obj.put("locale", v.getLocale().toLanguageTag());
                    obj.put("offline", isOffline);
                    obj.put("quality", v.getQuality());
                    obj.put("engine", "android");
                    voicesArr.put(obj);
                    idx++;
                }
            }
        }

        out.put("voices", voicesArr);
        out.put("count", voicesArr.length());
        return out;
    }

    public JSObject speak(String text, String voiceName, float rate, float pitch, String utteranceId) {
        initIfNeeded();
        String clean = text != null ? text.trim() : "";
        if (clean.isEmpty()) {
            JSObject err = new JSObject();
            err.put("ok", false);
            err.put("error", "Texto vazio para leitura.");
            return err;
        }

        String trimmedVoice = voiceName != null ? voiceName.trim() : "";
        boolean explicitPiper = trimmedVoice.startsWith(PiperTtsEngine.VOICE_PREFIX);
        boolean explicitKokoro = trimmedVoice.startsWith(KokoroTtsEngine.VOICE_PREFIX);
        boolean autoPiper = trimmedVoice.isEmpty() && piperEngine.hasAnyVoiceInstalled();
        boolean autoKokoro = trimmedVoice.isEmpty() && !autoPiper && kokoroEngine.isModelInstalled();

        if (explicitPiper || autoPiper) {
            kokoroEngine.stop();
            stopAndroidOnly();
            return piperEngine.speak(clean, trimmedVoice, rate, utteranceId);
        }

        if (explicitKokoro || autoKokoro) {
            piperEngine.stop();
            stopAndroidOnly();
            return kokoroEngine.speak(clean, trimmedVoice, rate, utteranceId);
        }

        // Caso contrário, usa o TTS nativo do Android
        piperEngine.stop();
        kokoroEngine.stop();

        JSObject out = new JSObject();
        if (!isReady()) {
            out.put("ok", false);
            out.put(
                "error",
                "Motor de voz do Android indisponível. Coloque uma voz Piper PT-BR em "
                    + piperEngine.getExpectedBaseDirPath()
                    + " ou Kokoro-82M em "
                    + kokoroEngine.getExpectedBaseDirPath()
            );
            return out;
        }

        float safeRate = Math.max(0.5f, Math.min(2.2f, rate));
        float safePitch = Math.max(0.6f, Math.min(1.6f, pitch));
        tts.setSpeechRate(safeRate);
        tts.setPitch(safePitch);

        if (!trimmedVoice.isEmpty() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            try {
                Set<Voice> voices = tts.getVoices();
                if (voices != null) {
                    for (Voice v : voices) {
                        if (v != null && trimmedVoice.equals(v.getName())) {
                            tts.setVoice(v);
                            break;
                        }
                    }
                }
            } catch (Exception ignored) {}
        }

        String uid = (utteranceId != null && !utteranceId.trim().isEmpty())
            ? utteranceId.trim()
            : ("utt_" + UUID.randomUUID().toString());

        Bundle params = new Bundle();
        params.putString(TextToSpeech.Engine.KEY_PARAM_UTTERANCE_ID, uid);

        int res = tts.speak(clean, TextToSpeech.QUEUE_FLUSH, params, uid);
        out.put("ok", res == TextToSpeech.SUCCESS);
        out.put("utteranceId", uid);
        out.put("engine", "android");
        if (res != TextToSpeech.SUCCESS) {
            out.put("error", "O motor de voz do Android recusou a reprodução.");
        }
        return out;
    }

    private void stopAndroidOnly() {
        if (tts != null) {
            try {
                tts.stop();
            } catch (Exception ignored) {}
        }
    }

    public void stop() {
        piperEngine.stop();
        kokoroEngine.stop();
        stopAndroidOnly();
    }

    public void shutdown() {
        piperEngine.shutdown();
        kokoroEngine.shutdown();
        ready = false;
        initializing = false;
        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Exception ignored) {}
            tts = null;
        }
    }
}

// FIM NativeTtsEngine.java
