package com.fabio.estudobiblico.plugins;

import android.content.Context;
import android.content.res.AssetManager;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.os.Environment;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import java.io.File;
import java.lang.reflect.Constructor;
import java.lang.reflect.Method;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Motor neural Kokoro-82M 100% offline em Português do Brasil via sherpa-onnx (.aar) + AudioTrack.
 * - Carrega os arquivos do modelo a partir do armazenamento externo em modo somente leitura:
 *   /storage/emulated/0/EstudoBiblico/Vozes/kokoro/ (aceita também subpasta extraída automaticamente,
 *   como EstudoBiblico/Vozes/kokoro/kokoro-multi-lang-v1_0/).
 * - Usa inicialização preguiçosa (lazy) em thread dedicada para não atrasar a abertura do app.
 * - Invoca o sherpa-onnx por reflexão segura para manter compatibilidade entre versões do .aar
 *   e evitar falhas de compilação se campos opcionais mudarem em novos releases.
 */
public class KokoroTtsEngine {

    public static final String VOICE_PREFIX = "kokoro:";
    private static final int DEFAULT_SPEAKER_DORA = 42;
    private static final int DEFAULT_SPEAKER_ALEX = 43;
    private static final int DEFAULT_SPEAKER_SANTA = 44;

    private final Context appContext;
    private final NativeTtsEngine.EventCallback callback;
    private final ExecutorService synthExecutor = Executors.newSingleThreadExecutor();
    private final AtomicLong playbackSeq = new AtomicLong(0L);
    private final Object initLock = new Object();
    private final Object trackLock = new Object();

    private volatile Object offlineTtsInstance = null;
    private volatile String loadedModelDirPath = "";
    private volatile int detectedNumSpeakers = 53;
    private volatile AudioTrack activeTrack = null;

    public KokoroTtsEngine(Context context, NativeTtsEngine.EventCallback callback) {
        this.appContext = context.getApplicationContext();
        this.callback = callback;
    }

    public File getExpectedBaseDir() {
        File root = new File(Environment.getExternalStorageDirectory(), "EstudoBiblico");
        return new File(new File(root, "Vozes"), "kokoro");
    }

    public String getExpectedBaseDirPath() {
        return getExpectedBaseDir().getAbsolutePath();
    }

    /**
     * Procura os arquivos do Kokoro-82M em EstudoBiblico/Vozes/kokoro/ ou em 1 subpasta interna
     * (caso o usuário tenha extraído o .tar.bz2 preservando a pasta kokoro-multi-lang-v1_0).
     */
    public File resolveModelDir() {
        File base = getExpectedBaseDir();
        if (isValidKokoroDir(base)) {
            return base;
        }
        if (base.exists() && base.isDirectory()) {
            File[] children = base.listFiles();
            if (children != null) {
                for (File child : children) {
                    if (child != null && child.isDirectory() && isValidKokoroDir(child)) {
                        return child;
                    }
                }
            }
        }
        File voicesRoot = base.getParentFile();
        if (voicesRoot != null && voicesRoot.exists() && voicesRoot.isDirectory()) {
            File alt = new File(voicesRoot, "kokoro-multi-lang-v1_0");
            if (isValidKokoroDir(alt)) {
                return alt;
            }
        }
        return null;
    }

    private File findOnnxModelFile(File dir) {
        if (dir == null || !dir.exists() || !dir.isDirectory()) return null;
        File preferred = new File(dir, "model.onnx");
        if (preferred.exists() && preferred.isFile() && preferred.canRead()) {
            return preferred;
        }
        File[] files = dir.listFiles();
        if (files == null) return null;
        File fallback = null;
        for (File f : files) {
            if (f == null || !f.isFile() || !f.canRead()) continue;
            String low = f.getName().toLowerCase(Locale.ROOT);
            if (!low.endsWith(".onnx")) continue;
            if (!low.contains("int8") && !low.contains("fp16")) {
                return f;
            }
            if (fallback == null) {
                fallback = f;
            }
        }
        return fallback;
    }

    private boolean isValidKokoroDir(File dir) {
        if (dir == null || !dir.exists() || !dir.isDirectory()) return false;
        File model = findOnnxModelFile(dir);
        File voices = new File(dir, "voices.bin");
        File tokens = new File(dir, "tokens.txt");
        File espeak = new File(dir, "espeak-ng-data");
        return model != null
            && voices.exists() && voices.isFile() && voices.canRead()
            && tokens.exists() && tokens.isFile() && tokens.canRead()
            && espeak.exists() && espeak.isDirectory();
    }

