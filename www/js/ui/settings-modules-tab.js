/**
 * Aba "Módulos" de Configurações: lista todos os módulos instalados/
 * registrados no aparelho (mesma fonte dos seletores) e gera um documento
 * Markdown completo para mandar para a IA saber tudo que o usuário tem.
 *
 * Distingue módulo do aparelho (arquivo/banco registrado no tablet) do que
 * já vem embutido no aplicativo. Grupo vazio ou fonte que falhou aparece
 * dito na tela e no documento, nunca omitido em silêncio. Nenhuma chave ou
 * credencial entra na lista nem no documento.
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { eventBus, EVENTS } from '../core/events.js';
import { listAllVisualModules, isMapReaderAvailable } from '../formats/map-service.js';
import { getLibrarySummary, isLibraryReaderAvailable } from '../formats/library-service.js';
import { ensureTheographicPeopleLoaded, getPeopleDatasetInfo } from '../formats/people-service.js';
import { listDataPackages, listInstalledDataPackages, formatBytes } from '../formats/data-packages-service.js';
import { getMaculaStatus } from '../formats/macula-service.js';
import { listInstalledExternalDbs } from '../formats/external-dbs-service.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function clean(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function shortFileName(filePath) {
  const raw = String(filePath || '').trim();
  if (!raw) return '';
  const parts = raw.split(/[\\/]/);
  return parts[parts.length - 1] || raw;
}

const KIND_LABELS = Object.freeze({
  bible: 'Bíblias',
  commentary: 'Comentários',
  dictionary: 'Dicionários',
  mixed: 'Módulos mistos',
  library: 'Biblioteca',
  people: 'Pessoas e Genealogia',
  map: 'Mapas',
  photo: 'Fotos e Ilustrações'
});

function kindLabel(kind) {
  return KIND_LABELS[kind] || `Outros (${kind || 'sem tipo'})`;
}

/**
 * Normaliza um módulo do registro do aparelho para a linha da lista e do
 * documento. Só campos úteis e seguros: sem chaves/credenciais.
 */
export function normalizeRegisteredModule(mod) {
  const m = mod && typeof mod === 'object' ? mod : {};
  return {
    title: clean(m.title) || clean(m.name) || shortFileName(m.path) || '(sem título)',
    abbr: clean(m.abbr || m.abbreviation),
    language: clean(m.language),
    author: clean(m.author),
    description: clean(m.description),
    fileName: clean(m.fileName) || shortFileName(m.path),
    path: clean(m.path),
    formatId: clean(m.formatId),
    resourceKind: clean(m.resourceKind) || 'outro',
    fileSize: Number(m.fileSize ?? m.sizeBytes) || 0,
    hasStrongs: Boolean(m.hasStrongs),
    isFavorite: Boolean(m.isFavorite),
    origin: 'aparelho'
  };
}

function moduleDetailParts(item) {
  const parts = [];
  if (item.abbr) parts.push(`Abreviação: ${item.abbr}`);
  if (item.language) parts.push(`Idioma: ${item.language}`);
  if (item.author) parts.push(`Autor: ${item.author}`);
  if (item.formatId) parts.push(`Formato: ${item.formatId}`);
  if (item.fileSize > 0) parts.push(`Tamanho: ${formatBytes(item.fileSize)}`);
  if (item.hasStrongs) parts.push('Com números Strong');
  if (item.isFavorite) parts.push('Favorito');
  if (item.fileName) parts.push(`Arquivo: ${item.fileName}`);
  return parts;
}

/**
 * Monta o documento Markdown completo a partir dos grupos coletados.
 * Função pura (testável): recebe grupos [{id, label, origin, items, note,
 * error}] e metadados, devolve o texto pronto para mandar para a IA.
 */
