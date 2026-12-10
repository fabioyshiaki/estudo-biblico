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
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Motor neural VITS / Piper 100% offline em Português do Brasil via sherpa-onnx (.aar) + AudioTrack.
 * - Muito mais leve e rápido na CPU do que o Kokoro-82M, ideal para leitura contínua de capítulos.
 * - Busca automaticamente vozes instaladas em /storage/emulated/0/EstudoBiblico/Vozes/piper/
 *   (aceita tanto arquivos soltos na pasta quanto subpastas de cada voz, ex.: vits-piper-pt_BR-faber-medium/).
 * - Reaproveita o espeak-ng-data da própria pasta do modelo ou, se ausente, o espeak-ng-data
 *   já existente em EstudoBiblico/Vozes/kokoro/ para não precisar duplicar arquivos.
 */
public class PiperTtsEngine {

    public static final String VOICE_PREFIX = "piper:";

    private final Context appContext;
    private final NativeTtsEngine.EventCallback callback;
    private final ExecutorService synthExecutor = Executors.newSingleThreadExecutor();
    private final AtomicLong playbackSeq = new AtomicLong(0L);
    private final Object initLock = new Object();
    private final Object trackLock = new Object();

    private volatile Object offlineTtsInstance = null;
    private volatile String loadedModelFilePath = "";
    private volatile int detectedNumSpeakers = 1;
    private volatile int detectedSampleRate = 22050;
    private volatile AudioTrack activeTrack = null;

    public static final class PiperVoiceSlot {
        public final String id;
        public final String label;
        public final File modelFile;
        public final File tokensFile;
        public final File espeakDir;
        public final File lexiconFile;

        public PiperVoiceSlot(
            String id,
            String label,
            File modelFile,
            File tokensFile,
            File espeakDir,
            File lexiconFile
        ) {
            this.id = id;
            this.label = label;
            this.modelFile = modelFile;
            this.tokensFile = tokensFile;
            this.espeakDir = espeakDir;
            this.lexiconFile = lexiconFile;
        }
    }

    public PiperTtsEngine(Context context, NativeTtsEngine.EventCallback callback) {
        this.appContext = context.getApplicationContext();
        this.callback = callback;
    }

    public File getExpectedBaseDir() {
        File root = new File(Environment.getExternalStorageDirectory(), "EstudoBiblico");
        return new File(new File(root, "Vozes"), "piper");
    }

    public String getExpectedBaseDirPath() {
        return getExpectedBaseDir().getAbsolutePath();
    }

