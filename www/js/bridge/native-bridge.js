import { appLogger } from '../core/logger.js';

function getNativePlugin() {
  if (typeof window === 'undefined') return null;
  // Divisão de tela: o segundo lado roda num iframe e o Capacitor só
  // injeta a ponte nativa no quadro principal. Sem herdar a ponte do
  // pai, este lado caía no fallback web (sem fontes/módulos reais).
  // O shim em index.html já copia window.Capacitor do pai; aqui fica a
  // segunda linha de defesa, caso a injeção chegue depois do boot.
  let cap = window.Capacitor;
  if ((!cap || !cap.Plugins || !cap.Plugins.BibleCore) &&
      window.parent && window.parent !== window) {
    try {
      if (window.parent.Capacitor) {
        cap = window.parent.Capacitor;
        window.Capacitor = cap;
      }
    } catch (err) { /* pai de outra origem: segue sem ponte */ }
  }
  if (!cap || !cap.Plugins || !cap.Plugins.BibleCore) return null;
  return cap.Plugins.BibleCore;
}

function shortFileName(path) {
  const s = String(path || '');
  const parts = s.split(/[\\/]/);
  return parts[parts.length - 1] || s;
}

function parentFolderPath(path) {
  const s = String(path || '').trim().replace(/[\\/]+$/, '');
  const idx = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
  return idx > 0 ? s.slice(0, idx) : s;
}

const MOCK_WORKSPACE_ROOT = '/storage/emulated/0/EstudoBiblico';
const MOCK_MSB_STORAGE_KEY = 'estudo_biblico_mock_msb_projects_v1';
const MOCK_DT_STORAGE_KEY = 'estudo_biblico_mock_dt_jobs_v1';

const MOCK_WORKSPACE_FOLDERS = {
  root: MOCK_WORKSPACE_ROOT,
  downloadInbox: `${MOCK_WORKSPACE_ROOT}/Download`,
  backups: `${MOCK_WORKSPACE_ROOT}/Backups`,
  backupsExegesis: `${MOCK_WORKSPACE_ROOT}/Backups/Exegese`,
  backupsSettings: `${MOCK_WORKSPACE_ROOT}/Backups/Configuracoes`,
  databases: `${MOCK_WORKSPACE_ROOT}/Bancos`,
  maculaDbDir: `${MOCK_WORKSPACE_ROOT}/Bancos/MACULA`,
  centerBlcDbDir: `${MOCK_WORKSPACE_ROOT}/Bancos/CenterBLC`,
  stepBibleDbDir: `${MOCK_WORKSPACE_ROOT}/Bancos/STEPBible`,
  etcbcDbDir: `${MOCK_WORKSPACE_ROOT}/Bancos/ETCBC`,
  bibCritDbDir: `${MOCK_WORKSPACE_ROOT}/Bancos/BibCrit`,
  openTextDbDir: `${MOCK_WORKSPACE_ROOT}/Bancos/OpenText`,
  openScripturesDbDir: `${MOCK_WORKSPACE_ROOT}/Bancos/OpenScriptures`,
  chJensenDbDir: `${MOCK_WORKSPACE_ROOT}/Bancos/CHJensen`,
  nuBereaDbDir: `${MOCK_WORKSPACE_ROOT}/Bancos/NuBerea`,
  peopleDbDir: `${MOCK_WORKSPACE_ROOT}/Bancos/Pessoas`,
  indicesDbDir: `${MOCK_WORKSPACE_ROOT}/Bancos/Indices`,
  modules: `${MOCK_WORKSPACE_ROOT}/Modulos`,
  modulesBibles: `${MOCK_WORKSPACE_ROOT}/Modulos/Biblias`,
  modulesCommentaries: `${MOCK_WORKSPACE_ROOT}/Modulos/Comentarios`,
  modulesDictionaries: `${MOCK_WORKSPACE_ROOT}/Modulos/Dicionarios`,
  modulesLibrary: `${MOCK_WORKSPACE_ROOT}/Modulos/Biblioteca`,
  modulesMaps: `${MOCK_WORKSPACE_ROOT}/Modulos/Mapas`,
  modulesExegesis: `${MOCK_WORKSPACE_ROOT}/Modulos/Exegese`,
  rawData: `${MOCK_WORKSPACE_ROOT}/DadosBrutos`,
  clearBibleRoot: `${MOCK_WORKSPACE_ROOT}/DadosBrutos/ClearBible`,
  clearMaculaHebrew: `${MOCK_WORKSPACE_ROOT}/DadosBrutos/ClearBible/macula-hebrew`,
  clearMaculaGreek: `${MOCK_WORKSPACE_ROOT}/DadosBrutos/ClearBible/macula-greek`,
  clearNtConditionals: `${MOCK_WORKSPACE_ROOT}/DadosBrutos/ClearBible/nt-conditionals`,
  clearSpeakerQuotations: `${MOCK_WORKSPACE_ROOT}/DadosBrutos/ClearBible/speaker-quotations`,
  exports: `${MOCK_WORKSPACE_ROOT}/Exportacoes`
};

