/**
 * Classificador em Lote pela IA Gemini para arquivos pendentes em `EstudoBiblico/Download/`.
 * - Nunca faz requisições 1 a 1: agrupa automaticamente arquivos pela mesma subpasta + extensão
 *   (ex.: 1.200 arquivos `.xml` em uma subpasta viram 1 único grupo) e envia até 150 grupos
 *   em uma única chamada à API Gemini, minimizando ao máximo o gasto de cota gratuita.
 * - Usa a cascata de modelos gratuitos já configurada no aplicativo (`resolveGeminiRoute` +
 *   `callGeminiGenerateContent`) e valida rigorosamente toda `destinationKey` devolvida pela IA.
 */

import { hasGeminiApiKey, getGeminiConfig } from './gemini-config.js';
import { resolveGeminiRoute } from './gemini-router.js';
import { callGeminiGenerateContent } from './gemini-client.js';

export const MAX_GROUPS_PER_AI_REQUEST = 150;

function extractRelativeFolder(relativePath, fallbackName) {
  const rel = String(relativePath || fallbackName || '').replace(/\\/g, '/').trim();
  const idx = rel.lastIndexOf('/');
  return idx > 0 ? rel.slice(0, idx) : '(raiz de Download)';
}

function normalizeExt(item) {
  const raw = String((item && item.extension) || '').trim().toLowerCase();
  if (raw) return raw;
  const name = String((item && item.name) || '');
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot).toLowerCase() : '(sem extensão)';
}

function formatSizeCompact(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/**
 * Agrupa uma lista potencialmente grande (ex.: 2.000+ arquivos) em grupos compactos
 * por `(subpasta + extensão)` para exibição limpa na UI e classificação em lote pela IA.
 * Arquivos únicos na raiz permanecem como grupos de 1 item; coleções repetitivas viram 1 grupo.
 */
export function buildInboxFileGroups(unrecognizedList = []) {
  const list = Array.isArray(unrecognizedList) ? unrecognizedList : [];
  const map = new Map();

  for (const item of list) {
    if (!item || !item.path) continue;
    const folder = extractRelativeFolder(item.relativePath, item.name);
    const ext = normalizeExt(item);
    const isRoot = folder === '(raiz de Download)';

    // Na raiz, agrupa apenas se houver muitos arquivos da mesma extensão ou se for extensão auxiliar;
    // em subpastas, sempre agrupa por (subpasta + extensão).
    const key = isRoot
      ? `root::${ext}::${String(item.name || '').toLowerCase()}`
      : `dir::${folder.toLowerCase()}::${ext}`;

    let grp = map.get(key);
    if (!grp) {
      grp = {
        groupId: '',
        folder,
        extension: ext,
        isRoot,
        items: [],
        totalBytes: 0,
        samples: []
      };
      map.set(key, grp);
    }
    grp.items.push(item);
    grp.totalBytes += Number(item.sizeBytes) || 0;
    if (grp.samples.length < 4 && item.name) {
      grp.samples.push(String(item.name));
    }
  }

  // Se ainda houver muitos itens soltos na raiz com a mesma extensão (> 120 grupos),
  // condensa também a raiz por extensão para garantir no máximo 1–2 requisições.
  let groups = Array.from(map.values());
  if (groups.length > MAX_GROUPS_PER_AI_REQUEST) {
    const compacted = new Map();
    for (const grp of groups) {
      const cKey = `${grp.folder.toLowerCase()}::${grp.extension}`;
      let target = compacted.get(cKey);
      if (!target) {
        target = {
          groupId: '',
          folder: grp.folder,
          extension: grp.extension,
          isRoot: grp.isRoot,
          items: [],
          totalBytes: 0,
          samples: []
        };
        compacted.set(cKey, target);
      }
      for (const it of grp.items) {
        target.items.push(it);
        target.totalBytes += Number(it.sizeBytes) || 0;
        if (target.samples.length < 4 && it.name) {
          target.samples.push(String(it.name));
        }
      }
    }
    groups = Array.from(compacted.values());
  }

  // Ordena pelos maiores grupos primeiro (prioriza resolver milhares de arquivos logo no topo)
  groups.sort((a, b) => {
    if (b.items.length !== a.items.length) return b.items.length - a.items.length;
    return a.folder.localeCompare(b.folder, 'pt-BR', { sensitivity: 'base' });
  });

  return groups.map((g, idx) => ({
    ...g,
    groupId: `G${idx + 1}`,
    count: g.items.length,
    title: g.items.length === 1
      ? String(g.items[0].name || 'Arquivo')
      : `${g.items.length}× arquivos ${g.extension} em ${g.folder}`
  }));
}

function buildSystemPrompt(destinations = []) {
  const destLines = destinations
    .map((d) => `- "${d.key}": ${d.label} (${d.relativePath})`)
    .join('\n');

  return [
    'Você é o classificador automático de arquivos do aplicativo Android "Estudo Bíblico".',
    'Sua tarefa é decidir em LOTE o destino de arquivos ou grupos de arquivos pendentes na pasta EstudoBiblico/Download.',
    '',
    'Ações permitidas para cada item/grupo:',
    '1. "move": mover para uma das chaves de destino válidas abaixo (somente quando tiver boa certeza do propósito).',
    '2. "delete": excluir sobras desnecessárias de repositórios GitHub, arquivos de build/hash (.sha256, .md5), scripts (.xsl, .py, .sh), mapeamentos internos, documentação técnica/README/LICENSE de repos, ou arquivos temporários inúteis para o leitor bíblico.',
    '3. "keep": manter em EstudoBiblico/Download se for um arquivo compactado (.zip/.rar/.7z) que talvez o usuário ainda precise extrair, ou se for um arquivo pessoal/ambíguo que não deve ser apagado nem movido às cegas.',
    '',
    'Chaves de destino válidas quando action = "move":',
    destLines,
    '',
    'REGRAS ESTRITAS DE RESPOSTA:',
    '- Responda APENAS com um JSON array válido (sem texto antes ou depois).',
    '- Formato exato de cada objeto: {"id":"G1","action":"move"|"delete"|"keep","destinationKey":"...ou vazio","reason":"explicação curta em português (máx. 90 caracteres)"}.',
    '- Inclua exatamente um objeto para cada "id" recebido na entrada.',
    '- Nunca invente uma destinationKey fora da lista acima.'
  ].join('\n');
}

function extractJsonArrayFromText(rawText) {
  const clean = String(rawText || '')
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();

  if (!clean) return [];

  try {
    const parsed = JSON.parse(clean);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && Array.isArray(parsed.decisions)) return parsed.decisions;
    if (parsed && Array.isArray(parsed.items)) return parsed.items;
  } catch (err) {
    // Tenta localizar o primeiro '[' até o último ']'
  }

  const start = clean.indexOf('[');
  const end = clean.lastIndexOf(']');
  if (start >= 0 && end > start) {
    try {
      const sliced = JSON.parse(clean.slice(start, end + 1));
      if (Array.isArray(sliced)) return sliced;
    } catch (err) {
      return [];
    }
  }
  return [];
}

