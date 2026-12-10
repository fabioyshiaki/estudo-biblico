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
 * - Carrega os arquivos do modelo em modo somente leitura a partir de:
 *   /storage/emulated/0/EstudoBiblico/Vozes/kokoro/ (ou subpasta extraída como kokoro-multi-lang-v1_0/).
 * - Mantém dictDir e lexicon vazios ("") para ativar o frontend espeak-ng em Português (pt-br / pt),
 *   evitando a falha de validação do sherpa-onnx quando a pasta dict/ chinesa existe no pacote.
 * - Valida sampleRate e numSpeakers imediatamente após instanciar o OfflineTts para evitar falhas silenciosas.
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
    private volatile String loadedModelFileName = "";
    private volatile String loadedLang = "pt-br";
    private volatile int detectedNumSpeakers = 53;
    private volatile int detectedSampleRate = 24000;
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

    private File resolveEspeakDataDir(File dir) {
        if (dir == null || !dir.exists() || !dir.isDirectory()) return null;
        File direct = new File(dir, "espeak-ng-data");
        if (direct.exists() && direct.isDirectory()) {
            if (new File(direct, "phontab").exists()) {
                return direct;
            }
            File nested = new File(direct, "espeak-ng-data");
            if (nested.exists() && nested.isDirectory() && new File(nested, "phontab").exists()) {
                return nested;
            }
            return direct;
        }
        return null;
    }

    private String detectPreferredPtLang(File espeakDir) {
        if (espeakDir != null && espeakDir.isDirectory()) {
            File roaDir = new File(new File(espeakDir, "lang"), "roa");
            if (new File(roaDir, "pt-BR").exists() || new File(roaDir, "pt-br").exists()) {
                return "pt-br";
            }
            if (new File(roaDir, "pt").exists()) {
                return "pt";
            }
        }
        return "pt-br";
    }

    private boolean isValidKokoroDir(File dir) {
        if (dir == null || !dir.exists() || !dir.isDirectory()) return false;
        File model = findOnnxModelFile(dir);
        File voices = new File(dir, "voices.bin");
        File tokens = new File(dir, "tokens.txt");
        File espeak = resolveEspeakDataDir(dir);
        return model != null
            && voices.exists() && voices.isFile() && voices.canRead()
            && tokens.exists() && tokens.isFile() && tokens.canRead()
            && espeak != null;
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
                Object tts = ensureInitialized(null, false);
                if (mySeq != playbackSeq.get()) return;

                int sid = resolveSpeakerId(voiceName, detectedNumSpeakers);
                Object generatedAudio = invokeGenerate(tts, clean, sid, safeSpeed);
                if (mySeq != playbackSeq.get()) return;

                float[] samples = generatedAudio != null ? extractSamples(generatedAudio) : null;
                int sampleRate = generatedAudio != null ? extractSampleRate(generatedAudio) : 0;

                // Se pt-br retornar vazio nesta versão do espeak-ng-data, tenta automaticamente com lang="pt"
                if ((samples == null || samples.length == 0) && "pt-br".equalsIgnoreCase(loadedLang)) {
                    tts = ensureInitialized("pt", true);
                    if (mySeq != playbackSeq.get()) return;
                    sid = resolveSpeakerId(voiceName, detectedNumSpeakers);
                    generatedAudio = invokeGenerate(tts, clean, sid, safeSpeed);
                    if (mySeq != playbackSeq.get()) return;
                    samples = generatedAudio != null ? extractSamples(generatedAudio) : null;
                    sampleRate = generatedAudio != null ? extractSampleRate(generatedAudio) : 0;
                }

                if (samples == null || samples.length == 0) {
                    notifyError(
                        uid,
                        "Áudio vazio no Kokoro-82M (sr=" + detectedSampleRate
                            + ", spk=" + detectedNumSpeakers
                            + ", sid=" + sid
                            + ", lang=" + loadedLang
                            + ", arq=" + loadedModelFileName + ")."
                    );
                    return;
                }

                int effectiveRate = sampleRate > 0
                    ? sampleRate
                    : (detectedSampleRate > 0 ? detectedSampleRate : 24000);
                boolean completed = playPcmSamples(samples, effectiveRate, mySeq);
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
            releaseLoadedInstanceLocked();
        }
    }

    private void releaseLoadedInstanceLocked() {
        if (offlineTtsInstance != null) {
            try {
                Method rel = offlineTtsInstance.getClass().getMethod("release");
                rel.invoke(offlineTtsInstance);
            } catch (Throwable ignored) {}
            offlineTtsInstance = null;
            loadedModelDirPath = "";
            loadedModelFileName = "";
        }
    }

    private Object ensureInitialized(String langOverride, boolean forceReload) throws Exception {
        File dir = resolveModelDir();
        if (dir == null) {
            throw new IllegalStateException("Pasta do modelo Kokoro não encontrada em " + getExpectedBaseDirPath());
        }
        String absDir = dir.getAbsolutePath();
        File espeakDir = resolveEspeakDataDir(dir);
        if (espeakDir == null || !new File(espeakDir, "phontab").exists()) {
            throw new IllegalStateException(
                "Pasta espeak-ng-data incompleta (arquivo phontab ausente) em " + absDir
            );
        }

        String targetLang = (langOverride != null && !langOverride.trim().isEmpty())
            ? langOverride.trim()
            : detectPreferredPtLang(espeakDir);

        synchronized (initLock) {
            if (!forceReload
                && offlineTtsInstance != null
                && absDir.equals(loadedModelDirPath)
                && targetLang.equalsIgnoreCase(loadedLang)) {
                return offlineTtsInstance;
            }

            releaseLoadedInstanceLocked();

            File modelFile = findOnnxModelFile(dir);
            if (modelFile == null) {
                throw new IllegalStateException("Arquivo model.onnx ausente em " + absDir);
            }
            File voicesFile = new File(dir, "voices.bin");
            File tokensFile = new File(dir, "tokens.txt");

            Class<?> kokoroCfgCls = Class.forName("com.k2fsa.sherpa.onnx.OfflineTtsKokoroModelConfig");
            Object kokoroCfg = instantiateKotlinConfig(kokoroCfgCls);
            invokeRequiredSetter(kokoroCfg, "setModel", modelFile.getAbsolutePath());
            invokeRequiredSetter(kokoroCfg, "setVoices", voicesFile.getAbsolutePath());
            invokeRequiredSetter(kokoroCfg, "setTokens", tokensFile.getAbsolutePath());
            invokeRequiredSetter(kokoroCfg, "setDataDir", espeakDir.getAbsolutePath());
            invokeSetterIfPresent(kokoroCfg, "setLang", targetLang);
            invokeSetterIfPresent(kokoroCfg, "setLengthScale", 1.0f);
            // Crítico para PT-BR: dictDir e lexicon DEVEM permanecer vazios para usar espeak-ng
            invokeSetterIfPresent(kokoroCfg, "setDictDir", "");
            invokeSetterIfPresent(kokoroCfg, "setLexicon", "");

            Class<?> modelCfgCls = Class.forName("com.k2fsa.sherpa.onnx.OfflineTtsModelConfig");
            Object modelCfg = instantiateKotlinConfig(modelCfgCls);
            invokeRequiredSetter(modelCfg, "setKokoro", kokoroCfg);
            int threads = Math.max(2, Math.min(4, Runtime.getRuntime().availableProcessors() / 2));
            invokeSetterIfPresent(modelCfg, "setNumThreads", threads);
            invokeSetterIfPresent(modelCfg, "setProvider", "cpu");
            invokeSetterIfPresent(modelCfg, "setDebug", false);

            Class<?> ttsCfgCls = Class.forName("com.k2fsa.sherpa.onnx.OfflineTtsConfig");
            Object ttsCfg = instantiateKotlinConfig(ttsCfgCls);
            invokeRequiredSetter(ttsCfg, "setModel", modelCfg);
            invokeSetterIfPresent(ttsCfg, "setMaxNumSentences", 1);

            Class<?> ttsCls = Class.forName("com.k2fsa.sherpa.onnx.OfflineTts");
            Constructor<?> ctor = ttsCls.getConstructor(AssetManager.class, ttsCfgCls);
            Object ttsObj = ctor.newInstance((AssetManager) null, ttsCfg);

            int sr = queryIntGetter(ttsObj, new String[] { "sampleRate", "getSampleRate" });
            int numSpk = queryIntGetter(ttsObj, new String[] { "numSpeakers", "getNumSpeakers" });

            if (sr <= 0 || numSpk <= 0) {
                try {
                    ttsObj.getClass().getMethod("release").invoke(ttsObj);
                } catch (Throwable ignored) {}
                long modelMb = Math.round(modelFile.length() / (1024.0 * 1024.0));
                throw new IllegalStateException(
                    "Falha ao inicializar Kokoro-82M no sherpa-onnx (sr=" + sr
                        + ", spk=" + numSpk
                        + ", lang=" + targetLang
                        + ", arq=" + modelFile.getName() + " [" + modelMb + "MB])."
                );
            }

            detectedSampleRate = sr;
            detectedNumSpeakers = numSpk;
            offlineTtsInstance = ttsObj;
            loadedModelDirPath = absDir;
            loadedModelFileName = modelFile.getName();
            loadedLang = targetLang;
            return ttsObj;
        }
    }

    private static Object instantiateKotlinConfig(Class<?> cls) throws Exception {
        try {
            Constructor<?> noArg = cls.getDeclaredConstructor();
            noArg.setAccessible(true);
            return noArg.newInstance();
        } catch (NoSuchMethodException ignored) {
            for (Constructor<?> c : cls.getDeclaredConstructors()) {
                Class<?>[] pTypes = c.getParameterTypes();
                if (pTypes.length >= 2
                    && pTypes[pTypes.length - 1].getName().endsWith("DefaultConstructorMarker")
                    && pTypes[pTypes.length - 2] == int.class) {
                    Object[] args = new Object[pTypes.length];
                    for (int i = 0; i < pTypes.length - 2; i++) {
                        args[i] = defaultValueFor(pTypes[i]);
                    }
                    args[pTypes.length - 2] = -1;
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

    private static void invokeRequiredSetter(Object target, String methodName, Object value) throws Exception {
        if (!invokeSetterIfPresent(target, methodName, value)) {
            throw new NoSuchMethodException(
                "Setter obrigatório não encontrado: " + target.getClass().getSimpleName() + "." + methodName
            );
        }
    }

    private static boolean invokeSetterIfPresent(Object target, String methodName, Object value) {
        if (target == null || methodName == null) return false;
        for (Method m : target.getClass().getMethods()) {
            if (!methodName.equals(m.getName())) continue;
            Class<?>[] params = m.getParameterTypes();
            if (params.length != 1) continue;
            if (isAssignable(params[0], value)) {
                try {
                    m.invoke(target, value);
                    return true;
                } catch (Throwable ignored) {
                    return false;
                }
            }
        }
        return false;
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

    private static int queryIntGetter(Object target, String[] candidates) {
        if (target == null || candidates == null) return 0;
        for (String name : candidates) {
            try {
                Method m = target.getClass().getMethod(name);
                if (m.getParameterTypes().length != 0) continue;
                Object res = m.invoke(target);
                if (res instanceof Number) {
                    return ((Number) res).intValue();
                }
            } catch (Throwable ignored) {}
        }
        return 0;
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
        return queryIntGetter(audioObj, new String[] { "getSampleRate", "sampleRate" });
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
            .replace("\u00AD", "")
            .replaceAll("[\\u200B-\\u200D\\uFEFF]", "")
            .replace('—', ',')
            .replace('–', ',')
            .replace('“', '"')
            .replace('”', '"')
            .replace('‘', '\'')
            .replace('’', '\'')
            .replaceAll("[*_`#<>\\[\\]|•●▪▫►▸]", " ")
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