    public boolean isSherpaLibraryAvailable() {
        try {
            Class.forName("com.k2fsa.sherpa.onnx.OfflineTts");
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    public boolean isModelInstalled() {
        return isSherpaLibraryAvailable() && resolveModelDir() != null;
    }

    public void appendVoicesTo(JSArray target) {
        if (target == null || !isModelInstalled()) return;
        target.put(buildVoiceJson(
            VOICE_PREFIX + DEFAULT_SPEAKER_DORA,
            "Kokoro-82M • Dora (Feminina PT-BR • Offline)"
        ));
        target.put(buildVoiceJson(
            VOICE_PREFIX + DEFAULT_SPEAKER_ALEX,
            "Kokoro-82M • Alex (Masculina PT-BR • Offline)"
        ));
        target.put(buildVoiceJson(
            VOICE_PREFIX + DEFAULT_SPEAKER_SANTA,
            "Kokoro-82M • Santa (Masculina Grave PT-BR • Offline)"
        ));
    }

    private JSObject buildVoiceJson(String name, String label) {
        JSObject obj = new JSObject();
        obj.put("name", name);
        obj.put("label", label);
        obj.put("locale", "pt-BR");
        obj.put("offline", true);
        obj.put("quality", 500);
        obj.put("engine", "kokoro");
        return obj;
    }

    public JSObject speak(final String text, final String voiceName, final float rate, final String utteranceId) {
        JSObject out = new JSObject();
        final String clean = sanitizeTextForKokoro(text);
        if (clean.isEmpty()) {
            out.put("ok", false);
            out.put("error", "Texto vazio para leitura.");
            return out;
        }

        if (!isSherpaLibraryAvailable()) {
            out.put("ok", false);
            out.put("error", "Biblioteca nativa sherpa-onnx não incluída neste APK.");
            return out;
        }

        if (resolveModelDir() == null) {
            out.put("ok", false);
            out.put("error", "Arquivos do Kokoro-82M não encontrados em " + getExpectedBaseDirPath());
            return out;
        }

        final String uid = (utteranceId != null && !utteranceId.trim().isEmpty())
            ? utteranceId.trim()
            : ("kokoro_" + UUID.randomUUID().toString());
        final float safeSpeed = Math.max(0.55f, Math.min(2.0f, rate));
        final long mySeq = playbackSeq.incrementAndGet();

        stopActiveAudioTrack();

        synthExecutor.execute(() -> {
            if (mySeq != playbackSeq.get()) return;
            try {
                Object tts = ensureInitialized();
                if (mySeq != playbackSeq.get()) return;

                int sid = resolveSpeakerId(voiceName, detectedNumSpeakers);
                Object generatedAudio = invokeGenerate(tts, clean, sid, safeSpeed);
                if (mySeq != playbackSeq.get()) return;

                if (generatedAudio == null) {
                    notifyError(uid, "Kokoro-82M não retornou áudio para este trecho.");
                    return;
                }

                float[] samples = extractSamples(generatedAudio);
                int sampleRate = extractSampleRate(generatedAudio);
                if (samples == null || samples.length == 0) {
                    notifyError(uid, "Áudio vazio gerado pelo Kokoro-82M.");
                    return;
                }

                boolean completed = playPcmSamples(samples, sampleRate > 0 ? sampleRate : 24000, mySeq);
                if (completed && mySeq == playbackSeq.get()) {
                    notifyDone(uid);
                }
            } catch (Throwable t) {
                if (mySeq == playbackSeq.get()) {
                    Throwable root = t.getCause() != null ? t.getCause() : t;
                    String msg = root.getMessage();
                    if (msg == null || msg.trim().isEmpty()) {
                        msg = root.getClass().getSimpleName();
                    }
                    notifyError(uid, "Erro no Kokoro-82M: " + msg);
                }
            }
        });

        out.put("ok", true);
        out.put("utteranceId", uid);
        out.put("engine", "kokoro");
        return out;
    }

    public void stop() {
        playbackSeq.incrementAndGet();
        stopActiveAudioTrack();
    }

    public void shutdown() {
        stop();
        try {
            synthExecutor.shutdownNow();
        } catch (Exception ignored) {}

        synchronized (initLock) {
            if (offlineTtsInstance != null) {
                try {
                    Method rel = offlineTtsInstance.getClass().getMethod("release");
                    rel.invoke(offlineTtsInstance);
                } catch (Throwable ignored) {}
                offlineTtsInstance = null;
                loadedModelDirPath = "";
            }
        }
    }

    private Object ensureInitialized() throws Exception {
        File dir = resolveModelDir();
        if (dir == null) {
            throw new IllegalStateException("Pasta do modelo Kokoro não encontrada em " + getExpectedBaseDirPath());
        }
        String absDir = dir.getAbsolutePath();

        synchronized (initLock) {
            if (offlineTtsInstance != null && absDir.equals(loadedModelDirPath)) {
                return offlineTtsInstance;
            }

            if (offlineTtsInstance != null) {
                try {
                    offlineTtsInstance.getClass().getMethod("release").invoke(offlineTtsInstance);
                } catch (Throwable ignored) {}
                offlineTtsInstance = null;
                loadedModelDirPath = "";
            }

            File modelFile = findOnnxModelFile(dir);
            if (modelFile == null) {
                throw new IllegalStateException("Arquivo model.onnx ausente em " + absDir);
            }
            File voicesFile = new File(dir, "voices.bin");
            File tokensFile = new File(dir, "tokens.txt");
            File espeakDir = new File(dir, "espeak-ng-data");
            File dictDir = new File(dir, "dict");

            Class<?> kokoroCfgCls = Class.forName("com.k2fsa.sherpa.onnx.OfflineTtsKokoroModelConfig");
            Object kokoroCfg = instantiateKotlinConfig(kokoroCfgCls);
            invokeSetterIfPresent(kokoroCfg, "setModel", modelFile.getAbsolutePath());
            invokeSetterIfPresent(kokoroCfg, "setVoices", voicesFile.getAbsolutePath());
            invokeSetterIfPresent(kokoroCfg, "setTokens", tokensFile.getAbsolutePath());
            invokeSetterIfPresent(kokoroCfg, "setDataDir", espeakDir.getAbsolutePath());
            invokeSetterIfPresent(kokoroCfg, "setLang", "pt-br");
            invokeSetterIfPresent(kokoroCfg, "setLengthScale", 1.0f);
            if (dictDir.exists() && dictDir.isDirectory()) {
                invokeSetterIfPresent(kokoroCfg, "setDictDir", dictDir.getAbsolutePath());
            }

            Class<?> modelCfgCls = Class.forName("com.k2fsa.sherpa.onnx.OfflineTtsModelConfig");
            Object modelCfg = instantiateKotlinConfig(modelCfgCls);
            invokeSetterIfPresent(modelCfg, "setKokoro", kokoroCfg);
            int threads = Math.max(2, Math.min(4, Runtime.getRuntime().availableProcessors() / 2));
            invokeSetterIfPresent(modelCfg, "setNumThreads", threads);
            invokeSetterIfPresent(modelCfg, "setProvider", "cpu");
            invokeSetterIfPresent(modelCfg, "setDebug", false);

            Class<?> ttsCfgCls = Class.forName("com.k2fsa.sherpa.onnx.OfflineTtsConfig");
            Object ttsCfg = instantiateKotlinConfig(ttsCfgCls);
            invokeSetterIfPresent(ttsCfg, "setModel", modelCfg);
            invokeSetterIfPresent(ttsCfg, "setMaxNumSentences", 1);

            Class<?> ttsCls = Class.forName("com.k2fsa.sherpa.onnx.OfflineTts");
            Constructor<?> ctor = ttsCls.getConstructor(AssetManager.class, ttsCfgCls);
            Object ttsObj = ctor.newInstance((AssetManager) null, ttsCfg);

            int numSpk = queryNumSpeakers(ttsObj);
            if (numSpk > 0) {
                detectedNumSpeakers = numSpk;
            }

            offlineTtsInstance = ttsObj;
            loadedModelDirPath = absDir;
            return ttsObj;
        }
    }

    private static Object instantiateKotlinConfig(Class<?> cls) throws Exception {
        try {
            Constructor<?> noArg = cls.getDeclaredConstructor();
            noArg.setAccessible(true);
            return noArg.newInstance();
        } catch (NoSuchMethodException ignored) {
            // Fallback para construtor sintético com DefaultConstructorMarker do Kotlin
            for (Constructor<?> c : cls.getDeclaredConstructors()) {
                Class<?>[] pTypes = c.getParameterTypes();
                if (pTypes.length >= 2
                    && pTypes[pTypes.length - 1].getName().endsWith("DefaultConstructorMarker")
                    && pTypes[pTypes.length - 2] == int.class) {
                    Object[] args = new Object[pTypes.length];
                    for (int i = 0; i < pTypes.length - 2; i++) {
                        args[i] = defaultValueFor(pTypes[i]);
                    }
                    args[pTypes.length - 2] = -1; // bitmask: usar todos os valores padrão
                    args[pTypes.length - 1] = null;
                    c.setAccessible(true);
                    return c.newInstance(args);
                }
            }
            throw new IllegalStateException("Não foi possível instanciar " + cls.getName());
        }
    }

    private static Object defaultValueFor(Class<?> t) {
        if (!t.isPrimitive()) return null;
        if (t == boolean.class) return Boolean.FALSE;
        if (t == int.class) return 0;
        if (t == float.class) return 0f;
        if (t == double.class) return 0d;
        if (t == long.class) return 0L;
        if (t == short.class) return (short) 0;
        if (t == byte.class) return (byte) 0;
        if (t == char.class) return '\0';
        return null;
    }

    private static void invokeSetterIfPresent(Object target, String methodName, Object value) {
        if (target == null || methodName == null) return;
        for (Method m : target.getClass().getMethods()) {
            if (!methodName.equals(m.getName())) continue;
            Class<?>[] params = m.getParameterTypes();
            if (params.length != 1) continue;
            if (isAssignable(params[0], value)) {
                try {
                    m.invoke(target, value);
                    return;
                } catch (Throwable ignored) {}
            }
        }
    }

    private static boolean isAssignable(Class<?> paramType, Object value) {
        if (value == null) return !paramType.isPrimitive();
        if (paramType.isInstance(value)) return true;
        if (paramType == int.class && value instanceof Integer) return true;
        if (paramType == float.class && value instanceof Float) return true;
        if (paramType == boolean.class && value instanceof Boolean) return true;
        if (paramType == double.class && value instanceof Double) return true;
        if (paramType == long.class && value instanceof Long) return true;
        return false;
    }

    private static int queryNumSpeakers(Object ttsObj) {
        String[] candidates = new String[] { "numSpeakers", "getNumSpeakers" };
        for (String name : candidates) {
            try {
                Method m = ttsObj.getClass().getMethod(name);
                Object res = m.invoke(ttsObj);
                if (res instanceof Number) {
                    return ((Number) res).intValue();
                }
            } catch (Throwable ignored) {}
        }
        return 53;
    }

    private static Object invokeGenerate(Object ttsObj, String text, int sid, float speed) throws Exception {
        for (Method m : ttsObj.getClass().getMethods()) {
            if (!"generate".equals(m.getName())) continue;
            Class<?>[] p = m.getParameterTypes();
            if (p.length == 3 && p[0] == String.class && p[1] == int.class && p[2] == float.class) {
                return m.invoke(ttsObj, text, sid, speed);
            }
        }
        for (Method m : ttsObj.getClass().getMethods()) {
            if (!"generate".equals(m.getName())) continue;
            Class<?>[] p = m.getParameterTypes();
            if (p.length == 2 && p[0] == String.class && p[1] == int.class) {
                return m.invoke(ttsObj, text, sid);
            }
        }
        throw new NoSuchMethodException("Método generate(String, int, float) não encontrado em OfflineTts.");
    }

    private static float[] extractSamples(Object audioObj) throws Exception {
        for (String name : new String[] { "getSamples", "samples" }) {
            try {
                Method m = audioObj.getClass().getMethod(name);
                Object res = m.invoke(audioObj);
                if (res instanceof float[]) {
                    return (float[]) res;
                }
            } catch (NoSuchMethodException ignored) {}
        }
        return null;
    }

    private static int extractSampleRate(Object audioObj) {
        for (String name : new String[] { "getSampleRate", "sampleRate" }) {
            try {
                Method m = audioObj.getClass().getMethod(name);
                Object res = m.invoke(audioObj);
                if (res instanceof Number) {
                    return ((Number) res).intValue();
                }
            } catch (Throwable ignored) {}
        }
        return 24000;
    }

    private static int resolveSpeakerId(String voiceName, int numSpeakers) {
        int requested = DEFAULT_SPEAKER_DORA;
        if (voiceName != null && voiceName.startsWith(VOICE_PREFIX)) {
            String rawId = voiceName.substring(VOICE_PREFIX.length()).trim();
            try {
                requested = Integer.parseInt(rawId);
            } catch (NumberFormatException ignored) {
                requested = DEFAULT_SPEAKER_DORA;
            }
        }

        if (numSpeakers <= 0) return 0;

        // Suporte automático a pacotes somente PT-BR (3 vozes: 0=Dora, 1=Alex, 2=Santa)
        if (numSpeakers == 3) {
            if (requested == DEFAULT_SPEAKER_DORA) return 0;
            if (requested == DEFAULT_SPEAKER_ALEX) return 1;
            if (requested == DEFAULT_SPEAKER_SANTA) return 2;
        }

        if (requested < 0) return 0;
        if (requested >= numSpeakers) return Math.max(0, numSpeakers - 1);
        return requested;
    }

    private static String sanitizeTextForKokoro(String raw) {
        if (raw == null) return "";
        return raw
            .replace('\u00A0', ' ')
            .replaceAll("[*_`#<>\\[\\]]", " ")
            .replaceAll("\\s+", " ")
            .trim();
    }

    private boolean playPcmSamples(float[] samples, int sampleRate, long mySeq) {
        int minBufBytes = AudioTrack.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_OUT_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        );
        int bufBytes = Math.max(minBufBytes, 8192);

        AudioAttributes attrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build();

        AudioFormat format = new AudioFormat.Builder()
            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
            .setSampleRate(sampleRate)
            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
            .build();

        AudioTrack track = new AudioTrack(
            attrs,
            format,
            bufBytes,
            AudioTrack.MODE_STREAM,
            AudioManager.AUDIO_SESSION_ID_GENERATE
        );

        synchronized (trackLock) {
            if (mySeq != playbackSeq.get()) {
                try { track.release(); } catch (Exception ignored) {}
                return false;
            }
            activeTrack = track;
        }

        boolean finishedNaturally = false;
        try {
            track.play();
            final int chunkSize = 4096;
            short[] pcmChunk = new short[chunkSize];
            int offset = 0;

            while (offset < samples.length) {
                if (mySeq != playbackSeq.get()) {
                    return false;
                }
                int len = Math.min(chunkSize, samples.length - offset);
                for (int i = 0; i < len; i++) {
                    float f = samples[offset + i];
                    if (Float.isNaN(f) || Float.isInfinite(f)) {
                        f = 0f;
                    } else if (f > 1.0f) {
                        f = 1.0f;
                    } else if (f < -1.0f) {
                        f = -1.0f;
                    }
                    pcmChunk[i] = (short) (f * 32767.0f);
                }
                int written = track.write(pcmChunk, 0, len);
                if (written < 0) {
                    return false;
                }
                offset += len;
            }

            if (mySeq == playbackSeq.get()) {
                // Garante reprodução do final do buffer antes de sinalizar término
                short[] silencePad = new short[1024];
                track.write(silencePad, 0, silencePad.length);
                finishedNaturally = (mySeq == playbackSeq.get());
            }
        } finally {
            synchronized (trackLock) {
                if (activeTrack == track) {
                    activeTrack = null;
                }
            }
            try {
                if (track.getPlayState() == AudioTrack.PLAYSTATE_PLAYING) {
                    track.stop();
                }
            } catch (Exception ignored) {}
            try {
                track.release();
            } catch (Exception ignored) {}
        }

        return finishedNaturally;
    }

    private void stopActiveAudioTrack() {
        AudioTrack track;
        synchronized (trackLock) {
            track = activeTrack;
            activeTrack = null;
        }
        if (track != null) {
            try { track.pause(); } catch (Exception ignored) {}
            try { track.flush(); } catch (Exception ignored) {}
            try { track.stop(); } catch (Exception ignored) {}
        }
    }

    private void notifyDone(String utteranceId) {
        if (callback != null) {
            callback.onUtteranceDone(utteranceId);
        }
    }

    private void notifyError(String utteranceId, String message) {
        if (callback != null) {
            callback.onUtteranceError(utteranceId, message);
        }
    }
}

// FIM KokoroTtsEngine.java
