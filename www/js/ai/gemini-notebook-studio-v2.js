/**
 * Extensões do Estúdio do Notebook v2:
 * 1. 4 novos geradores estruturados: Mapa Mental, Flashcards, Quiz com gabarito e
 *    Roteiro de Podcast em 2 vozes (Apresentador A & B).
 * 2. Player TTS local em 2 vozes usando `window.speechSynthesis` (Play / Pausar / Parar + velocidade).
 * 3. Formatador de citações clicáveis `[Fonte N]` e `[Fonte N, pág. X]`.
 */

export const NOTEBOOK_STUDIO_V2_PRESETS = Object.freeze([
  {
    id: 'mindmap',
    title: 'Mapa Mental',
    sub: 'Constrói árvore hierárquica dos conceitos, ramificações, subtemas e conexões entre as fontes marcadas.',
    prompt: [
      'Crie um **Mapa Mental Estruturado** cobrindo todas as fontes marcadas deste caderno.',
      'Use estrutura hierárquica clara em Markdown com:',
      '- **Tema Central** no topo;',
      '- **4 a 6 Ramos Principais** (##), cada um com sub-ramos (bullet points aninhados) e citações [Fonte N];',
      '- Ao final, uma seção **Conexões Cruzadas** mostrando como os ramos se ligam entre si.'
    ].join('\n')
  },
  {
    id: 'flashcards',
    title: 'Flashcards de Revisão',
    sub: 'Gera 12 cartões frente/verso (Pergunta → Resposta objetiva + [Fonte N]) para memorização ativa.',
    prompt: [
      'Gere **12 Flashcards de Revisão** ancorados exclusivamente nas fontes marcadas deste caderno.',
      'Para cada cartão, use exatamente este formato:',
      '**Cartão N — Frente:** pergunta direta ou conceito-chave',
      '**Verso:** resposta clara, concisa e fiel ao texto com [Fonte N].'
    ].join('\n')
  },
  {
    id: 'quiz',
    title: 'Quiz de Fixação',
    sub: 'Cria 8 questões de múltipla escolha (A–D) com gabarito comentado e referência às fontes.',
    prompt: [
      'Crie um **Quiz de Fixação** com **8 questões de múltipla escolha** (alternativas A, B, C e D) baseado exclusivamente nas fontes marcadas.',
      'Misture perguntas conceituais, de aplicação e de comparação entre as fontes.',
      'Coloque todas as 8 questões primeiro e, ao final, uma seção **Gabarito Comentado** indicando a alternativa correta e justificando brevemente com [Fonte N].'
    ].join('\n')
  },
  {
    id: 'podcast_script',
    title: 'Podcast 2 Vozes (TTS)',
    sub: 'Roteiro conversacional natural entre 2 apresentadores pronto para ouvir no player TTS em 2 vozes.',
    prompt: [
      'Escreva um **Roteiro de Podcast Conversacional em 2 Vozes** (duração de leitura ~4 a 6 minutos) apresentando e debatendo os pontos mais ricos das fontes marcadas.',
      'REGRAS OBRIGATÓRIAS DE FORMATAÇÃO PARA O PLAYER TTS:',
      '1. Comece CADA fala em uma nova linha usando exatamente `A:` (Apresentador 1 — condutor didático) ou `B:` (Apresentador 2 — comentarista crítico/curioso).',
      '2. Escreva em português do Brasil natural, fluido e claro para leitura em voz alta (evite tabelas ou markdown pesado nas falas).',
      '3. Sempre cite naturalmente a origem no texto ou ao final da frase com [Fonte N].',
      '4. Inclua abertura envolvente, 3 a 4 blocos de aprofundamento e conclusão prática.'
    ].join('\n')
  }
]);

/**
 * Converte marcadores `[Fonte N]` ou `[Fonte N, pág. X]` em botões clicáveis
 * no HTML já renderizado de respostas e notas do Notebook.
 */
export function linkifyNotebookCitations(renderedHtml) {
  const html = String(renderedHtml || '');
  if (!html) return '';
  return html.replace(
    /\[Fonte\s+(\d+)(?:\s*,\s*p[áa]g\.?\s*(\d+))?\]/gi,
    (match, numStr, pageStr) => {
      const idx = Number(numStr) || 1;
      const pageAttr = pageStr ? ` data-nb-cite-page="${Number(pageStr)}"` : '';
      return `<button type="button" class="nb-cite-chip" data-nb-cite-idx="${idx}"${pageAttr} title="Abrir Fonte ${idx}${pageStr ? ` (pág. ${pageStr})` : ''}">${match}</button>`;
    }
  );
}

/**
 * Extrai linhas de diálogo `A:` / `B:` de um roteiro de podcast (ou divide em parágrafos
 * alternados caso o texto venha em formato livre).
 */