export function buildInstalledModulesReport({ generatedAt = new Date(), groups = [], deviceLabel = '' } = {}) {
  const when = generatedAt instanceof Date ? generatedAt : new Date(generatedAt);
  const dateLabel = when.toLocaleString('pt-BR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit'
  });
  const safeGroups = Array.isArray(groups) ? groups : [];
  const totalItems = safeGroups.reduce(
    (acc, g) => acc + (Array.isArray(g.items) ? g.items.length : 0), 0
  );
  const deviceItems = safeGroups
    .filter((g) => g.origin === 'aparelho')
    .reduce((acc, g) => acc + (Array.isArray(g.items) ? g.items.length : 0), 0);
  const embeddedItems = totalItems - deviceItems;

  const lines = [];
  lines.push('# Módulos instalados — Estudo Bíblico');
  lines.push('');
  lines.push(`Documento gerado pelo aplicativo em ${dateLabel} para a IA saber tudo que está instalado.`);
  if (deviceLabel) lines.push(`Aparelho/ambiente: ${deviceLabel}.`);
  lines.push('');
  lines.push('## Resumo');
  lines.push('');
  lines.push(`- Total de itens listados: **${totalItems.toLocaleString('pt-BR')}**`);
  lines.push(`- Módulos/bancos no aparelho: **${deviceItems.toLocaleString('pt-BR')}**`);
  lines.push(`- Já embutidos no aplicativo: **${embeddedItems.toLocaleString('pt-BR')}**`);
  for (const g of safeGroups) {
    const count = Array.isArray(g.items) ? g.items.length : 0;
    const origin = g.origin === 'embutido' ? 'embutido no aplicativo' : 'no aparelho';
    lines.push(`- ${g.label}: ${count.toLocaleString('pt-BR')} (${origin})`);
  }
  lines.push('');

  for (const g of safeGroups) {
    const items = Array.isArray(g.items) ? g.items : [];
    lines.push(`## ${g.label} (${items.length.toLocaleString('pt-BR')})`);
    lines.push('');
    lines.push(g.origin === 'embutido'
      ? 'Origem: já vem embutido no aplicativo (não é arquivo do aparelho).'
      : 'Origem: módulo/banco registrado no aparelho.');
    if (g.note) lines.push(clean(g.note));
    if (g.error) lines.push(`Aviso: não foi possível ler esta fonte agora (${clean(g.error)}). A lista deste grupo pode estar incompleta.`);
    lines.push('');
    if (!items.length) {
      lines.push(g.error ? '- (nenhum item lido — ver aviso acima)' : '- (nenhum módulo neste grupo)');
      lines.push('');
      continue;
    }
    items.forEach((item, idx) => {
      const detail = moduleDetailParts(item);
      lines.push(`${idx + 1}. **${item.title}**${detail.length ? ` — ${detail.join(' • ')}` : ''}`);
      if (item.description) lines.push(`   - Descrição: ${item.description}`);
      if (item.path) lines.push(`   - Caminho: \`${item.path}\``);
      if (item.extra) lines.push(`   - ${clean(item.extra)}`);
    });
    lines.push('');
  }

  lines.push('---');
  lines.push('Fim da lista. Nenhuma chave ou credencial faz parte deste documento.');
  lines.push('');
  return lines.join('\n');
}

export function installedModulesFileName(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `modulos-instalados-estudo-biblico-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.md`;
}

async function settled(promise) {
  try {
    return { ok: true, value: await promise };
  } catch (err) {
    return { ok: false, error: (err && err.message) || String(err || 'erro desconhecido') };
  }
}

/**
 * Coleta todos os grupos da mesma fonte que os seletores usam:
 * registro nativo de módulos, módulos visuais (mapas/fotos), bancos do
 * Texto Original, Biblioteca, Pessoas, pacotes de dados e embutidos.
 */