    public boolean isSherpaLibraryAvailable() {
        try {
            Class.forName("com.k2fsa.sherpa.onnx.OfflineTts");
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    public boolean hasAnyVoiceInstalled() {
        return isSherpaLibraryAvailable() && !discoverVoices().isEmpty();
    }

    public void appendVoicesTo(JSArray target) {
        if (target == null || !isSherpaLibraryAvailable()) return;
        List<PiperVoiceSlot> slots = discoverVoices();
        for (PiperVoiceSlot slot : slots) {
            JSObject obj = new JSObject();
            obj.put("name", VOICE_PREFIX + slot.id);
            obj.put("label", slot.label);
            obj.put("locale", "pt-BR");
            obj.put("offline", true);
            obj.put("quality", 480);
            obj.put("engine", "piper");
            target.put(obj);
        }
    }

    public List<PiperVoiceSlot> discoverVoices() {
        List<PiperVoiceSlot> list = new ArrayList<>();
        File base = getExpectedBaseDir();
        if (!base.exists() || !base.isDirectory()) {
            return list;
        }

        // 1. Verifica vozes diretamente dentro de EstudoBiblico/Vozes/piper/
        collectVoicesInDir(base, "", list);

        // 2. Verifica subpastas (ex.: EstudoBiblico/Vozes/piper/vits-piper-pt_BR-faber-medium/)
        File[] children = base.listFiles();
        if (children != null) {
            for (File child : children) {
                if (child == null || !child.isDirectory()) continue;
                if ("espeak-ng-data".equalsIgnoreCase(child.getName())) continue;
                collectVoicesInDir(child, child.getName(), list);
            }
        }

        list.sort(Comparator.comparing(a -> a.label.toLowerCase(Locale.ROOT)));
        return list;
    }

    private void collectVoicesInDir(File dir, String folderHint, List<PiperVoiceSlot> out) {
        if (dir == null || !dir.exists() || !dir.isDirectory()) return;
        File tokens = new File(dir, "tokens.txt");
        if (!tokens.exists() || !tokens.isFile() || !tokens.canRead()) return;

        File espeak = resolveEspeakDataDir(dir);
        if (espeak == null) return;

        File lexicon = new File(dir, "lexicon.txt");
        File validLexicon = (lexicon.exists() && lexicon.isFile() && lexicon.canRead()) ? lexicon : null;

        File[] files = dir.listFiles();
        if (files == null) return;
        for (File f : files) {
            if (f == null || !f.isFile() || !f.canRead()) continue;
            String low = f.getName().toLowerCase(Locale.ROOT);
            if (!low.endsWith(".onnx")) continue;

            String id = folderHint.isEmpty()
                ? f.getName()
                : (folderHint + "/" + f.getName());
            String friendly = buildFriendlyPiperLabel(f.getName(), folderHint);
            out.add(new PiperVoiceSlot(id, friendly, f, tokens, espeak, validLexicon));
        }
    }

    private String buildFriendlyPiperLabel(String fileName, String folderHint) {
        String raw = (!folderHint.isEmpty() ? folderHint : fileName)
            .replace(".onnx", "")
            .replace("vits-piper-", "")
            .replace("pt_BR-", "")
            .replace("pt-BR-", "")
            .replace('_', ' ')
            .replace('-', ' ')
            .trim();

        if (raw.isEmpty()) {
            raw = "PT-BR";
        } else {
            String[] words = raw.split("\\s+");
            StringBuilder sb = new StringBuilder();
            for (String w : words) {
                if (w.isEmpty()) continue;
                if (sb.length() > 0) sb.append(' ');
                sb.append(Character.toUpperCase(w.charAt(0)));
                if (w.length() > 1) {
                    sb.append(w.substring(1).toLowerCase(Locale.ROOT));
                }
            }
            raw = sb.toString();
        }
        return "Piper Rápido • " + raw + " (PT-BR • Offline)";
    }

    private File resolveEspeakDataDir(File dir) {
        File[] candidates = new File[] {
            new File(dir, "espeak-ng-data"),
            new File(new File(dir, "espeak-ng-data"), "espeak-ng-data"),
            new File(getExpectedBaseDir(), "espeak-ng-data"),
            new File(new File(getExpectedBaseDir(), "espeak-ng-data"), "espeak-ng-data"),
            new File(new File(getExpectedBaseDir().getParentFile(), "kokoro"), "espeak-ng-data"),
            new File(
                new File(new File(getExpectedBaseDir().getParentFile(), "kokoro"), "kokoro-multi-lang-v1_0"),
                "espeak-ng-data"
            )
        };
        for (File c : candidates) {
            if (c != null && c.exists() && c.isDirectory() && new File(c, "phontab").exists()) {
                return c;
            }
        }
        return null;
    }

    private PiperVoiceSlot resolveSlotByVoiceName(String voiceName) {
        List<PiperVoiceSlot> slots = discoverVoices();
        if (slots.isEmpty()) return null;

        if (voiceName != null && voiceName.startsWith(VOICE_PREFIX)) {
            String requestedId = voiceName.substring(VOICE_PREFIX.length()).trim();
            for (PiperVoiceSlot s : slots) {
                if (s.id.equals(requestedId)) {
                    return s;
                }
            }
        }
        return slots.get(0);
    }

    public JSObject speak(final String text, final String voiceName, final float rate, final String utteranceId) {
        JSObject out = new JSObject();
        final String clean = sanitizeTextForPiper(text);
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

        final PiperVoiceSlot slot = resolveSlotByVoiceName(voiceName);
        if (slot == null) {
            out.put("ok", false);
            out.put("error", "Nenhuma voz Piper PT-BR encontrada em " + getExpectedBaseDirPath());
            return out;
        }

        final String uid = (utteranceId != null && !utteranceId.trim().isEmpty())
            ? utteranceId.trim()
            : ("piper_" + UUID.randomUUID().toString());
        final float safeSpeed = Math.max(0.55f, Math.min(2.0f, rate));
        final long mySeq = playbackSeq.incrementAndGet();

        stopActiveAudioTrack();

        synthExecutor.execute(() -> {
            if (mySeq != playbackSeq.get()) return;
            try {
                Object tts = ensureInitialized(slot);
                if (mySeq != playbackSeq.get()) return;

                Object generatedAudio = invokeGenerate(tts, clean, 0, safeSpeed);
                if (mySeq != playbackSeq.get()) return;

                float[] samples = generatedAudio != null ? extractSamples(generatedAudio) : null;
                int sampleRate = generatedAudio != null ? extractSampleRate(generatedAudio) : 0;

                if (samples == null || samples.length == 0) {
                    notifyError(
                        uid,
                        "Áudio vazio no Piper (sr=" + detectedSampleRate
                            + ", spk=" + detectedNumSpeakers
                            + ", arq=" + slot.modelFile.getName() + ")."
                    );
                    return;
                }

                int effectiveRate = sampleRate > 0
                    ? sampleRate
                    : (detectedSampleRate > 0 ? detectedSampleRate : 22050);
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
                    notifyError(uid, "Erro no Piper TTS: " + msg);
                }
            }
        });

        out.put("ok", true);
        out.put("utteranceId", uid);
        out.put("engine", "piper");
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
            loadedModelFilePath = "";
        }
    }