export function parsePodcastDialogueLines(rawText) {
  const lines = String(rawText || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const out = [];
  for (const ln of lines) {
    const m = ln.match(/^(?:\*\*)?\s*([AB]|Apresentador\s*[12]|Voz\s*[12])\s*(?:\*\*)?\s*:\s*(.+)$/i);
    if (m) {
      const speakerRaw = m[1].toUpperCase();
      const speaker = (speakerRaw.startsWith('B') || speakerRaw.endsWith('2')) ? 'B' : 'A';
      const cleanSpeech = cleanTextForSpeech(m[2]);
      if (cleanSpeech) out.push({ speaker, text: cleanSpeech });
    }
  }

  if (out.length > 0) return out;

  // Fallback: alterna parágrafos comuns entre voz A e voz B
  let toggle = 'A';
  for (const ln of lines) {
    if (ln.startsWith('#')) continue;
    const cleanSpeech = cleanTextForSpeech(ln);
    if (cleanSpeech.length >= 12) {
      out.push({ speaker: toggle, text: cleanSpeech });
      toggle = toggle === 'A' ? 'B' : 'A';
    }
  }
  return out;
}

function cleanTextForSpeech(raw) {
  return String(raw || '')
    .replace(/\[Fonte\s+\d+(?:\s*,\s*p[áa]g\.?\s*\d+)?\]/gi, '')
    .replace(/[*_`#>~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isPodcastTtsSupported() {
  return typeof window !== 'undefined' &&
    typeof window.speechSynthesis !== 'undefined' &&
    typeof window.SpeechSynthesisUtterance !== 'undefined';
}

/**
 * Cria um player TTS em 2 vozes (pt-BR) sobre `window.speechSynthesis`.
 * Usa duas vozes pt-BR distintas quando disponíveis no Android ou diferencia
 * automaticamente o timbre (pitch) entre Apresentador A e Apresentador B.
 */
export function createPodcastTtsPlayer({ onStateChange = () => {} } = {}) {
  let queue = [];
  let currentIndex = -1;
  let status = 'idle'; // 'idle' | 'playing' | 'paused'
  let rate = 1.05;

  function emit() {
    onStateChange({
      status,
      currentIndex,
      total: queue.length,
      rate,
      currentLine: currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null
    });
  }

  function pickTwoPtBrVoices() {
    if (!isPodcastTtsSupported()) return [null, null];
    const voices = window.speechSynthesis.getVoices() || [];
    const ptBr = voices.filter((v) => /pt[-_]?br/i.test(v.lang || ''));
    const ptAny = ptBr.length ? ptBr : voices.filter((v) => /^pt/i.test(v.lang || ''));
    if (ptAny.length >= 2) return [ptAny[0], ptAny[1]];
    if (ptAny.length === 1) return [ptAny[0], ptAny[0]];
    return [null, null];
  }

  function speakAt(idx) {
    if (!isPodcastTtsSupported()) return;
    if (idx < 0 || idx >= queue.length) {
      status = 'idle';
      currentIndex = -1;
      emit();
      return;
    }

    currentIndex = idx;
    status = 'playing';
    emit();

    const line = queue[idx];
    const [voiceA, voiceB] = pickTwoPtBrVoices();
    const utt = new window.SpeechSynthesisUtterance(line.text);
    utt.lang = 'pt-BR';
    utt.rate = rate;

    if (line.speaker === 'B') {
      if (voiceB) utt.voice = voiceB;
      utt.pitch = (voiceA && voiceB && voiceA.name !== voiceB.name) ? 1.0 : 1.16;
    } else {
      if (voiceA) utt.voice = voiceA;
      utt.pitch = (voiceA && voiceB && voiceA.name !== voiceB.name) ? 1.0 : 0.92;
    }

    utt.onend = () => {
      if (status === 'playing' && currentIndex === idx) {
        speakAt(idx + 1);
      }
    };
    utt.onerror = () => {
      if (status === 'playing' && currentIndex === idx) {
        status = 'idle';
        currentIndex = -1;
        emit();
      }
    };

    window.speechSynthesis.speak(utt);
  }

  function play(rawText, { startIndex = 0 } = {}) {
    if (!isPodcastTtsSupported()) return false;
    stop();
    queue = parsePodcastDialogueLines(rawText);
    if (!queue.length) return false;
    speakAt(Math.max(0, Math.min(queue.length - 1, startIndex)));
    return true;
  }

  function pause() {
    if (!isPodcastTtsSupported() || status !== 'playing') return;
    window.speechSynthesis.cancel();
    status = 'paused';
    emit();
  }

  function resume() {
    if (!isPodcastTtsSupported() || status !== 'paused') return;
    const target = currentIndex >= 0 ? currentIndex : 0;
    speakAt(target);
  }

  function stop() {
    if (isPodcastTtsSupported()) {
      try { window.speechSynthesis.cancel(); } catch (e) { /* noop */ }
    }
    status = 'idle';
    currentIndex = -1;
    emit();
  }

  function setRate(nextRate) {
    const clean = Math.max(0.75, Math.min(1.75, Number(nextRate) || 1.05));
    rate = clean;
    if (status === 'playing' && currentIndex >= 0) {
      const idx = currentIndex;
      window.speechSynthesis.cancel();
      speakAt(idx);
    } else {
      emit();
    }
  }

  return {
    play,
    pause,
    resume,
    stop,
    setRate,
    getState: () => ({ status, currentIndex, total: queue.length, rate })
  };
}

// FIM gemini-notebook-studio-v2.js