function isRetryableStatus(err) {
  if (!err) return false;
  if (err.code === 'ABORTED' || err.code === 'NO_API_KEY') return false;
  return err.status === 429 || err.status === 503 || err.status === 500 || err.status === 404;
}

async function requestBatchFromGemini({
  batchGroups,
  systemInstruction,
  signal = null
}) {
  const cfg = getGeminiConfig();
  const payloadItems = batchGroups.map((g) => ({
    id: g.groupId,
    folder: g.folder,
    ext: g.extension,
    count: g.count,
    size: formatSizeCompact(g.totalBytes),
    samples: g.samples,
    hint: (g.items[0] && g.items[0].reason) || ''
  }));

  const userPrompt =
    'Classifique TODOS os grupos abaixo e retorne apenas o JSON array:\n' +
    JSON.stringify(payloadItems);

  const route = resolveGeminiRoute({
    userText: 'classificar lote arquivos json',
    hasImages: false,
    studyMode: 'research',
    preferredSessionModel: '',
    excludedModels: []
  });

  const attemptChain = cfg.fallbackCascade
    ? [route.modelId, ...(Array.isArray(route.fallbackChain) ? route.fallbackChain : [])]
    : [route.modelId];

  let lastErr = null;
  for (const modelId of attemptChain) {
    if (signal && signal.aborted) {
      const abortErr = new Error('Classificação cancelada.');
      abortErr.code = 'ABORTED';
      throw abortErr;
    }
    try {
      const res = await callGeminiGenerateContent({
        modelId,
        systemInstruction,
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        functionDeclarations: [],
        enableGoogleSearch: false,
        thinkingLevel: 'LOW',
        maxOutputTokens: 8192,
        signal
      });
      return {
        modelId: res.modelId || modelId,
        decisions: extractJsonArrayFromText(res.text || '')
      };
    } catch (err) {
      lastErr = err;
      if (cfg.fallbackCascade && isRetryableStatus(err)) {
        continue;
      }
      throw err;
    }
  }

  throw lastErr || new Error('Não foi possível consultar a IA Gemini no momento.');
}