const MOCK_DESTINATIONS = [
  { key: 'modulesBibles', label: 'Módulos → Bíblias', relativePath: 'EstudoBiblico/Modulos/Biblias', path: MOCK_WORKSPACE_FOLDERS.modulesBibles },
  { key: 'modulesCommentaries', label: 'Módulos → Comentários', relativePath: 'EstudoBiblico/Modulos/Comentarios', path: MOCK_WORKSPACE_FOLDERS.modulesCommentaries },
  { key: 'modulesDictionaries', label: 'Módulos → Dicionários e Léxicos', relativePath: 'EstudoBiblico/Modulos/Dicionarios', path: MOCK_WORKSPACE_FOLDERS.modulesDictionaries },
  { key: 'modulesLibrary', label: 'Módulos → Biblioteca (PDF / EPUB)', relativePath: 'EstudoBiblico/Modulos/Biblioteca', path: MOCK_WORKSPACE_FOLDERS.modulesLibrary },
  { key: 'modulesMaps', label: 'Módulos → Mapas e Geografia', relativePath: 'EstudoBiblico/Modulos/Mapas', path: MOCK_WORKSPACE_FOLDERS.modulesMaps },
  { key: 'modulesExegesis', label: 'Módulos → Exegese e Livros', relativePath: 'EstudoBiblico/Modulos/Exegese', path: MOCK_WORKSPACE_FOLDERS.modulesExegesis },
  { key: 'maculaDbDir', label: 'Bancos → Texto Original (Clear-Bible)', relativePath: 'EstudoBiblico/Bancos/MACULA', path: MOCK_WORKSPACE_FOLDERS.maculaDbDir },
  { key: 'centerBlcDbDir', label: 'Bancos → CenterBLC (Septuaginta / N1904)', relativePath: 'EstudoBiblico/Bancos/CenterBLC', path: MOCK_WORKSPACE_FOLDERS.centerBlcDbDir },
  { key: 'stepBibleDbDir', label: 'Bancos → STEPBible (Tyndale House)', relativePath: 'EstudoBiblico/Bancos/STEPBible', path: MOCK_WORKSPACE_FOLDERS.stepBibleDbDir },
  { key: 'etcbcDbDir', label: 'Bancos → ETCBC (BHSA / Peshitta)', relativePath: 'EstudoBiblico/Bancos/ETCBC', path: MOCK_WORKSPACE_FOLDERS.etcbcDbDir },
  { key: 'bibCritDbDir', label: 'Bancos → BibCrit (Crítica Textual)', relativePath: 'EstudoBiblico/Bancos/BibCrit', path: MOCK_WORKSPACE_FOLDERS.bibCritDbDir },
  { key: 'openTextDbDir', label: 'Bancos → OpenText.org (SFL NT)', relativePath: 'EstudoBiblico/Bancos/OpenText', path: MOCK_WORKSPACE_FOLDERS.openTextDbDir },
  { key: 'openScripturesDbDir', label: 'Bancos → Open Scriptures (BDB Raízes)', relativePath: 'EstudoBiblico/Bancos/OpenScriptures', path: MOCK_WORKSPACE_FOLDERS.openScripturesDbDir },
  { key: 'chJensenDbDir', label: 'Bancos → C. H. Jensen (Papéis Semânticos)', relativePath: 'EstudoBiblico/Bancos/CHJensen', path: MOCK_WORKSPACE_FOLDERS.chJensenDbDir },
  { key: 'nuBereaDbDir', label: 'Bancos → NuBerea (Datasets Tabulares)', relativePath: 'EstudoBiblico/Bancos/NuBerea', path: MOCK_WORKSPACE_FOLDERS.nuBereaDbDir },
  { key: 'peopleDbDir', label: 'Bancos → Pessoas / Genealogia', relativePath: 'EstudoBiblico/Bancos/Pessoas', path: MOCK_WORKSPACE_FOLDERS.peopleDbDir },
  { key: 'indicesDbDir', label: 'Bancos → Índices Auxiliares', relativePath: 'EstudoBiblico/Bancos/Indices', path: MOCK_WORKSPACE_FOLDERS.indicesDbDir },
  { key: 'backups', label: 'Backups (Geral)', relativePath: 'EstudoBiblico/Backups', path: MOCK_WORKSPACE_FOLDERS.backups },
  { key: 'backupsExegesis', label: 'Backups → Exegese', relativePath: 'EstudoBiblico/Backups/Exegese', path: MOCK_WORKSPACE_FOLDERS.backupsExegesis },
  { key: 'backupsSettings', label: 'Backups → Configurações', relativePath: 'EstudoBiblico/Backups/Configuracoes', path: MOCK_WORKSPACE_FOLDERS.backupsSettings },
  { key: 'clearMaculaHebrew', label: 'Dados Brutos → Texto Original hebraico', relativePath: 'EstudoBiblico/DadosBrutos/ClearBible/macula-hebrew', path: MOCK_WORKSPACE_FOLDERS.clearMaculaHebrew },
  { key: 'clearMaculaGreek', label: 'Dados Brutos → Texto Original grego', relativePath: 'EstudoBiblico/DadosBrutos/ClearBible/macula-greek', path: MOCK_WORKSPACE_FOLDERS.clearMaculaGreek },
  { key: 'clearNtConditionals', label: 'Dados Brutos → NT Conditionals', relativePath: 'EstudoBiblico/DadosBrutos/ClearBible/nt-conditionals', path: MOCK_WORKSPACE_FOLDERS.clearNtConditionals },
  { key: 'clearSpeakerQuotations', label: 'Dados Brutos → Speaker Quotations', relativePath: 'EstudoBiblico/DadosBrutos/ClearBible/speaker-quotations', path: MOCK_WORKSPACE_FOLDERS.clearSpeakerQuotations },
  { key: 'exports', label: 'Exportações', relativePath: 'EstudoBiblico/Exportacoes', path: MOCK_WORKSPACE_FOLDERS.exports }
];

const mockState = {
  sources: [],
  peopleDbPath: '',
  maculaDbPath: '',
  modules: [
    {
      id: 1,
      sourceId: 1,
      path: '/mock/DEMO.bbl.mybible',
      fileName: 'DEMO.bbl.mybible',
      title: 'Bíblia de Demonstração (Navegador)',
      abbr: 'DEMO',
      description: 'Módulo simulado exibido apenas fora do Android.',
      language: 'PT',
      hasStrongs: false,
      resourceKind: 'bible',
      formatId: 'mysword_bbl',
      fileSize: 1024,
      lastModified: Date.now(),
      isFavorite: true
    }
  ]
};

const mockVerses = [
  { Book: 1, Chapter: 1, Verse: 1, Scripture: '<TS>A criação<Ts>No princípio criou Deus os céus e a terra.' },
  { Book: 1, Chapter: 1, Verse: 2, Scripture: 'A terra, porém, estava sem forma e vazia; havia trevas sobre a face do abismo, e o Espírito de Deus pairava sobre as águas.' },
  { Book: 1, Chapter: 1, Verse: 3, Scripture: 'Disse Deus: <FR>Haja luz<Fr>; e houve luz.<RF>Texto de demonstração fora do Android.<Rf>' }
];

function readMockJsonMap(storageKey) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (err) {
    return {};
  }
}

function writeMockJsonMap(storageKey, map) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(storageKey, JSON.stringify(map || {}));
  } catch (err) {
    // Ignora caso localStorage esteja indisponível
  }
}