export async function collectInstalledModules() {
  const groups = [];

  // 1) Registro do aparelho: Bíblias, Comentários, Dicionários e outros tipos.
  const [modulesRes, sourcesRes] = await Promise.all([
    settled(nativeBridge.listModules()),
    settled(nativeBridge.listSources())
  ]);
  const rawModules = modulesRes.ok && Array.isArray(modulesRes.value && modulesRes.value.modules)
    ? modulesRes.value.modules
    : null;
  if (rawModules) {
    const byKind = new Map();
    for (const raw of rawModules) {
      const item = normalizeRegisteredModule(raw);
      if (!byKind.has(item.resourceKind)) byKind.set(item.resourceKind, []);
      byKind.get(item.resourceKind).push(item);
    }
    const order = ['bible', 'commentary', 'dictionary'];
    const kinds = [...byKind.keys()].sort((a, b) => {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      return kindLabel(a).localeCompare(kindLabel(b), 'pt-BR');
    });
    // Grupos principais sempre aparecem, mesmo vazios (honesto, sem omitir).
    for (const kind of order) {
      if (!byKind.has(kind)) byKind.set(kind, []);
    }
    const finalKinds = [...new Set([...order, ...kinds])];
    const sourceCount = sourcesRes.ok && Array.isArray(sourcesRes.value && sourcesRes.value.sources)
      ? sourcesRes.value.sources.length
      : null;
    for (const kind of finalKinds) {
      const items = (byKind.get(kind) || []).sort(
        (a, b) => a.title.localeCompare(b.title, 'pt-BR')
      );
      groups.push({
        id: `registro-${kind}`,
        label: kindLabel(kind),
        origin: 'aparelho',
        items,
        note: kind === 'bible' && sourceCount !== null
          ? `Fontes autorizadas no registro: ${sourceCount.toLocaleString('pt-BR')} (arquivos/pastas de onde estes módulos são lidos).`
          : ''
      });
    }
  } else {
    groups.push({
      id: 'registro',
      label: 'Bíblias, Comentários e Dicionários',
      origin: 'aparelho',
      items: [],
      error: modulesRes.error || 'registro de módulos indisponível'
    });
  }

  // 2) Mapas e Fotos (.bok.mybible na pasta de Mapas/Fotos).
  if (isMapReaderAvailable()) {
    const visualRes = await settled(listAllVisualModules({ forceRefresh: true }));
    const visual = visualRes.ok && Array.isArray(visualRes.value && visualRes.value.modules)
      ? visualRes.value.modules
      : null;
    if (visual) {
      const maps = [];
      const photos = [];
      for (const raw of visual) {
        const item = normalizeRegisteredModule({
          ...raw,
          abbr: raw.abbreviation || raw.abbr,
          fileSize: raw.fileSize ?? raw.sizeBytes,
          resourceKind: raw.moduleKind === 'photo' ? 'photo' : 'map'
        });
        item.author = clean(raw.author || raw.attribution || raw.copyright);
        (raw.moduleKind === 'photo' ? photos : maps).push(item);
      }
      const dirNote = visualRes.value.dirPath
        ? `Pasta de Mapas/Fotos: ${visualRes.value.dirPath}.`
        : '';
      groups.push({ id: 'mapas', label: 'Mapas', origin: 'aparelho', items: maps, note: dirNote });
      groups.push({ id: 'fotos', label: 'Fotos e Ilustrações', origin: 'aparelho', items: photos, note: dirNote });
    } else {
      groups.push({
        id: 'mapas', label: 'Mapas, Fotos e Ilustrações', origin: 'aparelho',
        items: [], error: visualRes.error || 'leitura de módulos visuais indisponível'
      });
    }
  } else {
    groups.push({
      id: 'mapas', label: 'Mapas, Fotos e Ilustrações', origin: 'aparelho',
      items: [], error: 'leitor de mapas disponível apenas no aplicativo Android'
    });
  }

  // 3) Texto Original: base principal + bancos independentes no aparelho.
  const [maculaRes, externalRes] = await Promise.all([
    settled(getMaculaStatus({ forceRefresh: true })),
    settled(listInstalledExternalDbs({ forceRefresh: true }))
  ]);
  const originalItems = [];
  const macula = maculaRes.ok ? maculaRes.value : null;
  if (macula && macula.available) {
    originalItems.push({
      title: 'Texto Original — base principal (Clear-Bible)',
      abbr: 'macula_bible.db',
      language: 'hbo/grc',
      author: 'Clear-Bible',
      description: 'Interlinear, sintaxe, participantes, falantes, condicionais e crítica SBLGNT × Nestle 1904 dos 66 livros.',
      fileName: shortFileName(macula.path),
      path: clean(macula.path),
      formatId: 'sqlite',
      fileSize: Number(macula.sizeBytes) || 0,
      extra: [
        macula.tokensCount ? `${Number(macula.tokensCount).toLocaleString('pt-BR')} palavras analisadas` : '',
        macula.treesCount ? `${Number(macula.treesCount).toLocaleString('pt-BR')} árvores sintáticas` : '',
        macula.speakersCount ? `${Number(macula.speakersCount).toLocaleString('pt-BR')} citações de falantes` : ''
      ].filter(Boolean).join(' • ')
    });
  }
  const externalDbs = externalRes.ok && Array.isArray(externalRes.value) ? externalRes.value : null;
  if (externalDbs) {
    for (const db of externalDbs) {
      originalItems.push({
        title: clean(db.displayName || db.shortLabel || db.projectId),
        abbr: clean(db.projectId),
        language: clean(db.language),
        author: clean(db.author || db.authorShort),
        description: clean(db.descriptionPt),
        fileName: clean(db.fileName) || shortFileName(db.path),
        path: clean(db.path),
        formatId: 'sqlite',
        fileSize: Number(db.sizeBytes) || 0,
        extra: [
          db.license ? `Licença: ${clean(db.license)}` : '',
          db.edition ? `Edição: ${clean(db.edition)}` : '',
          db.booksCount ? `${Number(db.booksCount).toLocaleString('pt-BR')} livros` : '',
          db.tokensCount ? `${Number(db.tokensCount).toLocaleString('pt-BR')} palavras` : ''
        ].filter(Boolean).join(' • ')
      });
    }
  }
  groups.push({
    id: 'texto-original',
    label: 'Texto Original (bancos no aparelho)',
    origin: 'aparelho',
    items: originalItems,
    note: macula && !macula.available
      ? 'A base principal do Texto Original (macula_bible.db) não foi encontrada no aparelho.'
      : '',
    error: !externalDbs ? (externalRes.error || 'leitura dos bancos independentes indisponível') : ''
  });

  // 4) Biblioteca: pastas autorizadas e contagem de livros (livros não são
  // listados um a um aqui; o documento registra pastas e totais).
  if (isLibraryReaderAvailable()) {
    const libRes = await settled(getLibrarySummary({ force: true }));
    const summary = libRes.ok ? libRes.value : null;
    if (summary) {
      const folders = Array.isArray(summary.folders) ? summary.folders : [];
      const items = folders.map((f) => ({
        title: shortFileName(f.path) || clean(f.path),
        abbr: f.isDefault ? 'pasta padrão' : '',
        language: '',
        author: '',
        description: f.recursive ? 'Pasta da Biblioteca (com subpastas).' : 'Pasta da Biblioteca.',
        fileName: '',
        path: clean(f.path),
        formatId: 'PDF/EPUB',
        fileSize: 0,
        extra: `${(Number(f.bookCount) || 0).toLocaleString('pt-BR')} livro(s) nesta pasta`
      }));
      groups.push({
        id: 'biblioteca',
        label: 'Biblioteca (pastas e livros)',
        origin: 'aparelho',
        items,
        note: `Total na Biblioteca: ${(Number(summary.totalBooks) || 0).toLocaleString('pt-BR')} livro(s) `
          + `(${(Number(summary.pdfCount) || 0).toLocaleString('pt-BR')} PDF, `
          + `${(Number(summary.epubCount) || 0).toLocaleString('pt-BR')} EPUB). `
          + 'Os livros são contados aqui, não listados um a um neste documento.'
      });
    } else {
      groups.push({
        id: 'biblioteca', label: 'Biblioteca (pastas e livros)', origin: 'aparelho',
        items: [], error: libRes.error || 'resumo da Biblioteca indisponível'
      });
    }
  } else {
    groups.push({
      id: 'biblioteca', label: 'Biblioteca (pastas e livros)', origin: 'aparelho',
      items: [], error: 'Biblioteca disponível apenas no aplicativo Android'
    });
  }

  // 5) Pessoas e Genealogia: banco do aparelho (se houver) + base embutida.
  const peopleDbRes = typeof nativeBridge.getPeopleDb === 'function'
    ? await settled(nativeBridge.getPeopleDb())
    : { ok: false, error: 'consulta do banco de Pessoas indisponível' };
  const peoplePath = peopleDbRes.ok && peopleDbRes.value && peopleDbRes.value.exists
    ? clean(peopleDbRes.value.path)
    : '';
  groups.push({
    id: 'pessoas-aparelho',
    label: 'Pessoas e Genealogia (banco no aparelho)',
    origin: 'aparelho',
    items: peoplePath ? [{
      title: shortFileName(peoplePath) || 'peopledata.mybible',
      abbr: 'peopledata',
      language: '',
      author: '',
      description: 'Banco de pessoas selecionado no aparelho.',
      fileName: shortFileName(peoplePath),
      path: peoplePath,
      formatId: 'people_db',
      fileSize: 0
    }] : [],
    note: peoplePath ? '' : 'Nenhum banco de Pessoas próprio selecionado; vale a base embutida abaixo.',
    error: peopleDbRes.ok ? '' : peopleDbRes.error
  });

  await settled(ensureTheographicPeopleLoaded());
  const peopleInfo = getPeopleDatasetInfo();
  const embeddedItems = [];
  embeddedItems.push({
    title: 'Pessoas e Genealogia — base Theographic',
    abbr: 'theographic-people',
    language: 'en (nomes traduzidos no app)',
    author: clean(peopleInfo.attribution) || 'Theographic Bible Metadata (CC BY-SA 4.0)',
    description: 'Personagens, grupos e lugares bíblicos embutidos no aplicativo.',
    fileName: 'theographic-people.json',
    path: '',
    formatId: 'json embutido',
    fileSize: 0,
    extra: peopleInfo.loaded
      ? `${Number(peopleInfo.count).toLocaleString('pt-BR')} pessoas • ${Number(peopleInfo.groupCount).toLocaleString('pt-BR')} grupos • ${Number(peopleInfo.placeCount).toLocaleString('pt-BR')} lugares`
      : 'Base embutida ainda não carregada nesta sessão.'
  });
  embeddedItems.push({
    title: 'Profecias (traduzidas — padrão ARC)',
    abbr: 'profecias-ptbr',
    language: 'pt-BR',
    author: 'Tradução do aplicativo, citações no texto exato da ARC',
    description: '980 profecias com cumprimento, categoria e referências, embutidas no aplicativo.',
    fileName: 'profecias-ptbr.json',
    path: '',
    formatId: 'json embutido',
    fileSize: 0
  });
  embeddedItems.push({
    title: 'Dicionário Aquifer (traduzido — padrão ARC)',
    abbr: 'aquifer-ptbr',
    language: 'pt-BR',
    author: 'Aquifer Open Bible Dictionary © 2026 Mission Mutual; adaptação do Tyndale Open Bible Dictionary © 2023 Tyndale House Publishers (CC BY-SA 4.0)',
    description: '6.130 verbetes em português no Estúdio Visual → Dicionário Aquifer, embutidos em partes (aquifer-ptbr-parte-01..17.json).',
    fileName: 'aquifer-ptbr-parte-01..17.json',
    path: '',
    formatId: 'json embutido',
    fileSize: 0
  });
  embeddedItems.push({
    title: 'Entidades, referentes e falas ACAI (traduzido — padrão ARC)',
    abbr: 'acai-ptbr',
    language: 'pt-BR',
    author: 'ACAI © 2025 Mission Mutual; dados ACAI © 2024 BiblioNexus (CC BY-SA 4.0)',
    description: '1.493 entidades novas (fauna, flora, objetos e costumes, deidades, termos-chave) no Estúdio Visual → Entidades ACAI; referentes e falas por versículo também em Frase e Discurso. Pessoas/lugares/grupos só como complemento, sem duplicar Theographic/OpenBible.',
    fileName: 'acai-*-parte-*.json',
    path: '',
    formatId: 'json embutido',
    fileSize: 0
  });
  embeddedItems.push({
    title: '613 Mandamentos (traduzido — padrão ARC)',
    abbr: 'mandamentos-613-ptbr',
    language: 'pt-BR',
    author: 'Brady Stephenson, BibleData: Structured Datasets from the Holy Bible, DOI 10.5281/zenodo.19539956 (CC BY 4.0); tradução pt-BR e texto da ARC',
    description: '613 mandamentos (248 positivos, 365 negativos) no Estúdio Visual → 613 Mandamentos, com texto exato da ARC.',
    fileName: 'mandamentos-613-ptbr.json',
    path: '',
    formatId: 'json embutido',
    fileSize: 0
  });
  embeddedItems.push({
    title: 'Dicionário Wikipédia (consulta on-line)',
    abbr: 'wikipedia',
    language: 'pt',
    author: 'Wikipédia',
    description: 'Verbete consultado na internet a partir do Dicionário; não é arquivo do aparelho.',
    fileName: '',
    path: '',
    formatId: 'on-line',
    fileSize: 0
  });

  // 6) Pacotes de dados: embutidos e baixados, pelo estado real.
  const packagesRes = await settled(listInstalledDataPackages());
  const installedPackages = packagesRes.ok && packagesRes.value instanceof Map
    ? packagesRes.value
    : null;
  const downloadedItems = [];
  if (installedPackages) {
    for (const pkg of listDataPackages()) {
      const st = installedPackages.get(pkg.id);
      if (!st || !st.installed) continue;
      const item = {
        title: clean(pkg.title),
        abbr: clean(pkg.id),
        language: 'pt-BR',
        author: clean(pkg.credit),
        description: clean(pkg.description),
        fileName: '',
        path: '',
        formatId: clean(pkg.format),
        fileSize: Number(st.sizeBytes || pkg.sizeBytes) || 0,
        extra: [
          st.recordCount ? `${Number(st.recordCount).toLocaleString('pt-BR')} registros` : '',
          pkg.license ? `Licença: ${clean(pkg.license)}` : '',
          st.savedAt ? `Baixado em ${new Date(st.savedAt).toLocaleDateString('pt-BR')}` : ''
        ].filter(Boolean).join(' • ')
      };
      if (st.embedded) embeddedItems.push(item);
      else downloadedItems.push(item);
    }
  }
  groups.push({
    id: 'pacotes-baixados',
    label: 'Pacotes de dados baixados',
    origin: 'aparelho',
    items: downloadedItems,
    error: installedPackages ? '' : (packagesRes.error || 'estado dos pacotes indisponível')
  });
  groups.push({
    id: 'embutidos',
    label: 'Embutidos no aplicativo',
    origin: 'embutido',
    items: embeddedItems,
    note: 'Estes já vêm com o aplicativo; não precisam ser instalados nem configurados.'
  });

  return groups;
}