    private Object ensureInitialized(PiperVoiceSlot slot) throws Exception {
        String absModel = slot.modelFile.getAbsolutePath();
        synchronized (initLock) {
            if (offlineTtsInstance != null && absModel.equals(loadedModelFilePath)) {
                return offlineTtsInstance;
            }

            releaseLoadedInstanceLocked();

            Class<?> vitsCfgCls = Class.forName("com.k2fsa.sherpa.onnx.OfflineTtsVitsModelConfig");
            Object vitsCfg = instantiateKotlinConfig(vitsCfgCls);
            invokeRequiredSetter(vitsCfg, "setModel", absModel);
            invokeRequiredSetter(vitsCfg, "setTokens", slot.tokensFile.getAbsolutePath());
            invokeRequiredSetter(vitsCfg, "setDataDir", slot.espeakDir.getAbsolutePath());
            invokeSetterIfPresent(
                vitsCfg,
                "setLexicon",
                slot.lexiconFile != null ? slot.lexiconFile.getAbsolutePath() : ""
            );
            invokeSetterIfPresent(vitsCfg, "setDictDir", "");
            invokeSetterIfPresent(vitsCfg, "setNoiseScale", 0.667f);
            invokeSetterIfPresent(vitsCfg, "setNoiseScaleW", 0.8f);
            invokeSetterIfPresent(vitsCfg, "setLengthScale", 1.0f);

            Class<?> modelCfgCls = Class.forName("com.k2fsa.sherpa.onnx.OfflineTtsModelConfig");
            Object modelCfg = instantiateKotlinConfig(modelCfgCls);
            invokeRequiredSetter(modelCfg, "setVits", vitsCfg);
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
                throw new IllegalStateException(
                    "Falha ao inicializar voz Piper (" + slot.modelFile.getName() + ", sr=" + sr + ", spk=" + numSpk + ")."
                );
            }

            detectedSampleRate = sr;
            detectedNumSpeakers = numSpk;
            offlineTtsInstance = ttsObj;
            loadedModelFilePath = absModel;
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

    private static String sanitizeTextForPiper(String raw) {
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

// FIM PiperTtsEngine.java