function createWebFallback() {
  return {
    async checkStoragePermission() {
      return { granted: true, sdkInt: 33 };
    },
    async requestStoragePermission() {
      return { granted: true };
    },
    async ensureWorkspaceFolders() {
      return {
        ok: true,
        rootPath: MOCK_WORKSPACE_ROOT,
        downloadInboxPath: MOCK_WORKSPACE_FOLDERS.downloadInbox,
        canWrite: true,
        createdCount: 0,
        existingCount: Object.keys(MOCK_WORKSPACE_FOLDERS).length,
        failedCount: 0,
        folders: { ...MOCK_WORKSPACE_FOLDERS },
        destinations: MOCK_DESTINATIONS.map((d) => ({ ...d })),
        createdPaths: [],
        failedPaths: []
      };
    },
    async inspectClearBibleWorkspace() {
      const expected = `${MOCK_WORKSPACE_FOLDERS.maculaDbDir}/macula_bible.db`;
      return {
        ok: true,
        rootPath: MOCK_WORKSPACE_ROOT,
        downloadInboxPath: MOCK_WORKSPACE_FOLDERS.downloadInbox,
        folders: { ...MOCK_WORKSPACE_FOLDERS },
        maculaDbDir: MOCK_WORKSPACE_FOLDERS.maculaDbDir,
        maculaDbExpectedPath: expected,
        maculaDbPath: mockState.maculaDbPath,
        maculaDbExists: Boolean(mockState.maculaDbPath),
        maculaDbSizeBytes: 0,
        foundEssentialCount: 0,
        totalEssentialCount: 8,
        allEssentialRawPresent: false,
        items: []
      };
    },
    async processDownloadInbox() {
      return {
        ok: true,
        inboxPath: MOCK_WORKSPACE_FOLDERS.downloadInbox,
        movedCount: 0,
        deletedRepoFilesCount: 0,
        unrecognizedCount: 0,
        unrecognizedTruncated: false,
        hasChanges: false,
        needsUserAttention: false,
        reposProcessed: [],
        moved: [],
        unrecognized: [],
        destinations: MOCK_DESTINATIONS.map((d) => ({ ...d })),
        sourcesUpdated: false,
        externalDbsUpdated: false,
        peopleUpdated: false,
        maculaUpdated: false
      };
    },
    async moveDownloadInboxItem({ path, destinationKey }) {
      const dest = MOCK_DESTINATIONS.find((d) => d.key === destinationKey);
      const name = shortFileName(path);
      return {
        ok: true,
        name,
        fromPath: String(path || ''),
        toPath: `${dest ? dest.path : MOCK_WORKSPACE_ROOT}/${name}`,
        destinationKey: String(destinationKey || ''),
        destinationLabel: dest ? dest.label : String(destinationKey || ''),
        sourcesUpdated: false,
        externalDbsUpdated: false,
        peopleUpdated: false,
        maculaUpdated: false
      };
    },
    async deleteDownloadInboxItem({ path }) {
      return {
        ok: true,
        deleted: true,
        deletedCount: 1,
        deletedPath: String(path || '')
      };
    },
    async applyDownloadInboxBatch({ actions = [] } = {}) {
      const list = Array.isArray(actions) ? actions : [];
      let movedCount = 0;
      let deletedCount = 0;
      let skippedCount = 0;
      for (const a of list) {
        if (!a || !a.path) {
          skippedCount++;
          continue;
        }
        if (a.action === 'move' && a.destinationKey) movedCount++;
        else if (a.action === 'delete') deletedCount++;
        else skippedCount++;
      }
      return {
        ok: true,
        movedCount,
        deletedCount,
        skippedCount,
        failedCount: 0,
        moved: [],
        errors: [],
        sourcesUpdated: false,
        externalDbsUpdated: false,
        peopleUpdated: false,
        maculaUpdated: false
      };
    },
    async openWorkspaceFolder({ folderKey = 'root' } = {}) {
      const key = String(folderKey || 'root');
      return {
        opened: false,
        method: 'web_fallback',
        folderPath: MOCK_WORKSPACE_FOLDERS[key] || MOCK_WORKSPACE_ROOT,
        folderKey: key
      };
    },
    async getMaculaDb() {
      const expected = `${MOCK_WORKSPACE_FOLDERS.maculaDbDir}/macula_bible.db`;
      return {
        path: mockState.maculaDbPath,
        savedPath: mockState.maculaDbPath,
        expectedPath: expected,
        exists: Boolean(mockState.maculaDbPath),
        valid: Boolean(mockState.maculaDbPath),
        sizeBytes: 0,
        tokensCount: 0,
        conditionalsCount: 0,
        speakersCount: 0,
        treesCount: 0
      };
    },
    async setMaculaDb({ path }) {
      mockState.maculaDbPath = String(path || '').trim();
      return {
        path: mockState.maculaDbPath,
        valid: Boolean(mockState.maculaDbPath),
        sizeBytes: 0,
        tokensCount: 0,
        conditionalsCount: 0,
        speakersCount: 0,
        treesCount: 0
      };
    },
    async queryMaculaDb() {
      return { rows: [] };
    },
    async listExternalLinguisticDbs() {
      return {
        ok: true,
        permissionRequired: false,
        bancosDir: MOCK_WORKSPACE_FOLDERS.databases,
        databases: []
      };
    },
    async queryExternalLinguisticDb() {
      return { rows: [] };
    },
    async getStorageRoots() {
      return {
        roots: [
          { name: 'Armazenamento Interno (Simulado)', path: '/storage/emulated/0', isRemovable: false }
        ]
      };
    },
    async listDirectory({ path }) {
      return {
        currentPath: path || '/storage/emulated/0',
        parentPath: '',
        canRead: true,
        directories: [],
        files: []
      };
    },
    async listPeopleDirectory({ path }) {
      return {
        currentPath: path || '/storage/emulated/0',
        parentPath: '',
        canRead: true,
        directories: [],
        files: []
      };
    },
    async getPeopleDb() {
      return {
        path: mockState.peopleDbPath,
        savedPath: mockState.peopleDbPath,
        exists: Boolean(mockState.peopleDbPath)
      };
    },
    async setPeopleDb({ path }) {
      mockState.peopleDbPath = String(path || '').trim();
      return {
        path: mockState.peopleDbPath,
        valid: Boolean(mockState.peopleDbPath),
        peopleCount: 0,
        treesCount: 0
      };
    },
    async queryPeopleDb() {
      return { rows: [] };
    },
    async addSource() {
      return {
        sourceId: 1,
        addedCount: 0,
        sources: mockState.sources,
        modules: mockState.modules
      };
    },
    async removeSource() {
      return { removed: true, sources: mockState.sources, modules: mockState.modules };
    },
    async listSources() {
      return { sources: mockState.sources };
    },
    async listModules() {
      return { modules: mockState.modules };
    },
    async refreshSources() {
      return { sources: mockState.sources, modules: mockState.modules };
    },
    async syncChangedSources() {
      return { changed: false };
    },
    async setModuleFavorite({ moduleId, favorite }) {
      mockState.modules.forEach((m) => {
        if (m.id === moduleId) m.isFavorite = Boolean(favorite);
      });
      return { updated: true, modules: mockState.modules };
    },
    async openModuleFolder({ path }) {
      return {
        opened: false,
        method: 'web_fallback',
        folderPath: parentFolderPath(path),
        fileName: shortFileName(path)
      };
    },
    async queryModule({ sql }) {
      const upper = String(sql || '').toUpperCase();
      if (upper.includes('DISTINCT BOOK')) {
        return { rows: [{ Book: 1 }] };
      }
      if (upper.includes('DISTINCT CHAPTER')) {
        return { rows: [{ Chapter: 1 }] };
      }
      return { rows: mockVerses };
    },
    async syncCommentaryIndex() {
      return {
        ready: false,
        indexing: false,
        indexedCount: 0,
        totalCount: 0,
        newlyIndexed: 0,
        elapsedMs: 0
      };
    },
    async queryCommentaryCoverage() {
      return {
        ready: false,
        indexing: false,
        indexedCount: 0,
        totalCount: 0,
        matches: []
      };
    },
    async syncDictionaryIndex() {
      return {
        ready: false,
        indexing: false,
        indexedCount: 0,
        totalCount: 0,
        newlyIndexed: 0,
        elapsedMs: 0
      };
    },
    async queryDictionaryTerm() {
      return {
        ready: false,
        indexing: false,
        indexedCount: 0,
        totalCount: 0,
        matches: []
      };
    },
    async closeAllModules() {
      return { closed: true };
    },
    // Fallbacks Web para o Explorador de Arquivos Dual-Pane (Fase 17A)
    async fmListDirectory({ path = '' } = {}) {
      const cur = String(path || MOCK_WORKSPACE_ROOT).trim() || MOCK_WORKSPACE_ROOT;
      return {
        ok: true,
        currentPath: cur,
        parentPath: parentFolderPath(cur),
        canRead: true,
        canWrite: false,
        folderCount: 0,
        fileCount: 0,
        entries: []
      };
    },
    async fmCreateFolder({ parentPath = '', folderName = '' } = {}) {
      return {
        ok: false,
        path: `${parentPath}/${folderName}`,
        name: folderName
      };
    },
    async fmRename({ path = '', newName = '' } = {}) {
      return {
        ok: false,
        fromPath: path,
        toPath: `${parentFolderPath(path)}/${newName}`,
        name: newName
      };
    },
    async fmDelete() {
      return { ok: false, deletedCount: 0, failedCount: 0, errors: [] };
    },
    async fmCopy() {
      return { ok: false, copiedCount: 0, failedCount: 0, errors: [] };
    },
    async fmMove() {
      return { ok: false, movedCount: 0, failedCount: 0, errors: [] };
    },
    async fmGetProperties({ path = '' } = {}) {
      return {
        ok: false,
        name: shortFileName(path),
        path,
        parentPath: parentFolderPath(path),
        isDirectory: false,
        sizeBytes: 0,
        lastModified: 0,
        mimeType: 'application/octet-stream'
      };
    },
    async fmGetDocumentPreview({ path = '' } = {}) {
      return {
        ok: false,
        path,
        name: shortFileName(path),
        format: '',
        title: shortFileName(path),
        author: '',
        pageCount: 0,
        sizeBytes: 0,
        coverDataUrl: ''
      };
    },
    // Fallbacks Web para o Conversor EPUB -> PDF Livro Físico (Fase 17B)
    async epubInspectForPdf({ path = '' } = {}) {
      return {
        ok: false,
        path,
        fileName: shortFileName(path),
        sizeBytes: 0,
        title: shortFileName(path),
        author: '',
        publisher: '',
        language: '',
        hasCover: false,
        coverDataUrl: '',
        chapterCount: 0,
        totalWords: 0,
        estimatedPages: 0,
        chapters: []
      };
    },
    async epubConvertToPdf({ path = '', outputPath = '' } = {}) {
      return {
        ok: false,
        sourcePath: path,
        outputPath,
        fileName: '',
        title: shortFileName(path),
        author: '',
        chapterCount: 0,
        pageCount: 0,
        sizeBytes: 0,
        elapsedMs: 0
      };
    },
    // Fallbacks Web para o Criador de Módulos MySword (Fase 17C)
    async msbListProjects() {
      const map = readMockJsonMap(MOCK_MSB_STORAGE_KEY);
      const list = Object.values(map)
        .filter((p) => p && typeof p === 'object')
        .map((p) => ({
          id: p.id || '',
          kind: p.kind || 'dictionary',
          title: (p.meta && p.meta.title) || '',
          abbreviation: (p.meta && p.meta.abbreviation) || '',
          description: (p.meta && p.meta.description) || '',
          language: (p.meta && p.meta.language) || 'PT',
          entryCount: Array.isArray(p.entries) ? p.entries.length : 0,
          updatedAt: Number(p.updatedAt) || 0,
          createdAt: Number(p.createdAt) || 0,
          lastCompiledPath: p.lastCompiledPath || '',
          lastCompiledAt: Number(p.lastCompiledAt) || 0,
          sizeBytes: 0
        }))
        .sort((a, b) => b.updatedAt - a.updatedAt);
      return {
        ok: true,
        draftsDir: `${MOCK_WORKSPACE_FOLDERS.backups}/MySwordBuilder`,
        projects: list
      };
    },
    async msbLoadProject({ projectId = '' } = {}) {
      const map = readMockJsonMap(MOCK_MSB_STORAGE_KEY);
      const proj = map[String(projectId || '').trim()];
      if (!proj) {
        throw new Error(`Projeto não encontrado: ${projectId}`);
      }
      return { ok: true, project: proj, filePath: '' };
    },
    async msbSaveProject({ project = null } = {}) {
      if (!project || typeof project !== 'object') {
        throw new Error('Dados do projeto não informados.');
      }
      const now = Date.now();
      const id = String(project.id || `msproj_${now}`).trim();
      const saved = {
        ...project,
        id,
        createdAt: Number(project.createdAt) || now,
        updatedAt: now
      };
      const map = readMockJsonMap(MOCK_MSB_STORAGE_KEY);
      map[id] = saved;
      writeMockJsonMap(MOCK_MSB_STORAGE_KEY, map);
      return {
        ok: true,
        id,
        updatedAt: now,
        entryCount: Array.isArray(saved.entries) ? saved.entries.length : 0,
        filePath: '',
        sizeBytes: JSON.stringify(saved).length
      };
    },
    async msbDeleteProject({ projectId = '' } = {}) {
      const id = String(projectId || '').trim();
      const map = readMockJsonMap(MOCK_MSB_STORAGE_KEY);
      delete map[id];
      writeMockJsonMap(MOCK_MSB_STORAGE_KEY, map);
      return { ok: true, id, deleted: true };
    },
    async msbImportFromFile({ path = '', kind = 'dictionary' } = {}) {
      return {
        ok: false,
        sourceFormat: '',
        fileName: shortFileName(path),
        detectedKind: kind,
        meta: { title: shortFileName(path), language: 'PT' },
        entries: [],
        importedCount: 0,
        totalPages: 0,
        notes: ['Importação nativa de arquivos disponível apenas no aplicativo Android.']
      };
    },
    async msbValidateProject({ project = null } = {}) {
      const entries = Array.isArray(project && project.entries) ? project.entries : [];
      const meta = (project && project.meta) || {};
      const errors = [];
      if (!String(meta.title || '').trim()) errors.push('Metadados: informe o Título do módulo.');
      if (!String(meta.abbreviation || '').trim()) errors.push('Metadados: informe a Abreviação do módulo.');
      if (!entries.length) errors.push('O módulo ainda não possui nenhuma entrada/registro para compilar.');
      return {
        ok: true,
        valid: errors.length === 0,
        kind: (project && project.kind) || 'dictionary',
        totalEntries: entries.length,
        validEntries: entries.length,
        uniqueEntries: entries.length,
        emptyTextCount: 0,
        duplicateCount: 0,
        tagWarningCount: 0,
        errorCount: errors.length,
        warningCount: 0,
        errors,
        warnings: [],
        suggestedFileName: `${meta.abbreviation || 'Modulo'}.dct.mybible`
      };
    },
    async msbCompileProject() {
      return {
        ok: false,
        stage: 'web_fallback',
        message: 'A compilação SQLite (.mybible) requer o aplicativo Android instalado.'
      };
    },
    async msbExtractDocument({ path = '' } = {}) {
      return {
        ok: false,
        format: '',
        fileName: shortFileName(path),
        meta: { title: shortFileName(path), author: '', publisher: '', language: 'PT' },
        pages: [],
        error: 'Extração nativa de documentos requer o aplicativo Android instalado.'
      };
    },
    async msbInstallModule() {
      return {
        ok: false,
        message: 'A instalação do módulo (.mybible) requer o aplicativo Android instalado.'
      };
    },
    // Fallbacks Web para o Tradutor de PDF/EPUB por IA (Fase 17D)
    async dtListJobs() {
      const map = readMockJsonMap(MOCK_DT_STORAGE_KEY);
      const list = Object.values(map)
        .filter((j) => j && typeof j === 'object')
        .map((j) => ({
          id: j.id || '',
          title: j.title || '',
          translatedTitle: j.translatedTitle || '',
          author: j.author || '',
          sourceFileName: j.sourceFileName || '',
          sourceFormat: j.sourceFormat || '',
          sourceLang: j.sourceLang || 'auto',
          targetLang: j.targetLang || 'pt-BR',
          chapterCount: Number(j.chapterCount) || 0,
          totalChunks: Number(j.totalChunks) || 0,
          completedChunks: Number(j.completedChunks) || 0,
          lastOutputPath: j.lastOutputPath || '',
          lastOutputFormat: j.lastOutputFormat || '',
          updatedAt: Number(j.updatedAt) || 0,
          createdAt: Number(j.createdAt) || 0,
          sizeBytes: 0
        }))
        .sort((a, b) => b.updatedAt - a.updatedAt);
      return {
        ok: true,
        jobsDir: `${MOCK_WORKSPACE_FOLDERS.backups}/DocTranslator`,
        jobs: list
      };
    },
    async dtLoadJob({ jobId = '' } = {}) {
      const map = readMockJsonMap(MOCK_DT_STORAGE_KEY);
      const job = map[String(jobId || '').trim()];
      if (!job) throw new Error(`Trabalho de tradução não encontrado: ${jobId}`);
      return { ok: true, job, filePath: '' };
    },
    async dtDeleteJob({ jobId = '' } = {}) {
      const id = String(jobId || '').trim();
      const map = readMockJsonMap(MOCK_DT_STORAGE_KEY);
      delete map[id];
      writeMockJsonMap(MOCK_DT_STORAGE_KEY, map);
      return { ok: true, id, deleted: true };
    },
    async dtCreateJob() {
      throw new Error('A extração nativa de PDF/EPUB para tradução requer o aplicativo Android instalado.');
    },
    async dtSaveChunk({ jobId = '', chunkIndex = -1, payload = {} } = {}) {
      const id = String(jobId || '').trim();
      const map = readMockJsonMap(MOCK_DT_STORAGE_KEY);
      const job = map[id];
      if (!job) throw new Error(`Trabalho não encontrado: ${id}`);
      const chunks = Array.isArray(job.chunks) ? job.chunks : [];
      if (chunkIndex >= 0 && chunkIndex < chunks.length && payload) {
        chunks[chunkIndex] = { ...chunks[chunkIndex], ...payload, updatedAt: Date.now() };
      }
      if (payload && typeof payload === 'object') {
        if (payload.translatedTitle !== undefined) job.translatedTitle = payload.translatedTitle;
        if (payload.contextSummary !== undefined) job.contextSummary = payload.contextSummary;
        if (Array.isArray(payload.glossary)) job.glossary = payload.glossary;
      }
      job.completedChunks = chunks.filter((c) => c && c.status === 'done').length;
      job.updatedAt = Date.now();
      map[id] = job;
      writeMockJsonMap(MOCK_DT_STORAGE_KEY, map);
      return {
        ok: true,
        id,
        completedChunks: job.completedChunks,
        totalChunks: chunks.length,
        errorChunks: chunks.filter((c) => c && c.status === 'error').length,
        updatedAt: job.updatedAt
      };
    },
    async dtExportJob() {
      throw new Error('A remontagem nativa em EPUB/PDF requer o aplicativo Android instalado.');
    }
  };
}