/**
 * Classifica todos os arquivos pendentes em `EstudoBiblico/Download/` agrupados em
 * o menor número possível de requisições (até 150 grupos por requisição).
 */
export async function classifyInboxWithGeminiBatch({
  unrecognized = [],
  destinations = [],
  signal = null,
  onProgress = null
} = {}) {
  if (!hasGeminiApiKey()) {
    throw new Error('Configure sua chave gratuita em Configurações → Assistente IA para classificar arquivos em lote.');
  }

  const groups = buildInboxFileGroups(unrecognized);
  if (!groups.length) {
    return {
      groups: [],
      decisionsByGroupId: new Map(),
      requestsUsed: 0,
      modelId: '',
      counts: { move: 0, delete: 0, keep: 0, totalFiles: 0 }
    };
  }

  const validDestSet = new Set(
    (Array.isArray(destinations) ? destinations : [])
      .map((d) => String((d && d.key) || '').trim())
      .filter(Boolean)
  );

  const systemInstruction = buildSystemPrompt(destinations);
  const totalBatches = Math.ceil(groups.length / MAX_GROUPS_PER_AI_REQUEST);
  const decisionsByGroupId = new Map();

  let requestsUsed = 0;
  let lastModelId = '';

  for (let b = 0; b < totalBatches; b++) {
    if (signal && signal.aborted) {
      const abortErr = new Error('Classificação cancelada.');
      abortErr.code = 'ABORTED';
      throw abortErr;
    }

    const slice = groups.slice(
      b * MAX_GROUPS_PER_AI_REQUEST,
      (b + 1) * MAX_GROUPS_PER_AI_REQUEST
    );

    if (typeof onProgress === 'function') {
      onProgress({
        batchIndex: b + 1,
        totalBatches,
        groupsInBatch: slice.length,
        totalGroups: groups.length
      });
    }

    const res = await requestBatchFromGemini({
      batchGroups: slice,
      systemInstruction,
      signal
    });

    requestsUsed++;
    lastModelId = res.modelId || lastModelId;

    const rawList = Array.isArray(res.decisions) ? res.decisions : [];
    const byId = new Map();
    for (const dec of rawList) {
      if (!dec || typeof dec !== 'object') continue;
      const id = String(dec.id || '').trim();
      if (id) byId.set(id, dec);
    }

    for (const grp of slice) {
      const raw = byId.get(grp.groupId);
      let action = raw ? String(raw.action || 'keep').trim().toLowerCase() : 'keep';
      let destKey = raw ? String(raw.destinationKey || '').trim() : '';
      let reason = raw ? String(raw.reason || '').trim() : 'Sem decisão automática (mantido por segurança).';

      if (action === 'move' && !validDestSet.has(destKey)) {
        action = 'keep';
        destKey = '';
        reason = 'Destino sugerido inválido — mantido por segurança.';
      } else if (action !== 'move' && action !== 'delete' && action !== 'keep') {
        action = 'keep';
        destKey = '';
      }

      if (action !== 'move') destKey = '';

      decisionsByGroupId.set(grp.groupId, {
        groupId: grp.groupId,
        action,
        destinationKey: destKey,
        reason
      });
    }
  }

  let moveFiles = 0;
  let deleteFiles = 0;
  let keepFiles = 0;

  for (const grp of groups) {
    const dec = decisionsByGroupId.get(grp.groupId) || { action: 'keep', destinationKey: '', reason: '' };
    if (dec.action === 'move') moveFiles += grp.count;
    else if (dec.action === 'delete') deleteFiles += grp.count;
    else keepFiles += grp.count;
  }

  return {
    groups,
    decisionsByGroupId,
    requestsUsed,
    modelId: lastModelId,
    counts: {
      move: moveFiles,
      delete: deleteFiles,
      keep: keepFiles,
      totalFiles: moveFiles + deleteFiles + keepFiles
    }
  };
}

// FIM inbox-ai-classifier.js