function downloadTextFile(fileName, content) {
  try {
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1800);
    return true;
  } catch (err) {
    return false;
  }
}

async function copyText(text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (err) { /* tenta o caminho nativo abaixo */ }
  try {
    if (typeof nativeBridge.writeClipboard === 'function') {
      const res = await nativeBridge.writeClipboard(text);
      return Boolean(res && (res.ok === undefined || res.ok));
    }
  } catch (err) { /* sem área de transferência */ }
  return false;
}

export function createModulesSettingsTab({ modal, isModalOpen, isTabActive }) {
  let loading = false;
  let groups = null;
  let loadError = '';
  let search = '';

  function toast(message) {
    eventBus.emit(EVENTS.TOAST, message);
  }

  async function load(force = false) {
    if (loading || (groups && !force)) return;
    loading = true;
    loadError = '';
    if (isModalOpen() && isTabActive('modules')) render();
    try {
      groups = await collectInstalledModules();
    } catch (err) {
      loadError = (err && err.message) || 'Não foi possível ler os módulos instalados.';
      groups = groups || [];
    } finally {
      loading = false;
      if (isModalOpen() && isTabActive('modules')) render();
    }
  }

  function reportText() {
    const deviceLabel = nativeBridge.isNative()
      ? 'aplicativo Android (tablet)'
      : 'navegador (fora do Android — lista pode não refletir o tablet)';
    return buildInstalledModulesReport({
      generatedAt: new Date(),
      groups: groups || [],
      deviceLabel
    });
  }

  function itemHtml(item) {
    const detail = moduleDetailParts(item).join(' • ');
    return `
      <div class="source-card">
        <div class="row-main">
          <div class="row-title">${escapeHtml(item.title)}</div>
          ${detail ? `<div class="row-sub">${escapeHtml(detail)}</div>` : ''}
          ${item.description ? `<div class="row-sub">${escapeHtml(item.description)}</div>` : ''}
          ${item.extra ? `<div class="row-sub">${escapeHtml(item.extra)}</div>` : ''}
          ${item.path ? `<div class="row-file">${escapeHtml(item.path)}</div>` : ''}
        </div>
      </div>
    `;
  }

  function render() {
    if (!modal || !modal.body) return;
    if (!groups && !loading) {
      load();
    }
    const allGroups = groups || [];
    const total = allGroups.reduce((acc, g) => acc + g.items.length, 0);
    const query = search.trim().toLowerCase();

    const groupsHtml = allGroups.map((g) => {
      const visibleItems = query
        ? g.items.filter((item) => `${item.title} ${item.abbr} ${item.fileName} ${item.author}`
          .toLowerCase().includes(query))
        : g.items;
      const originLabel = g.origin === 'embutido' ? 'embutido no aplicativo' : 'no aparelho';
      return `
        <div class="section-label">${escapeHtml(g.label)} (${g.items.length.toLocaleString('pt-BR')}) • ${originLabel}</div>
        ${g.note ? `<p class="row-sub" style="margin:0 0 8px;">${escapeHtml(g.note)}</p>` : ''}
        ${g.error ? `<p class="row-sub" style="margin:0 0 8px;color:var(--danger,#b42318);">Não foi possível ler esta fonte agora: ${escapeHtml(g.error)}. A lista deste grupo pode estar incompleta.</p>` : ''}
        ${visibleItems.length
          ? `<div class="source-list" style="margin-bottom:14px;">${visibleItems.map(itemHtml).join('')}</div>`
          : `<p class="row-sub" style="margin:0 0 14px;">${query ? 'Nenhum módulo deste grupo combina com a busca.' : 'Nenhum módulo neste grupo.'}</p>`}
      `;
    }).join('');

    modal.body.innerHTML = `
      <div class="settings-card" style="margin-bottom:12px;">
        <div class="row-title">Módulos instalados</div>
        <p class="row-sub" style="margin:4px 0 10px;">
          Tudo que está registrado no aparelho, agrupado por tipo, separado do que já vem
          embutido no aplicativo. Gere o documento e mande para a IA para ela saber tudo que você tem.
          ${groups ? `<strong>${total.toLocaleString('pt-BR')} item(ns) no total.</strong>` : ''}
        </p>
        ${loadError ? `<p class="row-sub" style="margin:0 0 10px;color:var(--danger,#b42318);">${escapeHtml(loadError)}</p>` : ''}
        <div class="browser-actions" style="margin:0 0 10px;">
          <button type="button" class="primary-btn" id="cfg-modules-share" ${loading || !groups ? 'disabled' : ''}>Compartilhar documento</button>
          <button type="button" class="secondary-btn" id="cfg-modules-download" ${loading || !groups ? 'disabled' : ''}>Salvar documento (.md)</button>
          <button type="button" class="secondary-btn" id="cfg-modules-copy" ${loading || !groups ? 'disabled' : ''}>Copiar texto</button>
          <button type="button" class="secondary-btn" id="cfg-modules-refresh" ${loading ? 'disabled' : ''}>${loading ? 'Lendo módulos...' : 'Atualizar lista'}</button>
        </div>
        <input
          type="search"
          class="cfg-input"
          id="cfg-modules-search"
          value="${escapeHtml(search)}"
          placeholder="Buscar módulo pelo nome, abreviação ou arquivo..."
          autocomplete="off"
          spellcheck="false"
          style="width:100%;"
        />
      </div>
      ${loading && !groups ? '<p class="row-sub">Lendo os módulos instalados no aparelho...</p>' : groupsHtml}
    `;
    bindEvents();
  }

  function bindEvents() {
    const searchInput = modal.body.querySelector('#cfg-modules-search');
    if (searchInput) {
      searchInput.addEventListener('input', () => {
        search = searchInput.value;
        const pos = searchInput.selectionStart;
        render();
        const next = modal.body.querySelector('#cfg-modules-search');
        if (next) {
          next.focus();
          try { next.setSelectionRange(pos, pos); } catch (err) { /* noop */ }
        }
      });
    }

    modal.body.querySelector('#cfg-modules-refresh')?.addEventListener('click', () => load(true));

    modal.body.querySelector('#cfg-modules-download')?.addEventListener('click', async () => {
      const fileName = installedModulesFileName();
      const text = reportText();
      if (nativeBridge.isNative()) {
        try {
          const res = await nativeBridge.saveTextDocument(fileName, text);
          toast(res && res.path
            ? `Documento salvo em ${res.path}. Anexe esse arquivo na conversa com a IA.`
            : 'O documento não foi salvo; use Copiar texto.');
        } catch (err) {
          toast(`Não foi possível salvar o documento: ${err && err.message ? err.message : err}. Use Copiar texto.`);
        }
        return;
      }
      const ok = downloadTextFile(fileName, text);
      toast(ok
        ? 'Documento de módulos gerado. Mande o arquivo para a IA aqui na conversa.'
        : 'Não foi possível baixar o documento; use Copiar texto.');
    });

    modal.body.querySelector('#cfg-modules-copy')?.addEventListener('click', async () => {
      const ok = await copyText(reportText());
      toast(ok
        ? 'Lista de módulos copiada. Cole na conversa com a IA.'
        : 'Não foi possível copiar; use Salvar documento.');
    });

    modal.body.querySelector('#cfg-modules-share')?.addEventListener('click', async () => {
      const text = reportText();
      const fileName = installedModulesFileName();
      if (nativeBridge.isNative()) {
        try {
          await nativeBridge.shareTextDocument(fileName, text, {
            mimeType: 'text/markdown',
            title: 'Módulos instalados — Estudo Bíblico'
          });
        } catch (err) {
          toast(`Não foi possível compartilhar: ${err && err.message ? err.message : err}. Use Salvar documento ou Copiar texto.`);
        }
        return;
      }
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
          const file = typeof File === 'function'
            ? new File([text], fileName, { type: 'text/markdown' })
            : null;
          if (file && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
            await navigator.share({ title: 'Módulos instalados — Estudo Bíblico', files: [file] });
            return;
          }
          await navigator.share({ title: 'Módulos instalados — Estudo Bíblico', text });
          return;
        }
        throw new Error('compartilhar indisponível');
      } catch (err) {
        if (err && err.name === 'AbortError') return; // usuário cancelou
        const ok = downloadTextFile(fileName, text);
        toast(ok
          ? 'Compartilhar não está disponível aqui; o documento foi baixado para você mandar para a IA.'
          : 'Não foi possível compartilhar nem baixar; use Copiar texto.');
      }
    });
  }

  return { render, refresh: () => load(true) };
}

// FIM settings-modules-tab.js