const fallback = createWebFallback();

function invokeMethod(methodName, payload) {
  const nativePlugin = getNativePlugin();
  if (nativePlugin && typeof nativePlugin[methodName] === 'function') {
    return payload === undefined
      ? nativePlugin[methodName]()
      : nativePlugin[methodName](payload);
  }
  const fn = fallback[methodName];
  if (typeof fn !== 'function') {
    return Promise.reject(new Error(`Método nativo indisponível: ${methodName}`));
  }
  return payload === undefined ? fn() : fn(payload);
}

async function runLogged(scope, label, detailMeta, callFn) {
  try {
    return await callFn();
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    appLogger.error(scope, `${label}: ${msg}`, detailMeta);
    throw err;
  }
}

export const nativeBridge = {
  isNative() {
    return Boolean(getNativePlugin());
  },

  isWorkspaceInboxSupported() {
    const p = getNativePlugin();
    return Boolean(p && typeof p.processDownloadInbox === 'function');
  },

  isWorkspaceBatchSupported() {
    const p = getNativePlugin();
    return Boolean(p && typeof p.applyDownloadInboxBatch === 'function');
  },

  isMaculaDbSupported() {
    const p = getNativePlugin();
    return Boolean(p && typeof p.queryMaculaDb === 'function');
  },

  isExternalLinguisticDbSupported() {
    const p = getNativePlugin();
    return Boolean(
      p &&
      typeof p.listExternalLinguisticDbs === 'function' &&
      typeof p.queryExternalLinguisticDb === 'function'
    );
  },

  isFileManagerSupported() {
    const p = getNativePlugin();
    return Boolean(p && typeof p.fmListDirectory === 'function');
  },

  isEpubToPdfSupported() {
    const p = getNativePlugin();
    return Boolean(
      p &&
      typeof p.epubInspectForPdf === 'function' &&
      typeof p.epubConvertToPdf === 'function'
    );
  },

  isMySwordBuilderSupported() {
    const p = getNativePlugin();
    return Boolean(
      p &&
      typeof p.msbSaveProject === 'function' &&
      typeof p.msbCompileProject === 'function'
    );
  },

  isDocTranslatorSupported() {
    const p = getNativePlugin();
    return Boolean(
      p &&
      typeof p.dtCreateJob === 'function' &&
      typeof p.dtExportJob === 'function'
    );
  },

  checkStoragePermission() {
    return runLogged('NATIVE', 'checkStoragePermission', '', () =>
      invokeMethod('checkStoragePermission')
    );
  },

  requestStoragePermission() {
    return runLogged('NATIVE', 'requestStoragePermission', '', () =>
      invokeMethod('requestStoragePermission')
    );
  },

  ensureWorkspaceFolders() {
    return runLogged('WORKSPACE', 'ensureWorkspaceFolders', '', () =>
      invokeMethod('ensureWorkspaceFolders')
    );
  },

  inspectClearBibleWorkspace() {
    return runLogged('WORKSPACE', 'inspectClearBibleWorkspace', '', () =>
      invokeMethod('inspectClearBibleWorkspace')
    );
  },

  processDownloadInbox() {
    return runLogged('INBOX', 'processDownloadInbox', '', () =>
      invokeMethod('processDownloadInbox')
    );
  },

  diagnoseEbAppModules() {
    return runLogged('INBOX', 'diagnoseEbAppModules', '', () =>
      invokeMethod('diagnoseEbAppModules')
    );
  },

  moveDownloadInboxItem(path, destinationKey) {
    const cleanPath = String(path || '').trim();
    const cleanDest = String(destinationKey || '').trim();
    return runLogged('INBOX', 'moveDownloadInboxItem', { file: shortFileName(cleanPath), destinationKey: cleanDest }, () =>
      invokeMethod('moveDownloadInboxItem', {
        path: cleanPath,
        destinationKey: cleanDest
      })
    );
  },

  deleteDownloadInboxItem(path) {
    const cleanPath = String(path || '').trim();
    return runLogged('INBOX', 'deleteDownloadInboxItem', { file: shortFileName(cleanPath) }, () =>
      invokeMethod('deleteDownloadInboxItem', { path: cleanPath })
    );
  },

  applyDownloadInboxBatch(actions = []) {
    const list = Array.isArray(actions) ? actions : [];
    return runLogged('INBOX', 'applyDownloadInboxBatch', { count: list.length }, () =>
      invokeMethod('applyDownloadInboxBatch', { actions: list })
    );
  },

  openWorkspaceFolder(folderKey = 'root') {
    const cleanKey = String(folderKey || 'root').trim() || 'root';
    return runLogged('WORKSPACE', 'openWorkspaceFolder', { folderKey: cleanKey }, () =>
      invokeMethod('openWorkspaceFolder', { folderKey: cleanKey })
    );
  },

  getMaculaDb() {
    return runLogged('MACULA', 'getMaculaDb', '', () =>
      invokeMethod('getMaculaDb')
    );
  },

  setMaculaDb(path) {
    const cleanPath = String(path || '').trim();
    return runLogged('MACULA', 'setMaculaDb', { file: shortFileName(cleanPath) }, () =>
      invokeMethod('setMaculaDb', { path: cleanPath })
    );
  },

  queryMaculaDb(path, sql, params = []) {
    const cleanPath = String(path || '').trim();
    const strParams = Array.isArray(params) ? params.map(String) : [];
    const meta = {
      file: cleanPath ? shortFileName(cleanPath) : 'macula_bible.db',
      sql: String(sql || '').slice(0, 480),
      params: strParams.slice(0, 12)
    };
    return runLogged('MACULA_SQL', `queryMaculaDb (${meta.file})`, meta, () =>
      invokeMethod('queryMaculaDb', {
        path: cleanPath,
        sql,
        params: strParams
      })
    );
  },

  listExternalLinguisticDbs() {
    return runLogged('EXT_DB', 'listExternalLinguisticDbs', '', () =>
      invokeMethod('listExternalLinguisticDbs')
    );
  },

  queryExternalLinguisticDb(path, sql, params = []) {
    const cleanPath = String(path || '').trim();
    const strParams = Array.isArray(params) ? params.map(String) : [];
    const meta = {
      file: shortFileName(cleanPath),
      sql: String(sql || '').slice(0, 480),
      params: strParams.slice(0, 12)
    };
    return runLogged('EXT_DB_SQL', `queryExternalLinguisticDb (${meta.file})`, meta, () =>
      invokeMethod('queryExternalLinguisticDb', {
        path: cleanPath,
        sql,
        params: strParams
      })
    );
  },

  getStorageRoots() {
    return runLogged('NATIVE', 'getStorageRoots', '', () =>
      invokeMethod('getStorageRoots')
    );
  },

  listDirectory(path, formatId = 'mysword_bbl') {
    return runLogged('NATIVE', 'listDirectory', { path, formatId }, () =>
      invokeMethod('listDirectory', { path, formatId })
    );
  },

  listPeopleDirectory(path) {
    return runLogged('NATIVE', 'listPeopleDirectory', { path }, () =>
      invokeMethod('listPeopleDirectory', { path })
    );
  },

  getPeopleDb() {
    return runLogged('PEOPLE', 'getPeopleDb', '', () =>
      invokeMethod('getPeopleDb')
    );
  },

  setPeopleDb(path) {
    return runLogged('PEOPLE', 'setPeopleDb', { file: shortFileName(path) }, () =>
      invokeMethod('setPeopleDb', { path: String(path || '').trim() })
    );
  },

  queryPeopleDb(path, sql, params = []) {
    const strParams = Array.isArray(params) ? params.map(String) : [];
    const meta = {
      file: shortFileName(path),
      sql: String(sql || '').slice(0, 480),
      params: strParams.slice(0, 12)
    };
    return runLogged('PEOPLE_SQL', `queryPeopleDb (${meta.file})`, meta, () =>
      invokeMethod('queryPeopleDb', {
        path: String(path || '').trim(),
        sql,
        params: strParams
      })
    );
  },

  addSource({
    path,
    mode = 'file',
    recursive = false,
    resourceKind = 'bible',
    formatId = 'mysword_bbl'
  }) {
    return runLogged('NATIVE', 'addSource', { path, mode, recursive, resourceKind, formatId }, () =>
      invokeMethod('addSource', {
        path,
        mode,
        recursive: Boolean(recursive),
        resourceKind,
        formatId
      })
    );
  },

  removeSource(sourceId) {
    return runLogged('NATIVE', 'removeSource', { sourceId }, () =>
      invokeMethod('removeSource', { sourceId: Number(sourceId) })
    );
  },

  listSources() {
    return runLogged('NATIVE', 'listSources', '', () =>
      invokeMethod('listSources')
    );
  },

  listModules(resourceKind = null) {
    const payload = resourceKind ? { resourceKind } : {};
    return runLogged('NATIVE', 'listModules', payload, () =>
      invokeMethod('listModules', payload)
    );
  },

  refreshSources() {
    return runLogged('NATIVE', 'refreshSources', '', () =>
      invokeMethod('refreshSources')
    );
  },

  syncChangedSources() {
    return runLogged('NATIVE', 'syncChangedSources', '', () =>
      invokeMethod('syncChangedSources')
    );
  },

  setModuleFavorite(moduleId, favorite) {
    return runLogged('NATIVE', 'setModuleFavorite', { moduleId, favorite }, () =>
      invokeMethod('setModuleFavorite', {
        moduleId: Number(moduleId),
        favorite: Boolean(favorite)
      })
    );
  },

  openModuleFolder(path) {
    const cleanPath = String(path || '').trim();
    return runLogged('NATIVE', 'openModuleFolder', { file: shortFileName(cleanPath) }, () =>
      invokeMethod('openModuleFolder', { path: cleanPath })
    );
  },

  queryModule(path, sql, params = []) {
    const strParams = Array.isArray(params) ? params.map(String) : [];
    const meta = {
      file: shortFileName(path),
      sql: String(sql || '').slice(0, 480),
      params: strParams.slice(0, 12)
    };
    return runLogged('SQL', `queryModule (${meta.file})`, meta, () =>
      invokeMethod('queryModule', {
        path,
        sql,
        params: strParams
      })
    );
  },

  syncCommentaryIndex() {
    return runLogged('INDEX', 'syncCommentaryIndex', '', () =>
      invokeMethod('syncCommentaryIndex')
    );
  },

  queryCommentaryCoverage(book, chapter, verse = 1) {
    const payload = {
      book: Math.max(1, Number(book) || 1),
      chapter: Math.max(1, Number(chapter) || 1),
      verse: Math.max(1, Number(verse) || 1)
    };
    return runLogged('INDEX', 'queryCommentaryCoverage', payload, () =>
      invokeMethod('queryCommentaryCoverage', payload)
    );
  },

  syncDictionaryIndex() {
    return runLogged('INDEX', 'syncDictionaryIndex', '', () =>
      invokeMethod('syncDictionaryIndex')
    );
  },

  queryDictionaryTerm(term, candidates = []) {
    const cleanTerm = String(term || '').trim();
    const list = Array.isArray(candidates)
      ? candidates.map((c) => String(c || '').trim()).filter(Boolean).slice(0, 16)
      : [];
    const payload = { term: cleanTerm, candidates: list };
    return runLogged('INDEX', 'queryDictionaryTerm', { term: cleanTerm, count: list.length }, () =>
      invokeMethod('queryDictionaryTerm', payload)
    );
  },

  closeAllModules() {
    return runLogged('NATIVE', 'closeAllModules', '', () =>
      invokeMethod('closeAllModules')
    );
  },

  // =========================================================================
  // EXPLORADOR DE ARQUIVOS DUAL-PANE (FASE 17A)
  // =========================================================================

  fmListDirectory({ path = '', showHidden = false, sortBy = 'name', sortDir = 'asc' } = {}) {
    const cleanPath = String(path || '').trim();
    return runLogged('FM', 'fmListDirectory', { path: cleanPath, sortBy, sortDir }, () =>
      invokeMethod('fmListDirectory', {
        path: cleanPath,
        showHidden: Boolean(showHidden),
        sortBy: String(sortBy || 'name'),
        sortDir: String(sortDir || 'asc')
      })
    );
  },

  fmCreateFolder(parentPath, folderName) {
    const cleanParent = String(parentPath || '').trim();
    const cleanName = String(folderName || '').trim();
    return runLogged('FM', 'fmCreateFolder', { parentPath: cleanParent, folderName: cleanName }, () =>
      invokeMethod('fmCreateFolder', {
        parentPath: cleanParent,
        folderName: cleanName
      })
    );
  },

  fmRename(path, newName) {
    const cleanPath = String(path || '').trim();
    const cleanNew = String(newName || '').trim();
    return runLogged('FM', 'fmRename', { file: shortFileName(cleanPath), newName: cleanNew }, () =>
      invokeMethod('fmRename', {
        path: cleanPath,
        newName: cleanNew
      })
    );
  },

  fmDelete(paths = []) {
    const list = (Array.isArray(paths) ? paths : [paths])
      .map((p) => String(p || '').trim())
      .filter(Boolean);
    return runLogged('FM', 'fmDelete', { count: list.length }, () =>
      invokeMethod('fmDelete', { paths: list })
    );
  },

  fmCopy(paths = [], destDirPath = '', overwrite = false) {
    const list = (Array.isArray(paths) ? paths : [paths])
      .map((p) => String(p || '').trim())
      .filter(Boolean);
    const cleanDest = String(destDirPath || '').trim();
    return runLogged('FM', 'fmCopy', { count: list.length, destDirPath: cleanDest }, () =>
      invokeMethod('fmCopy', {
        paths: list,
        destDirPath: cleanDest,
        overwrite: Boolean(overwrite)
      })
    );
  },

  fmMove(paths = [], destDirPath = '', overwrite = false) {
    const list = (Array.isArray(paths) ? paths : [paths])
      .map((p) => String(p || '').trim())
      .filter(Boolean);
    const cleanDest = String(destDirPath || '').trim();
    return runLogged('FM', 'fmMove', { count: list.length, destDirPath: cleanDest }, () =>
      invokeMethod('fmMove', {
        paths: list,
        destDirPath: cleanDest,
        overwrite: Boolean(overwrite)
      })
    );
  },

  fmGetProperties(path) {
    const cleanPath = String(path || '').trim();
    return runLogged('FM', 'fmGetProperties', { file: shortFileName(cleanPath) }, () =>
      invokeMethod('fmGetProperties', { path: cleanPath })
    );
  },

  fmGetDocumentPreview(path, maxWidth = 280) {
    const cleanPath = String(path || '').trim();
    const safeW = Math.max(140, Math.min(420, Number(maxWidth) || 280));
    return runLogged('FM', 'fmGetDocumentPreview', { file: shortFileName(cleanPath), maxWidth: safeW }, () =>
      invokeMethod('fmGetDocumentPreview', {
        path: cleanPath,
        maxWidth: safeW
      })
    );
  },

  // =========================================================================
  // CONVERSOR EPUB -> PDF COM APARÊNCIA DE LIVRO FÍSICO (FASE 17B)
  // =========================================================================

  epubInspectForPdf(path) {
    const cleanPath = String(path || '').trim();
    return runLogged('EPUB_PDF', 'epubInspectForPdf', { file: shortFileName(cleanPath) }, () =>
      invokeMethod('epubInspectForPdf', { path: cleanPath })
    );
  },

  epubConvertToPdf(path, outputPath = '', options = {}) {
    const cleanPath = String(path || '').trim();
    const cleanOut = String(outputPath || '').trim();
    const safeOpts = options && typeof options === 'object' ? { ...options } : {};
    return runLogged('EPUB_PDF', 'epubConvertToPdf', {
      file: shortFileName(cleanPath),
      pageSize: safeOpts.pageSize || '14x21',
      paperStyle: safeOpts.paperStyle || 'scanned'
    }, () =>
      invokeMethod('epubConvertToPdf', {
        path: cleanPath,
        outputPath: cleanOut,
        options: safeOpts
      })
    );
  },

  // =========================================================================
  // CRIADOR DE MÓDULOS MYSWORD .bbl/.cmt/.dct/.bok (FASE 17C)
  // =========================================================================

  msbListProjects() {
    return runLogged('MSB', 'msbListProjects', '', () =>
      invokeMethod('msbListProjects')
    );
  },

  msbLoadProject(projectId) {
    const cleanId = String(projectId || '').trim();
    return runLogged('MSB', 'msbLoadProject', { projectId: cleanId }, () =>
      invokeMethod('msbLoadProject', { projectId: cleanId })
    );
  },

  msbSaveProject(project) {
    const safeProj = project && typeof project === 'object' ? project : {};
    return runLogged('MSB', 'msbSaveProject', {
      id: safeProj.id || '',
      kind: safeProj.kind || '',
      entries: Array.isArray(safeProj.entries) ? safeProj.entries.length : 0
    }, () =>
      invokeMethod('msbSaveProject', { project: safeProj })
    );
  },

  msbDeleteProject(projectId) {
    const cleanId = String(projectId || '').trim();
    return runLogged('MSB', 'msbDeleteProject', { projectId: cleanId }, () =>
      invokeMethod('msbDeleteProject', { projectId: cleanId })
    );
  },

  msbImportFromFile(path, kind = 'dictionary', options = {}) {
    const cleanPath = String(path || '').trim();
    const cleanKind = String(kind || 'dictionary').trim();
    const safeOpts = options && typeof options === 'object' ? { ...options } : {};
    return runLogged('MSB', 'msbImportFromFile', {
      file: shortFileName(cleanPath),
      kind: cleanKind
    }, () =>
      invokeMethod('msbImportFromFile', {
        path: cleanPath,
        kind: cleanKind,
        options: safeOpts
      })
    );
  },

  msbValidateProject(project) {
    const safeProj = project && typeof project === 'object' ? project : {};
    return runLogged('MSB', 'msbValidateProject', {
      id: safeProj.id || '',
      kind: safeProj.kind || '',
      entries: Array.isArray(safeProj.entries) ? safeProj.entries.length : 0
    }, () =>
      invokeMethod('msbValidateProject', { project: safeProj })
    );
  },

  msbCompileProject(project, outputDir = '', overwrite = false) {
    const safeProj = project && typeof project === 'object' ? project : {};
    const cleanOut = String(outputDir || '').trim();
    return runLogged('MSB', 'msbCompileProject', {
      id: safeProj.id || '',
      kind: safeProj.kind || '',
      outputDir: cleanOut,
      overwrite: Boolean(overwrite)
    }, () =>
      invokeMethod('msbCompileProject', {
        project: safeProj,
        outputDir: cleanOut,
        overwrite: Boolean(overwrite)
      })
    );
  },

  msbExtractDocument(path) {
    const cleanPath = String(path || '').trim();
    return runLogged('MSB', 'msbExtractDocument', {
      file: shortFileName(cleanPath)
    }, () =>
      invokeMethod('msbExtractDocument', { path: cleanPath })
    );
  },

  msbInstallModule(stagingPath, kind = 'dictionary', overwrite = true) {
    const cleanPath = String(stagingPath || '').trim();
    const cleanKind = String(kind || 'dictionary').trim();
    return runLogged('MSB', 'msbInstallModule', {
      file: shortFileName(cleanPath),
      kind: cleanKind
    }, () =>
      invokeMethod('msbInstallModule', {
        stagingPath: cleanPath,
        kind: cleanKind,
        overwrite: Boolean(overwrite)
      })
    );
  },

  // =========================================================================
  // TRADUTOR DE PDF E EPUB POR IA (FASE 17D)
  // =========================================================================

  dtListJobs() {
    return runLogged('DOC_TR', 'dtListJobs', '', () =>
      invokeMethod('dtListJobs')
    );
  },

  dtLoadJob(jobId) {
    const cleanId = String(jobId || '').trim();
    return runLogged('DOC_TR', 'dtLoadJob', { jobId: cleanId }, () =>
      invokeMethod('dtLoadJob', { jobId: cleanId })
    );
  },

  dtDeleteJob(jobId) {
    const cleanId = String(jobId || '').trim();
    return runLogged('DOC_TR', 'dtDeleteJob', { jobId: cleanId }, () =>
      invokeMethod('dtDeleteJob', { jobId: cleanId })
    );
  },

  dtCreateJob(path, options = {}) {
    const cleanPath = String(path || '').trim();
    const safeOpts = options && typeof options === 'object' ? { ...options } : {};
    return runLogged('DOC_TR', 'dtCreateJob', {
      file: shortFileName(cleanPath),
      maxChunkChars: safeOpts.maxChunkChars || 3600
    }, () =>
      invokeMethod('dtCreateJob', {
        path: cleanPath,
        options: safeOpts
      })
    );
  },

  dtSaveChunk(jobId, chunkIndex = -1, payload = {}) {
    const cleanId = String(jobId || '').trim();
    const safeIdx = Number.isInteger(Number(chunkIndex)) ? Number(chunkIndex) : -1;
    const safePayload = payload && typeof payload === 'object' ? payload : {};
    return runLogged('DOC_TR', 'dtSaveChunk', {
      jobId: cleanId,
      chunkIndex: safeIdx,
      status: safePayload.status || ''
    }, () =>
      invokeMethod('dtSaveChunk', {
        jobId: cleanId,
        chunkIndex: safeIdx,
        payload: safePayload
      })
    );
  },

  dtExportJob(jobId, format = 'epub', outputDir = '', pdfOptions = {}) {
    const cleanId = String(jobId || '').trim();
    const cleanFmt = String(format || 'epub').trim().toLowerCase();
    const cleanDir = String(outputDir || '').trim();
    const safePdfOpts = pdfOptions && typeof pdfOptions === 'object' ? { ...pdfOptions } : {};
    return runLogged('DOC_TR', 'dtExportJob', {
      jobId: cleanId,
      format: cleanFmt,
      outputDir: cleanDir
    }, () =>
      invokeMethod('dtExportJob', {
        jobId: cleanId,
        format: cleanFmt,
        outputDir: cleanDir,
        pdfOptions: safePdfOpts
      })
    );
  },

  async readClipboard() {
    if (!this.isNative()) return { ok: false, text: '' };
    try {
      const res = await invokeMethod('readClipboard', {});
      return {
        ok: Boolean(res && res.ok),
        text: res && typeof res.text === 'string' ? res.text : ''
      };
    } catch (err) {
      return { ok: false, text: '' };
    }
  },

  saveTextDocument(fileName, content) {
    return runLogged('EXPORT', 'saveTextDocument', { file: shortFileName(fileName) }, () =>
      invokeMethod('saveTextDocument', {
        fileName: String(fileName || 'documento.md'),
        content: String(content || '')
      })
    );
  },

  shareTextDocument(fileName, content, { mimeType = 'text/markdown', title = 'Compartilhar documento' } = {}) {
    return runLogged('EXPORT', 'shareTextDocument', { file: shortFileName(fileName) }, () =>
      invokeMethod('shareTextDocument', {
        fileName: String(fileName || 'documento.md'),
        content: String(content || ''),
        mimeType: String(mimeType || 'text/markdown'),
        title: String(title || 'Compartilhar documento')
      })
    );
  },

  // Atualização pelo GitHub (AGENTS.md §4.15): download nativo com
  // progresso e abertura do instalador do Android. Nunca instala
  // silenciosamente; a confirmação é sempre do sistema.
  downloadAndInstallApk({ url, fileName, expectedSize = 0, sha256 = '' } = {}) {
    return invokeMethod('downloadAndInstallApk', {
      url: String(url || ''),
      fileName: String(fileName || 'go-bible.apk'),
      expectedSize: Number(expectedSize) || 0,
      sha256: String(sha256 || '')
    });
  },

  installDownloadedApk(path) {
    return invokeMethod('installDownloadedApk', { path: String(path || '') });
  },

  onApkDownloadProgress(callback) {
    const plugin = getNativePlugin();
    if (!plugin || typeof plugin.addListener !== 'function' || typeof callback !== 'function') {
      return () => {};
    }
    let handle = null;
    let removed = false;
    try {
      const maybePromise = plugin.addListener('apkDownloadProgress', callback);
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then((h) => {
          handle = h;
          if (removed && handle && typeof handle.remove === 'function') handle.remove();
        }).catch(() => {});
      } else {
        handle = maybePromise;
      }
    } catch (err) { /* sem progresso: o download segue */ }
    return () => {
      removed = true;
      try {
        if (handle && typeof handle.remove === 'function') handle.remove();
      } catch (err) { /* já removido */ }
    };
  },

  async writeClipboard(text = '') {
    if (!this.isNative()) return { ok: false };
    try {
      const res = await invokeMethod('writeClipboard', { text: String(text || '') });
      return { ok: Boolean(res && res.ok) };
    } catch (err) {
      return { ok: false };
    }
  }
};

// FIM native-bridge.js
