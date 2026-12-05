/**
 * ============================================================================
 * BLUEPRINT TÉCNICO OCULTO PARA MANUTENÇÃO E EVOLUÇÃO POR IA
 * ============================================================================
 * Este módulo permanece salvo no código-fonte e no APK, mas NÃO é exibido na
 * interface normal da aba Manual em Configurações. Serve como backup completo
 * da arquitetura, convenções, arquivos, storage, CSS, regras de build e
 * histórico cumulativo de mudanças para qualquer IA que precise diagnosticar,
 * corrigir, expandir ou remover recursos no futuro mesmo sem histórico de chat.
 * ============================================================================
 */

export const AI_ARCHITECTURE_BLUEPRINT = Object.freeze({
  schemaVersion: '2.0',
  appName: 'Estudo Bíblico Digital',
  repoHint: 'fabioyshiaki/estudo-biblico',
  runtime: 'Android APK via Capacitor WebView + ES Modules vanilla em www/ (sem bundler obrigatório)',
  targetDeviceProfile: 'Tablet Android 8,8" (também responsivo para smartphone), 4 temas (paper, light, sepia, dark)',

  invariants: [
    'NUNCA alterar, sobrescrever ou gravar nos arquivos originais do usuário (.bbl.mybible, .cmt.mybible, .dct.mybible, .bok.mybible, peopledata.mybible, .pdf, .epub). Toda leitura de módulos SQLite e livros da Biblioteca é estritamente somente leitura; partes temporárias de PDF ficam exclusivamente em context.getCacheDir()/pdf_chunks/ e são apagadas após o uso; separação de páginas duplas salva sempre um NOVO PDF em Documents/EstudoBiblico/PDFs_Separados/ sem tocar no original.',
    'Na Biblioteca (SQLite privado v6), a classificação Pessoal (`category_path` / `all_categories` / `library_groups`) é EXCLUSIVA do usuário e possui blindagem nativa em `LibraryCatalogDb.updateBookMeta`: escritas com `metaSource = "ai"` NUNCA podem alterá-la.',
    'Etiquetas de origem da catalogação (`IA`, `Humano`, `Pendente`) devem aparecer SOMENTE dentro da janela do Organizador (`library-ai-organizer.js`), nunca na estante principal (`library-modal.js`).',
    'No leitor da Biblioteca (`library-reader-view.js`), Capítulos/Sumário (`library_book_toc`) e Marcações (`library_book_bookmarks`) são SEMPRE painéis separados com botões adjacentes próprios, tanto em PDF quanto em EPUB.',
    'O título da área da Biblioteca deve ser exibido sempre apenas como "Biblioteca" (sem "(PDF & EPUB)" ou "PDF/EPUB").',
    'O título da área de inteligência artificial (`gemini_ai`) deve ser exibido sempre apenas como "IA" (substituindo o antigo "IA Gemini"), reunindo as abas internas "Chat" e "Notebook".',
    'NUNCA expor ou incluir nenhuma chave de API (`proApiKey`, `freeApiKey`, `apiKey`) em relatórios copiados, logs, backups do Google Drive (`SAFE_LOCALSTORAGE_KEYS` exclui `estudo_biblico_gemini_ai_v1`) ou mensagens de diagnóstico — mascarar sempre.',
    'No Backup do Google Drive (`GoogleDriveBackupPlugin.java`), usar exclusivamente escopo mínimo `https://www.googleapis.com/auth/drive.file` com OAuth 2.0 PKCE no navegador do sistema (nunca WebView) e validar integridade SQLite antes de substituir o banco local na restauração.',
    'TODO arquivo .js em www/js/ e .mjs em scripts/ precisa passar em `node --check` (etapa 2.5 obrigatória do workflow build-android-apk.yml).',
    'Na API Gemini (v1beta, modelos gemini-4-hydrogen, gemini-3.8-flash, gemini-3.5-flash-lite): NÃO enviar `temperature`; usar `thinkingConfig.thinkingLevel` (MINIMAL|LOW|MEDIUM|HIGH); usar `functionCallingConfig.mode = "VALIDATED"` quando houver ferramentas; preservar `rawContent` intacto (incluindo thoughtSignature) no histórico de sessão.',
    'Manter `allowGoogleSearchGrounding: false` por padrão e respeitar a trava mensal local de segurança (`proMonthlyBudgetUsd` <= US$ 10,00) na Instância Pro para impedir cobranças fora dos créditos mensais do plano Google AI Pro.',
    'No segundo plano nativo (`AiBackgroundService.java`), liberar `PARTIAL_WAKE_LOCK` imediatamente ao pausar ou encerrar a tarefa para poupar bateria do tablet.',
    'SEMPRE manter `www/js/core/app-manual-content.js` (Manual visível) e `www/js/core/app-ai-blueprint.js` (este Blueprint oculto + `changelogHistory`) atualizados a cada nova funcionalidade ou alteração estrutural, carregando cumulativamente todas as mudanças.',
    'MODULARIZAÇÃO OBRIGATÓRIA: evitar arquivos únicos gigantescos. Sempre que alterar um módulo extenso, dividi-lo em arquivos menores e independentes e entregar códigos 100% completos para edição segura no tablet (nunca pedir inserção manual no meio de arquivos longos).'
  ],

  buildPipeline: {
    workflowFile: '.github/workflows/build-android-apk.yml',
    triggers: ['push na branch main', 'workflow_dispatch'],
    nodeVersion: 20,
    javaVersion: '17 (temurin)',
    steps: [
      '2.5: Validação de sintaxe `node --check` em todos www/js/**/*.js e scripts/**/*.mjs',
      '2.6: scripts/build-bible-places.mjs (base OpenBible.info)',
      '2.6.5: scripts/build-geo-layers.mjs (18 rotas bíblicas, 5 épocas políticas, Linked Places)',
      '2.6.8: scripts/build-aerial-photos.mjs (Dalman 1925 / OpenBible)',
      '2.7: scripts/build-theographic-people.mjs (pessoas e genealogia)',
      '2.8: scripts/build-theographic-events.mjs (eventos e linha do tempo)',
      '2.8.5: scripts/translate-theographic-events.mjs (tradução PT-BR, continue-on-error: true)',
      '2.9: scripts/build-bible-xrefs.mjs (referências cruzadas OpenBible)',
      '2.9.5: Gera www/build-info.js com window.__APP_BUILD_INFO__ (version 1.0.<GITHUB_RUN_NUMBER>, buildDate, commitSha, changes, lastFiles)',
      '3.5: Cache do Gradle (`actions/cache@v4` em ~/.gradle/caches e ~/.gradle/wrapper) para acelerar builds e evitar HTTP 429 do Maven Central',
      '4-7: npm install -> npx cap add android (se ausente) -> cp -rf native-android/. android/ -> npx cap sync android',
      '7.5-7.6: Restaura keystore debug via secret ANDROID_DEBUG_KEYSTORE_B64 e injeta versionCode/versionName em android/app/build.gradle',
      '7.7: Injeta `com.tom-roush:pdfbox-android:2.0.27.0` e `com.google.mlkit:text-recognition:16.0.1` no bloco dependencies de android/app/build.gradle',
      '8-9: ./gradlew assembleDebug --no-daemon -> publica artifact estudo-biblico-debug-apk'
    ]
  },

  bootSequence: [
    'www/index.html normaliza pathname para "/", instala captura inicial de erros de boot (salvos em estudo_biblico_error_logs_v1), carrega /build-info.js e Leaflet (assíncrono).',
    'Importa /js/core/topbar-sync.js (sincroniza --app-topbar-h com altura real do #topbar).',
    'Importa /js/core/app.js -> instala appLogger.installGlobalHandlers() -> executa bootstrap().',
    'bootstrap(): aplica prefs visuais, carrega estilos dinâmicos (library, people, events, xref, word-action, exegesis), dispara pré-carga assíncrona de geo-layers e aerial-photos, registra setModalAiQuickHandler e initAiQuickAssistantBar, registra registerGeminiAppBridge (incluindo openLibrary), configura appLogger.setContextProvider, inicializa GlobalBibleRefs, ReaderView, CommentaryView, DictionaryView, SelectionLookupBar e BibleSearchFab, vincula eventos de shell/estado, executa syncPermissionAndData() e restoreInitialWorkspace(), e marca window.__APP_MAIN_LOADED__ = true.'
  ],

  directoryMap: {
    'www/': ['index.html', 'build-info.js (gerado no build)', 'data/ (bases JSON geradas/embutidas como prophecies.json)'],
    'www/css/ (ordem crítica em index.html)': [
      'tokens.css', 'base.css', 'topbar.css', 'reader.css', 'interlinear.css',
      'linguistic.css', 'linguistic-totht.css', 'linguistic-shebanq.css',
      'dictionary.css', 'bible-search.css', 'modals.css', 'modals-content.css',
      'mysword-layout.css', 'commentary.css', 'maps.css', 'tablet-bars.css',
      'editorial-theme.css (v2.1 — tokens de 4 temas, #topbar, .ws-docked-overlay)',
      'editorial-overlays.css (modais base, widgets IA, Estúdio Visual)',
      'editorial-modals-extra.css (overrides de Configurações, Comentários, Book-intro, Dicionários, Personagens, Xrefs, Word-action)',
      'exegesis.css',
      'editorial-unified-v3.css (v3.4 — geometria única retangular 6/7/8/10px, Níveis 1/2/3, 7 cores dos selos de versículo, sincronia tipográfica do Dicionário)',
      'Dinâmicos/sob demanda: gemini-notebook.css, library.css (v6.1 — camada selecionável PDF, destaques de busca, modo contínuo, pinça e selos OCR), book-intro.css, events-timeline.css, people-tree.css, word-action-popover.css, xref-modal.css'
    ],
    'www/js/core/': [
      'app.js (controlador central, roteamento de workspaces, eventos e bootstrap)',
      'bible-refs.js (detecção global de referências clicáveis e botão flutuante voltar)',
      'canon.js (nomes/metadados dos livros e formatReference)',
      'events.js (eventBus e constantes EVENTS)',
      'logger.js (appLogger, histórico de versões, health checks e exportação de logs)',
      'module-capabilities.js (perfis de idioma/dicionário e preferências de roteamento/prioridades)',
      'store.js (estado reativo principal e persistência estudo_biblico_v1_state)',
      'topbar-sync.js (atualiza variável CSS --app-topbar-h)',
      'workspace-state.js (memória persistente dos 11 workspaces e vínculo Bíblia->Comentário)',
      'app-manual-content.js (manual completo visível na aba Manual)',
      'app-ai-blueprint.js (este blueprint técnico oculto para IA + changelog cumulativo)'
    ],
    'www/js/bridge/': [
      'native-bridge.js (ponte Capacitor/Android para SQLite somente leitura, permissões, fontes, índices nativos, mapas e abrir pasta)'
    ],
    'www/js/ai/': [
      'ai-background-native.js (Fase 4: ponte JS com throttle de 850ms para o plugin nativo AiBackground e escuta de ações da notificação Android)',
      'ai-background-controller.js (controlador global de 2º plano sincronizado com Foreground Service nativo + estrela pulsante #btn-ai-quick-top + painel Pausar/Retomar/Parar + histórico persistente da última tarefa, detecção de recarga do WebView com alerta vermelho, ressincronização visibilitychange e logs de erro/aviso)',
      'gemini-app-bridge.js (handlers de controle do app e buildAppContextSnapshot)',
      'gemini-client.js (callGeminiGenerateContent Dual-Instance com failover automático Pro -> Free em 402/Spend Cap/teto/429, filtro anti-falso-positivo de 429 vs 402/Prepay, detalhe HTTP real do Google em todos os erros, GeminiApiError e testGeminiConnection por instância)',
      'gemini-config.js (Dual-Instance Pro + Free Tier, MODEL_PRICING_USD, INSTANCE_PRIORITY_MODES, trava mensal USD, ritmo RPM e cota diária por instância)',
      'gemini-notebook-job-store.js (Notebook v2.1: IndexedDB dedicado estudo_biblico_ai_book_jobs_v1 para checkpoints atômicos de Leitura Integral, isolado do backup do Google Drive)',
      'gemini-notebook-book-helpers.js (Notebook v2.2: constantes, prompts, divisão de blocos, parser JSON, detector de erro retentável HTTP 408/429/500/502/503/504 e high demand sem repetir HTTP 402)',
      'gemini-notebook-book-pipeline.js (Notebook v2.2: leitura integral otimizada com passagem única <= 85k/125k chars ou blocos 75k/110k chars, maxOutputTokens 4096, 3 retentativas reais com backoff + retryAfterSec, checkpoint atômico, gravação direta no caderno e alimentação da Biblioteca v6)',
      'gemini-notebook-engine.js (Fase 3: motor Notebook v2 com 9 geradores, extração off-line de PDF com 0 tokens e ponte para leitura integral)',
      'gemini-notebook-store.js (persistência IndexedDB + fallback de cadernos, fontes, notas, mensagens e exportação .md/.json)',
      'gemini-notebook-studio-v2.js (Fase 3: 4 novos presets do Estúdio, linkifyNotebookCitations para [Fonte N] e createPodcastTtsPlayer em 2 vozes)',
      'gemini-orchestrator.js (sessões, loop de function calling, histórico salvo e exportação .md)',
      'gemini-router.js (resolveGeminiRoute integrado ao estado Pro/Free e cascata anti-429)',
      'gemini-system-prompt.js (instruções de sistema para Pesquisa, Socrático e Documentário)',
      'gemini-tools-exegesis.js (ferramentas de leitura exegética, comentários, dicionário, xrefs, estúdio, profecias e Wikipedia)',
      'gemini-tools-library.js (Fase 2: 14ª ferramenta `consultar_biblioteca_local` para busca FTS5/FTS4, filtros e indicação de livros/capítulos do acervo)',
      'gemini-tools-executor.js (despachante central executeGeminiToolCall das 14 ferramentas)',
      'gemini-tools-schema.js (declarações JSON Schema VALIDATED das 14 ferramentas)',
      'gemini-ui-renderer.js (Markdown seguro e widgets generativos: tabela, quiasmo, grafo, mapa_calor, dossie, medidas)',
      'gemini-screen-translator.js (tradução de tela -> PT-BR, proteção [[T0]] de línguas bíblicas/Strong, parser 5 camadas, índice e IndexedDB)',
      'gemini-screen-guide.js (guia contextual de todas as telas e abas de Configurações, com fallback offline)',
      'gemini-maintenance-agent.js (motor de manutenção somente leitura — diagnóstico de problemas e executor de comandos de IA)',
      'library-ai-engine.js (motor de catalogação progressiva da Biblioteca com Dual-Instance, ritmo anti-429 e segundo plano com pausa real)',
      'library-pdf-ocr-audit-engine.js (Fase 6 / v6.1: varredura off-line 0 tokens para auditar PDFs prontos/pendentes/páginas duplas, OCR local off-line em lote pulando arquivos prontos e recuperação OCR via IA apenas nas páginas que falharam)'
    ],
    'www/js/formats/': [
      'aerial-photos-service.js', 'analytics-service.js', 'bible-search.js',
      'biblia-revelada-omega.js', 'biblia-ucrt.js', 'canon-literary-divisions.js',
      'canon-xray-analytics.js', 'commentary-search.js', 'companion-dicts.js',
      'compare-analytics.js', 'cooccurrence-analytics.js', 'dictionary-lookup.js',
      'dictionary-search.js', 'events-pt-translator.js', 'events-service.js',
      'format-registry.js', 'fs-internal-lookup.js', 'geo-layers-service.js',
      'google-drive-backup-service.js (Fase 5: ponte JS OAuth 2.0 + backup incremental SHA-256 e restauração segura de Biblioteca, Cadernos, Traduções e Preferências sem chaves de API)',
      'interlinear-sup.js', 'interlinear.js',
      'library-pdf-ocr-service.js (Fases 1 e 6 / v6.1: ponte JS para PdfBox/ML Kit OCR off-line, layout selecionável por página, busca interna PDF, auditoria off-line, separador de páginas duplas, indexação off-line pausável e divisão temporária)',
      'library-study-service.js (Fase 2: ponte JS v6 para library_book_toc, library_book_bookmarks, library_book_enrichment e searchEnrichedBooks)',
      'library-service.js (v6.1: catálogo, backup local, caches ampliados e preferências do leitor incl. pdfScrollMode, epubScrollMode, pdfTextLayerEnabled e pdfZoom até 2.5)',
      'linguistic-bh.js', 'linguistic-opentext.js',
      'linguistic-shebanq.js', 'linguistic-totht.js', 'map-gazetteer.js',
      'map-service.js', 'media-cache.js', 'module-profiler.js', 'morph-mapper.js',
      'mysword-bible.js', 'mysword-commentary.js', 'mysword-dictionary.js',
      'numbers-questions-analytics.js', 'offline-cache.js', 'people-pt-translator.js',
      'people-service.js', 'study-notes-formatter.js', 'xref-analytics.js',
      'xref-service.js'
    ],
    'www/js/ui/ (verificados via imports e modularização)': [
      'ai-quick-assistant.js (assistente global: Traduzir, Ajuda e Manutenção + barra flutuante + etiqueta Tradução PT-BR)',
      'bible-search-modal.js', 'commentary-view.js', 'dictionary-view.js',
      'events-timeline-modal.js', 'exegesis-modal.js', 'feature-help-popover.js',
      'gemini-notebook-dialogs.js (Notebook v2.1: diálogos de caderno e importadores com atualização parcial da lista da Biblioteca mantendo teclado/foco intactos, detecção de checkpoint com Retomar/Reiniciar e foco na página citada)',
      'gemini-notebook-studio-view.js (Fase 3: sub-aba Estúdio & Notas com 9 geradores, citações clicáveis e player TTS 2 vozes)',
      'gemini-notebook-view.js (Notebook v2.1: orquestrador enxuto com card ao vivo de leitura integral, banner de retomada/descarte de checkpoints na aba Fontes, atualização via eb-notebook-source-added e Chat ancorado)',
      'gemini-studio-modal.js (tela principal da área IA com abas Chat, Notebook, Salvos e Configurações)',
      'library-ai-dialogs.js (subdiálogo de edição manual Humano/Pessoal do Organizador IA)',
      'library-ocr-audit-view.js (Fase 6 / v6.1: aba "OCR & PDFs Off-line" no Organizador com varredura 0 tokens, lote de OCR local, filtro Págs. Duplas e fila "Enviar p/ IA")',
      'library-ai-organizer.js (v6.1: interface unificada do Organizador com seletor entre "Metadados IA" e "OCR & PDFs Off-line", sincronizada em 2º plano)',
      'library-modal.js (estante da Biblioteca, menu em 2 colunas e Backup no Celular)',
      'library-reader-gestures.js (Fase 6 / v6.1: arrasto horizontal 1 dedo paginado + pinça 2 dedos para zoom no PDF e tamanho de fonte no EPUB)',
      'library-reader-pdf-layer.js (Fase 6 / v6.1: camada transparente de texto selecionável e destaques coloridos de busca alinhados sobre páginas PDF)',
      'library-reader-tools-drawer.js (Fase 6 / v6.1: painéis de Busca PDF off-line + indexação 0 tokens, Busca EPUB, Ajustes Paginado/Contínuo e Separador de Páginas Duplas)',
      'library-reader-panels.js (Fase 2: painéis separados de Capítulos/Sumário e Marcações com cores/notas para PDF e EPUB)',
      'library-reader-view.js (v6.1: leitor integrado PDF e EPUB com modos Paginado e Contínuo vertical, gestos de arrasto/pinça, camada selecionável/pesquisável no PDF e botões separados de Capítulos, Marcações e Busca)',
      'map-viewer-modal.js', 'nav-modal.js', 'people-tree-modal.js',
      'photo-viewer-modal.js', 'reader-view.js', 'shebanq-freq-modal.js',
      'settings-ai-tab.js (aba IA Dual-Instance de Configurações com log de falhas de teste e reativação automática da Pro após teste OK)',
      'settings-reading-prio-tabs.js (abas Leitura, Prioridades e Dados & Offline de Configurações — inclui cartão Backup Incremental no Google Drive)',
      'settings-sources-tab.js (aba Fontes de Configurações)',
      'settings-system-manual-tabs.js (abas Sistema/Logs e Manual de Configurações)',
      'shell-menus.js', 'sources-modal.js (orquestrador enxuto das 7 abas de Configurações)',
      'study-notes-modal.js', 'ui-icons.js', 'unified-search-config.js',
      'visual-studio-arcs.js', 'visual-studio-atlas.js', 'visual-studio-compare.js',
      'visual-studio-converter.js', 'visual-studio-cooccurrence.js', 'visual-studio-feasts.js',
      'visual-studio-harmony.js', 'visual-studio-miracles.js', 'visual-studio-modal.js',
      'visual-studio-numq.js', 'visual-studio-parables.js', 'visual-studio-prophecies.js',
      'visual-studio-renderers.js', 'visual-studio-translations.js', 'visual-studio-xray.js',
      'word-action-popover.js', 'xref-modal.js'
    ],
    'native-android/app/src/main/': [
      'AndroidManifest.xml (permissões de leitura + FOREGROUND_SERVICE, FOREGROUND_SERVICE_DATA_SYNC, WAKE_LOCK, POST_NOTIFICATIONS + AiBackgroundService dataSync)',
      'java/com/fabio/estudobiblico/MainActivity.java (registra 5 plugins: BibleCorePlugin, MapReaderPlugin, LibraryReaderPlugin, AiBackgroundPlugin e GoogleDriveBackupPlugin)',
      'java/com/fabio/estudobiblico/plugins/GoogleDriveBackupPlugin.java (Fase 5: OAuth 2.0 PKCE via navegador + loopback 127.0.0.1, Drive API v3 drive.file, backup incremental SHA-256 e restauração com validação SQLite)',
      'java/com/fabio/estudobiblico/plugins/AiBackgroundService.java (Fase 4: Foreground Service dataSync com PARTIAL_WAKE_LOCK e notificação com Pausar/Retomar/Parar)',
      'java/com/fabio/estudobiblico/plugins/AiBackgroundPlugin.java (Fase 4: plugin Capacitor AiBackground com evento controlAction para o JS)',
      'java/com/fabio/estudobiblico/plugins/LibraryCatalogDb.java (SQLite privado v6: library_books, library_groups, library_folders, library_meta + integração LibraryStudyStore; backup/restore .eblib)',
      'java/com/fabio/estudobiblico/plugins/LibraryStudyStore.java (Fase 2: tabelas v6 library_book_toc, library_book_bookmarks, library_book_enrichment + índice virtual FTS5/FTS4 com fallback search_blob)',
      'java/com/fabio/estudobiblico/plugins/PdfTextCacheDb.java (Fase 6 / v6.1: banco SQLite dedicado estudo_biblico_pdf_text_cache.db com tabelas pdf_page_text e pdf_audit_status, validação por file_mtime, isolado do .eblib e do Google Drive)',
      'java/com/fabio/estudobiblico/plugins/PdfGeometryAndSpreadEngine.java (Fase 6 / v6.1: PdfBox TextPosition + ML Kit OCR boundingBox em coordenadas 0..1, detecção visual de páginas com falha para fila IA, auditoria off-line e separador de páginas duplas clonando MediaBox/CropBox sem perda)',
      'java/com/fabio/estudobiblico/plugins/LibraryReaderPlugin.java (plugin Capacitor LibraryReader em ExecutorService de 2 threads — 51 métodos incluindo Fases 1, 2 e 6)',
      'java/com/fabio/estudobiblico/plugins/EpubPdfEngine.java (motor somente leitura PdfRenderer + ZipFile/OPF/NCX/NAV + inspectBookForAi progressivo págs. 1..7)',
      'java/com/fabio/estudobiblico/plugins/PdfOfflineOcrEngine.java (Fase 1: PdfBox-Android digital + ML Kit OCR v2 Latin off-line + PDDocumentOutline + análise de tokens + Splitter temporário em cacheDir/pdf_chunks/)'
    ]
  },

  libraryReaderAndPdfOcrV61: {
    dedicatedCacheDb: 'estudo_biblico_pdf_text_cache.db (PdfTextCacheDb.java — isolado de estudo_biblico_library.db para não inflar backups .eblib nem Google Drive; invalidação automática via file_mtime).',
    selectableSearchablePdf: {
      nativeEngine: 'PdfGeometryAndSpreadEngine.java (extração digital PdfBox TextPosition com quebra automática de colunas + fallback ML Kit OCR v2 boundingBox em coordenadas normalizadas 0..1).',
      jsOverlay: 'library-reader-pdf-layer.js (camada transparente .lib-pdf-text-layer escalada por fontSize/scaleX + destaques .lib-pdf-hl-mark preservados no modo noturno porque o filtro CSS atua somente na .lib-pdf-page-img).',
      backgroundIndexing: 'indexPdfBookForSearchWithControls em library-pdf-ocr-service.js (0 tokens IA, pula páginas em cache, controla Pausar/Retomar/Parar via ai-background-controller.js).'
    },
    readerModesAndGestures: {
      gesturesModule: 'library-reader-gestures.js (arrasto horizontal com 1 dedo no modo paginado respeitando seleção de texto e bordas de zoom + pinça com 2 dedos para zoom PDF 70%–250% ou fonte EPUB 14–32px com pílula visual).',
      scrollModes: 'Paginado (arrastar) e Contínuo vertical (rolar para baixo) para PDF (IntersectionObserver com descarregamento de páginas distantes para proteger RAM) e EPUB (carregamento contínuo de capítulos anteriores/próximos).'
    },
    doublePageSpreadSplitter: {
      detection: 'Detecta páginas em paisagem (largura/altura >= 1,18 considerando rotação nativa 0/90/180/270°).',
      outputRule: 'Clona páginas via MediaBox/CropBox sem perda na ordem esquerda->direita (ou direita->esquerda para hebraico), salva NOVO PDF em Documents/EstudoBiblico/PDFs_Separados/ com sufixo " (Páginas Separadas).pdf" e registra automaticamente na Biblioteca herdando a classificação Pessoal (original 100% intocado).'
    },
    offlineOcrAuditAndAiQueue: {
      location: 'Organizador da Biblioteca (library-ai-organizer.js -> seletor "OCR & PDFs Off-line" -> library-ocr-audit-view.js + library-pdf-ocr-audit-engine.js).',
      statuses: ['digital (pronto)', 'ocr_cached (OCR local pronto)', 'needs_ocr (escaneado pendente)', 'needs_ai (falha no OCR off-line com tinta visual -> fila Enviar p/ IA)', 'unchecked'],
      aiRecovery: 'startAiOcrRecoveryForBook envia somente as páginas listadas em getPdfFailedPages para a API Gemini (Dual-Instance Pro/Free + ritmo anti-429 + retentativa 503/429) e grava via saveAiOcrPageText no cache local.'
    }
  },

  googleDriveBackupV1: {
    capacitorPlugin: 'GoogleDriveBackup (GoogleDriveBackupPlugin.java, registrado em MainActivity.java)',
    jsService: 'www/js/formats/google-drive-backup-service.js',
    uiLocation: 'Configurações -> Dados & Offline (settings-reading-prio-tabs.js)',
    oauthFlow: 'OAuth 2.0 com PKCE via navegador do sistema + callback loopback http://127.0.0.1:<porta>/callback; escopo mínimo https://www.googleapis.com/auth/drive.file; refresh_token persistido em SharedPreferences privadas (estudo_biblico_gdrive_oauth_v1).',
    folderStructure: [
      'EstudoBiblicoDigital/Biblioteca/biblioteca_catalogo.eblib (snapshot SQLite v6 com PRAGMA wal_checkpoint(FULL))',
      'EstudoBiblicoDigital/Cadernos/cadernos_notebook.json (IndexedDB estudo_biblico_ai_notebooks_v1)',
      'EstudoBiblicoDigital/Traducoes/traducoes_ptbr.json (IndexedDB estudo_biblico_ai_translations_v1)',
      'EstudoBiblicoDigital/Preferencias/preferencias_app.json (SAFE_LOCALSTORAGE_KEYS sem chaves de API)'
    ],
    incrementalSync: 'Compara SHA-256 de cada pacote antes do upload; pula arquivos inalterados e atualiza modificados in-place via POST + X-HTTP-Method-Override: PATCH.',
    restoreSafety: 'Valida presença da tabela library_books em banco temporário antes de substituir estudo_biblico_library.db e limpa -wal/-shm/-journal + caches JS.'
  },

  nativeBackgroundServiceV1: {
    androidService: 'com.fabio.estudobiblico.plugins.AiBackgroundService (foregroundServiceType="dataSync")',
    capacitorPlugin: 'AiBackground (AiBackgroundPlugin.java, registrado em MainActivity.java)',
    jsBridge: 'www/js/ai/ai-background-native.js (acoplado automaticamente em ai-background-controller.js)',
    notificationChannel: 'estudo_biblico_ai_bg_channel (IMPORTANCE_LOW, ID 4107)',
    permissions: [
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_DATA_SYNC',
      'android.permission.WAKE_LOCK',
      'android.permission.POST_NOTIFICATIONS'
    ],
    behaviors: [
      'Mantém PARTIAL_WAKE_LOCK (teto de segurança 3h) somente durante execução ativa ou cooldown.',
      'Libera o WakeLock imediatamente ao pausar ou encerrar a tarefa.',
      'Throttle de 850ms nas atualizações de progresso (com bypass imediato em mudanças de status).',
      'Botões nativos Pausar / Retomar / Parar na notificação disparam `controlAction` sincronizando o JS e a estrela do topo.',
      'Controlador JS persiste resumo da última tarefa (`estudo_biblico_ai_bg_last_v1`) e marcador inflight (`estudo_biblico_ai_bg_inflight_v1`) para detectar recarga do WebView pelo Android, registrar log de erro/aviso e sinalizar ponto vermelho na estrela.'
    ]
  },

  aiNotebookArchitectureV2: {
    approach: 'Opção C (Híbrida v2.2): Notebook nativo integrado ao acervo local via Dual-Instance Gemini API + OCR off-line + leitura integral com blocos otimizados, checkpoint atômico retomável e blindagem HTTP 503/high demand + atalho externo seguro para o Gemini Notebook oficial.',
    mountPoint: 'Aba "Notebook" em www/js/ui/gemini-studio-modal.js (activeView = "notebook" -> #ai-notebook-mount -> mountGeminiNotebookView).',
    modularSplit: [
      'gemini-notebook-store.js (persistência IndexedDB + backup .json/.md)',
      'gemini-notebook-job-store.js (IndexedDB dedicado estudo_biblico_ai_book_jobs_v1 para checkpoints de leitura integral, isolado do backup do Google Drive)',
      'gemini-notebook-book-helpers.js (constantes, prompts, divisão de blocos, parser JSON e detector de erros retentáveis 408/429/500/502/503/504 e high demand)',
      'gemini-notebook-engine.js (chat ancorado, 9 presets, importação off-line de PDF com 0 tokens + fallback visão)',
      'gemini-notebook-book-pipeline.js (leitura integral otimizada com passagem única ou Map-Reduce calibrado, 3 retentativas reais + retryAfterSec, checkpoint atômico, gravação direta no caderno e alimentação da Biblioteca v6)',
      'gemini-notebook-studio-v2.js (4 novos presets + citações clicáveis + player TTS 2 vozes)',
      'gemini-notebook-studio-view.js (sub-aba Estúdio & Notas com player TTS integrado)',
      'gemini-notebook-dialogs.js (diálogos de caderno e importadores com busca sem perda de foco/teclado, Trecho Rápido, Livro Inteiro e detecção de checkpoint)',
      'gemini-notebook-view.js (orquestrador enxuto com card ao vivo + retomada de checkpoints na aba Fontes e Chat ancorado)'
    ],
    bookPipelineResilienceV22: {
      singlePassMaxChars: { free: 85000, pro: 125000 },
      mapBlockTargetChars: { free: 75000, pro: 110000 },
      maxOutputTokens: 4096,
      maxAttemptsPerStep: 4,
      retryDelaysMs: [15000, 30000, 50000],
      retryableErrors: 'HTTP 408/429/500/502/503/504, NETWORK_ERROR, UNAVAILABLE, high demand, spikes in demand, overloaded, try again later; respeita err.retryAfterSec; nunca repete HTTP 400/401/402/403/404.',
      checkpointStore: 'IndexedDB estudo_biblico_ai_book_jobs_v1 (store "book_jobs", retenção 7 dias) salvo após extração/OCR e após cada parte Map concluída; isolado de estudo_biblico_ai_notebooks_v1 para nunca inflar cadernos_notebook.json no Drive.',
      directPersistence: 'Quando `notebookId` é informado, grava a fonte diretamente no caderno ao finalizar e dispara evento `eb-notebook-source-added`.'
    },
    studioPresets: [
      'briefing (Resumo Executivo)', 'study_guide (Guia de Estudo)', 'faq (FAQ)',
      'timeline (Linha do Tempo / Estrutura)', 'cross_compare (Comparar Fontes)',
      'mindmap (Mapa Mental)', 'flashcards (Flashcards de Revisão)',
      'quiz (Quiz de Fixação)', 'podcast_script (Podcast 2 Vozes TTS)'
    ],
    clickableCitations: 'Regex [Fonte N] e [Fonte N, pág. X] convertidos em botões .nb-cite-chip que abrem openViewSourceDialog focado próximo à página citada.',
    libraryV6FeedbackLoop: 'processFullBookForNotebookAndLibrary grava automaticamente Sumário completo (library_book_toc), Metadados Enriquecidos + FTS (library_book_enrichment) e Destaques IA (library_book_bookmarks kind="ai_highlight"), mantendo Pessoal intocado.'
  },

  libraryArchitectureV6: {
    dbName: 'estudo_biblico_library.db',
    dbVersion: 6,
    upgradeSafetyRule: 'onUpgrade sempre executa createTables(db) primeiro, depois ALTER TABLE (addColumnIfMissing) de cada versão, e SOMENTE no final chama createIndexes(db) para nunca falhar por coluna inexistente.',
    studyLayerTables: {
      library_book_toc: 'Sumário completo do livro (level, title, page_number, chapter_index, fragment, chapter_summary, source: native|ai|user).',
      library_book_bookmarks: 'Marcações pessoais separadas do sumário (page_number, chapter_index, label, note, color: study|sermon|question|quote, kind: user|ai_highlight).',
      library_book_enrichment: 'Metadados enriquecidos (language, edition, translator, isbn, depth_level, perspective, bible_scope, tags, ai_summary, key_takeaways, search_blob, toc_extracted).',
      library_book_search_fts: 'Tabela virtual FTS5 (fallback automático para FTS4 ou search_blob normalizado para máxima compatibilidade Android).'
    },
    readerPanels: 'Botões adjacentes e independentes em library-reader-view.js (#lib-rd-toc, #lib-rd-bookmarks e #lib-rd-search) delegados a library-reader-panels.js e library-reader-tools-drawer.js para PDF e EPUB, com sincronização automática de PDF Outline na abertura.',
    aiRecommendationTool: '14ª ferramenta `consultar_biblioteca_local` (gemini-tools-library.js) pesquisa FTS5/FTS4, tags, escopo bíblico, idioma, profundidade, tradição e retorna capítulos correspondentes do sumário.',
    taxonomy: {
      personal: 'category_path / all_categories / library_groups — árvore hierárquica própria do usuário (Subgrupos: Ocultos/Visíveis), 100% blindada contra escritas da IA.',
      favorites: 'is_favorite — acesso direto às obras marcadas com estrela ★.',
      pinned: 'is_pinned / pinned_order — obras fixadas no topo da estante via botão Pin.',
      aiManagedFields: ['title', 'author', 'book_genre (bookGenre)', 'subject', 'publisher', 'pub_year (pubYear)']
    },
    localBackup: {
      extension: '.eblib (ou .db)',
      defaultDir: 'Documents/EstudoBiblico/Backups',
      scope: 'Inclui integralmente todas as tabelas v6 (livros, Pessoal, sumários, marcações pessoais, enriquecimento e progresso). Não inclui estudo_biblico_pdf_text_cache.db.'
    }
  },

  pdfOfflineOcrArchitectureV1: {
    nativeModule: 'native-android/app/src/main/java/com/fabio/estudobiblico/plugins/PdfOfflineOcrEngine.java + PdfGeometryAndSpreadEngine.java + PdfTextCacheDb.java',
    jsService: 'www/js/formats/library-pdf-ocr-service.js',
    dependenciesInjectedAtBuild: [
      'com.tom-roush:pdfbox-android:2.0.27.0',
      'com.google.mlkit:text-recognition:16.0.1'
    ],
    pluginMethods: [
      'extractPdfOutline(path)',
      'extractPdfTextPages(path, startPage, endPage, useOcrFallback, ocrMaxWidth)',
      'analyzePdfForChunking(path, targetChunkTokens, maxPartBytes)',
      'splitPdfToTempParts(path, pagesPerPart, maxPartBytes, startPage, endPage)',
      'cleanupTempPdfChunks(sessionId)',
      'getPdfPageTextLayout(path, pageNumber, useOcrFallback, ocrMaxWidth, forceRefresh)',
      'indexPdfPagesRange(path, startPage, endPage, useOcrFallback, ocrMaxWidth)',
      'searchPdfText(path, query, maxResults)',
      'getPdfTextCacheStats(path)',
      'getPdfGlobalCacheSummary()',
      'clearPdfTextCache(path)',
      'auditPdfOffline(path, forceRefresh)',
      'listPdfAuditStatuses(status)',
      'getPdfFailedPages(path)',
      'saveAiOcrPageText(path, pageNumber, text, boxesJson)',
      'splitDoublePagesToNewPdf(path, minAspectRatio, rightToLeft, overlapPct, outputDir, registerInCatalog, categoryPath)'
    ],
    knownLimitation: 'ML Kit Text Recognition v2 (Latin) não reconhece grego politônico nem hebraico com vogais em páginas escaneadas; páginas com tinta visual que falham no OCR off-line são marcadas automaticamente como `failed` e agrupadas na aba "Enviar p/ IA" do Organizador para recuperação pontual via visão Gemini.'
  },

  dualInstanceAndBackgroundV1: {
    instances: {
      pro: 'Projeto A (Google Cloud com Billing Prepay + créditos qualificados GCP / Tier 1). Chave em `proApiKey`. Protegida por `proMonthlyBudgetUsd` (padrão US$ 9,50, máx. US$ 10,00) + estacionamento mensal automático (`proPausedMonth`). Reativada automaticamente ao passar em `Testar Pro`.',
      free: 'Projeto B (Google AI Studio sem billing vinculado / Free Tier). Chave em `freeApiKey`. Failover imediato sem reconfiguração.'
    },
    priorityModes: ['pro_first (padrão)', 'smart_economy', 'pro_only', 'free_only'],
    backgroundController: {
      module: 'www/js/ai/ai-background-controller.js',
      nativeBridge: 'www/js/ai/ai-background-native.js',
      topbarTarget: '#btn-ai-quick-top',
      visualStates: [
        'idle',
        'running (dourado=Pro, verde=Free)',
        'cooldown (pulso lento)',
        'paused (ponto fixo âmbar)',
        'alert (ponto fixo vermelho = erro ou recarga do WebView não visto)'
      ]
    },
    roadmapNextPhases: [
      'Fases 0 a 6 concluídas (Dual-Instance, PDF/OCR Off-line, Biblioteca v6.1 com leitor selecionável/contínuo/pinça/páginas duplas/auditoria OCR, Notebook v2.2 com checkpoints e blindagem 503, Segundo Plano Nativo e Backup Incremental Google Drive).'
    ]
  },

  workspacesAndDocking: {
    readerWorkspaces: ['bible', 'commentary', 'dictionary'],
    modalRootDockedWorkspaces: ['maps', 'photos', 'search'],
    overlayDockedWorkspaces: ['library', 'exegesis', 'timeline', 'people', 'visual_studio', 'gemini_ai'],
    validWorkspaceStateIds: [
      'bible', 'commentary', 'dictionary', 'library', 'maps', 'photos',
      'timeline', 'people', 'visual_studio', 'gemini_ai', 'search'
    ],
    exegesisFlagKey: 'estudo_biblico_ws_exegesis_active_v1'
  },

  zIndexLayers: [
    '110: .lib-overlay.ws-docked-overlay (estante da Biblioteca abaixo do #topbar)',
    '1200: .ws-docked-overlay e #modal-root.is-ws-docked (workspaces abaixo da barra superior)',
    '1400: #topbar.ms-topbar (barra superior unificada) e .lib-menu-backdrop',
    '1410: .lib-dropdown-panel e .lib-popover-panel (menus internos da Biblioteca)',
    '1460: #modal-root (modais centrais: Configurações, Seletor de Livros, Notas)',
    '1490: .ai-tr-floatbar (barra flutuante Traduzido/Original/Salvar)',
    '1500: .lookup-fab e .selection-lookup-bar',
    '1510-1520: .ms-popover-backdrop, .ms-popover-panel e .lib-dialog-backdrop',
    '1530-1560: .lib-ai-backdrop (Organizador IA / Auditoria OCR), .nb-dialog-backdrop (diálogos do Notebook IA em 1540), subdiálogos do Organizador (1560) e .fhp-backdrop',
    '1570: .ai-bg-backdrop (painel de controle Pausar/Retomar/Parar da IA em segundo plano)',
    '1580: .ai-qa-overlay (Assistente IA Global — acima inclusive de Configurações)',
    '1600: .toast-box'
  ],

  storageKeys: {
    localStorage: [
      'estudo_biblico_v1_state (store.js)',
      'estudo_biblico_workspace_mem_v1 (workspace-state.js)',
      'estudo_biblico_ws_exegesis_active_v1 (app.js)',
      'estudo_biblico_library_prefs_v1 (library-service.js)',
      'estudo_biblico_recent_mods_v1 (shell-menus.js)',
      'estudo_biblico_gemini_ai_v1 (gemini-config.js: Dual-Instance proApiKey/freeApiKey — SENSÍVEL, excluído do backup Drive)',
      'estudo_biblico_gemini_quota_v1 (gemini-config.js: cota diária por instância)',
      'estudo_biblico_gemini_pro_monthly_v1 (gemini-config.js: consumo mensal estimado USD Pro)',
      'estudo_biblico_ai_active_notebook_v1 (gemini-notebook-store.js)',
      'estudo_biblico_ai_notebooks_fallback_v1 (gemini-notebook-store.js)',
      'estudo_biblico_ai_book_job_last_v1 (gemini-notebook-job-store.js: resumo leve do último checkpoint de Leitura Integral)',
      'estudo_biblico_ai_bg_last_v1 (ai-background-controller.js: resumo persistente da última tarefa em 2º plano e alerta não visto)',
      'estudo_biblico_ai_bg_inflight_v1 (ai-background-controller.js: marcador temporário para detectar recarga do WebView em 2º plano)',
      'estudo_biblico_ai_tr_lang_v1 (gemini-screen-translator.js)',
      'estudo_biblico_ai_tr_fallback_v1 (gemini-screen-translator.js)',
      'estudo_biblico_error_logs_v1 (logger.js)',
      'estudo_biblico_version_history_v1 (logger.js)'
    ],
    indexedDB: [
      'estudo_biblico_ai_notebooks_v1 / store "notebooks"',
      'estudo_biblico_ai_book_jobs_v1 / store "book_jobs" (checkpoints temporários de Leitura Integral — isolado do backup do Google Drive)',
      'estudo_biblico_ai_translations_v1 / store "translations"',
      'offline-cache.js (GeoJSON e Dalman 1925)'
    ],
    sqliteNative: [
      'estudo_biblico_library.db (LibraryCatalogDb v6 + LibraryStudyStore — exportável/restaurável em .eblib e no Google Drive)',
      'estudo_biblico_pdf_text_cache.db (PdfTextCacheDb v1 — cache local de texto/coordenadas PDF e auditoria off-line OCR/páginas duplas, isolado do backup .eblib e do Google Drive)'
    ],
    sharedPreferencesNative: [
      'estudo_biblico_gdrive_oauth_v1 (GoogleDriveBackupPlugin: tokens OAuth, Client ID e hashes SHA-256 de backup incremental)'
    ],
    tempCache: [
      'context.getCacheDir()/pdf_chunks/<sessionId>/ (partes temporárias de PDFs grandes apagadas em finally)'
    ],
    generatedUserFiles: [
      'Documents/EstudoBiblico/Backups/*.eblib (backups locais manuais da Biblioteca)',
      'Documents/EstudoBiblico/PDFs_Separados/* (Páginas Separadas).pdf (novos PDFs verticais gerados pelo separador de páginas duplas sem alterar os originais)'
    ]
  },

  changelogHistory: [
    {
      version: 'v1.0.739 e anteriores',
      date: '2026-12-03',
      summary: 'Estabilização do leitor MySword, Exegese, Mapas/GeoJSON, Fotos Aéreas 1925, Linha do Tempo, Personagens, Estúdio Visual (14 abas), IA (13 ferramentas + Assistente Global Traduzir/Ajuda/Manutenção) e lançamento inicial da Biblioteca com leitor PDF/EPUB.'
    },
    {
      version: 'v1.0.750-760 (Biblioteca v4/v5)',
      date: '2026-12-03',
      summary: 'Separação de Favoritos ★ e Fixados (Pin), Backup/Restauração local (.eblib), classificação Pessoal blindada contra a IA, facetas completas (Por título, Autor, Gênero, Assunto, Editora, Ano) e Organizador IA em ondas até a pág. 7.'
    },
    {
      version: 'v1.0.775 (Área IA + Aba Notebook v1)',
      date: '2026-12-03',
      summary: 'Renomeação para "IA" e criação da aba "Notebook" com cadernos em IndexedDB, importadores locais somente leitura, chat ancorado [Fonte N], 5 geradores do Estúdio e ponte externa "Gemini Notebook ↗".'
    },
    {
      version: 'Fase 0 — Dual-Instance (Pro + Free), Monitor Pulsante e Modularização',
      date: '2026-12-04',
      summary: 'Duas instâncias simultâneas de IA (Pro com trava mensal USD + Free Tier) com failover automático; estrela pulsante #btn-ai-quick-top com Pausar/Retomar/Parar (ai-background-controller.js); modularização de sources-modal.js em 4 arquivos e de library-ai-organizer.js em 3 arquivos.'
    },
    {
      version: 'Fase 1 — Motor Off-line de PDF, ML Kit OCR v2, Divisão Temporária e Cache Gradle',
      date: '2026-12-04',
      summary: 'Cache do Gradle e injeção de PdfBox-Android 2.0.27.0 + ML Kit OCR v2 16.0.1 no workflow; criação de PdfOfflineOcrEngine.java e library-pdf-ocr-service.js para extração digital, OCR local off-line, leitura de Outline e divisão temporária segura em cacheDir/pdf_chunks/.'
    },
    {
      version: 'Fase 2 — Biblioteca v6 (Sumário Completo, Marcações Separadas, Enriquecimento FTS e 14ª Ferramenta IA)',
      date: '2026-12-04',
      summary: 'Evolução de LibraryCatalogDb para v6 com módulo dedicado LibraryStudyStore.java (library_book_toc, library_book_bookmarks, library_book_enrichment e índice virtual FTS5/FTS4); exposição de 10 novos métodos em LibraryReaderPlugin.java; criação de library-study-service.js e library-reader-panels.js; atualização de library-reader-view.js com dois botões adjacentes separados (Capítulos/Sumário + Marcações com cores e notas) em PDF e EPUB; criação da 14ª ferramenta da IA `consultar_biblioteca_local` (gemini-tools-library.js) integrada ao schema e executor.'
    },
    {
      version: 'Fase 3 — Notebook v2 (Leitura Integral Map-Reduce, 9 Geradores, Podcast TTS 2 Vozes e Citações Clicáveis)',
      date: '2026-12-04',
      summary: 'Criação de gemini-notebook-book-pipeline.js (leitura integral por partes Map-Reduce para PDF off-line/OCR e EPUB com pausa pela estrela no topo e gravação automática de Sumário, Metadados Enriquecidos FTS e Destaques IA na Biblioteca v6); criação de gemini-notebook-studio-v2.js (Mapa Mental, Flashcards, Quiz, Podcast 2 Vozes, citações clicáveis [Fonte N] e player TTS 2 vozes); atualização de gemini-notebook-engine.js para extração off-line de PDF com 0 tokens; modularização de gemini-notebook-view.js em 3 arquivos (gemini-notebook-studio-view.js, gemini-notebook-dialogs.js e gemini-notebook-view.js enxuto).'
    },
    {
      version: 'Fase 4 — Segundo Plano Nativo com Tela Desligada (Foreground Service + Notificação Android)',
      date: '2026-12-04',
      summary: 'Atualização de AndroidManifest.xml com FOREGROUND_SERVICE, FOREGROUND_SERVICE_DATA_SYNC, WAKE_LOCK e POST_NOTIFICATIONS; criação de AiBackgroundService.java (serviço dataSync com PARTIAL_WAKE_LOCK liberado ao pausar e notificação com Pausar/Retomar/Parar) e AiBackgroundPlugin.java registrado em MainActivity.java; criação da ponte ai-background-native.js com throttle de 850ms integrada a ai-background-controller.js.'
    },
    {
      version: 'Fase 5 — Backup Incremental Organizado no Google Drive (OAuth 2.0 PKCE + drive.file)',
      date: '2026-12-04',
      summary: 'Criação de GoogleDriveBackupPlugin.java (OAuth 2.0 PKCE loopback 127.0.0.1 no navegador do sistema, escopo mínimo drive.file, sincronização incremental por SHA-256 em EstudoBiblicoDigital/{Biblioteca,Cadernos,Traducoes,Preferencias} e restauração com validação SQLite) registrado em MainActivity.java; criação de google-drive-backup-service.js (excluindo chaves de API); integração do cartão Google Drive em Configurações -> Dados & Offline (settings-reading-prio-tabs.js); sincronia final do Manual e Blueprint v1.8.'
    },
    {
      version: 'Notebook v2.1 + Segundo Plano Resiliente (Blocos Otimizados, Checkpoints Atômicos e Alerta de Recarga)',
      date: '2026-12-05',
      summary: 'Criação de gemini-notebook-job-store.js (IndexedDB dedicado estudo_biblico_ai_book_jobs_v1 isolado do backup do Google Drive); evolução de gemini-notebook-book-pipeline.js com passagem única para obras compactas (<= 85k Free / <= 125k Pro), blocos calibrados (75k Free / 110k Pro, maxOutputTokens 4096), checkpoint atômico após extração/OCR e após cada parte, gravação direta da fonte no caderno e resumeBookImportJob; atualização de gemini-notebook-dialogs.js (detecção de checkpoint com Retomar/Reiniciar e correção da perda de foco/teclado na busca da Biblioteca) e gemini-notebook-view.js; atualização de ai-background-controller.js com histórico persistente, detecção de recarga do WebView, alerta vermelho na estrela e ressincronização em visibilitychange.'
    },
    {
      version: 'Fase 6 — Biblioteca v6.1 (PDF Selecionável/Pesquisável Off-line, Gestos, Modo Contínuo, Páginas Duplas, Auditoria OCR) + Notebook v2.2 + Diagnóstico Dual-Instance',
      date: '2026-12-05',
      summary: 'Diagnóstico HTTP real e filtro anti-falso-positivo 429 vs 402/Prepay em gemini-client.js + log de falhas e reativação automática Pro em settings-ai-tab.js; criação de PdfTextCacheDb.java (SQLite dedicado estudo_biblico_pdf_text_cache.db) e PdfGeometryAndSpreadEngine.java (PdfBox TextPosition + ML Kit OCR boundingBox 0..1, detecção visual de falha para fila IA, auditoria off-line e separador de páginas duplas sem alterar originais) expostos em LibraryReaderPlugin.java (11 novos métodos) e library-pdf-ocr-service.js; atualização do leitor (library-service.js, library-reader-gestures.js, library-reader-pdf-layer.js, library-reader-tools-drawer.js, library-reader-view.js e library.css) com arrasto lateral, pinça de 2 dedos, modo Contínuo vertical em PDF e EPUB, camada de texto selecionável e busca com destaque no PDF; criação da aba "OCR & PDFs Off-line" com fila "Enviar p/ IA" no Organizador (library-pdf-ocr-audit-engine.js, library-ocr-audit-view.js e library-ai-organizer.js); modularização de gemini-notebook-book-pipeline.js + gemini-notebook-book-helpers.js com blindagem HTTP 503 / high demand e retryAfterSec; sincronia final do Manual e Blueprint v2.0.'
    }
  ],

  editingRecipesForAi: {
    updateDocumentationRule: [
      'Em toda atualização relevante, atualizar obrigatoriamente www/js/core/app-manual-content.js (visível ao usuário) e www/js/core/app-ai-blueprint.js (oculto para IA), acrescentando novo registro em changelogHistory sem apagar entradas anteriores.'
    ],
    maintenanceProtocol: [
      'O agente em gemini-maintenance-agent.js opera exclusivamente em modo SOMENTE LEITURA.',
      'Suporta blocos <<<MAINT_CMD>>> { "actions": [...] } <<</MAINT_CMD>>> para inspeção determinística sem custo de API.'
    ]
  }
});

export function getAiArchitectureBlueprint() {
  return AI_ARCHITECTURE_BLUEPRINT;
}

export function formatAiBlueprintReport({ section = 'all' } = {}) {
  const bp = AI_ARCHITECTURE_BLUEPRINT;
  if (section && section !== 'all' && Object.prototype.hasOwnProperty.call(bp, section)) {
    return [
      `=== BLUEPRINT TÉCNICO OCULTO (${section}) ===`,
      JSON.stringify(bp[section], null, 2)
    ].join('\n');
  }

  return [
    '=== BLUEPRINT TÉCNICO OCULTO — ESTUDO BÍBLICO DIGITAL ===',
    `Schema: ${bp.schemaVersion} | Repo: ${bp.repoHint}`,
    `Runtime: ${bp.runtime}`,
    '',
    '--- INVARIANTES OBRIGATÓRIAS ---',
    ...bp.invariants.map((item, i) => `${i + 1}. ${item}`),
    '',
    '--- PIPELINE DE BUILD (.github/workflows/build-android-apk.yml) ---',
    ...bp.buildPipeline.steps.map((s) => `- ${s}`),
    '',
    '--- SEQUÊNCIA DE BOOT ---',
    ...bp.bootSequence.map((s, i) => `${i + 1}. ${s}`),
    '',
    '--- LEITOR v6.1 (PDF SELECIONÁVEL/PESQUISÁVEL, GESTOS, CONTÍNUO, PÁGS. DUPLAS E AUDITORIA OCR) ---',
    JSON.stringify(bp.libraryReaderAndPdfOcrV61, null, 2),
    '',
    '--- BACKUP INCREMENTAL NO GOOGLE DRIVE (FASE 5 — OAUTH 2.0) ---',
    JSON.stringify(bp.googleDriveBackupV1, null, 2),
    '',
    '--- SEGUNDO PLANO NATIVO ANDROID (FASE 4 — FOREGROUND SERVICE) ---',
    JSON.stringify(bp.nativeBackgroundServiceV1, null, 2),
    '',
    '--- NOTEBOOK v2.2 (BLOCOS OTIMIZADOS, CHECKPOINTS, BLINDAGEM 503, 9 GERADORES, TTS 2 VOZES E CITAÇÕES) ---',
    JSON.stringify(bp.aiNotebookArchitectureV2, null, 2),
    '',
    '--- BIBLIOTECA v6 (SUMÁRIO, MARCAÇÕES E ENRIQUECIMENTO FTS) ---',
    JSON.stringify(bp.libraryArchitectureV6, null, 2),
    '',
    '--- MOTOR PDF OFF-LINE, OCR LOCAL E DIVISÃO TEMPORÁRIA (v1/v6.1) ---',
    JSON.stringify(bp.pdfOfflineOcrArchitectureV1, null, 2),
    '',
    '--- DUAL-INSTANCE (PRO + FREE) E SEGUNDO PLANO (v1) ---',
    JSON.stringify(bp.dualInstanceAndBackgroundV1, null, 2),
    '',
    '--- WORKSPACES E ENCAIXE ---',
    JSON.stringify(bp.workspacesAndDocking, null, 2),
    '',
    '--- CAMADAS DE Z-INDEX ---',
    ...bp.zIndexLayers.map((z) => `- ${z}`),
    '',
    '--- STORAGE ---',
    JSON.stringify(bp.storageKeys, null, 2),
    '',
    '--- MAPA DE DIRETÓRIOS E ARQUIVOS ---',
    JSON.stringify(bp.directoryMap, null, 2),
    '',
    '--- HISTÓRICO CUMULATIVO DE MUDANÇAS ---',
    JSON.stringify(bp.changelogHistory, null, 2)
  ].join('\n');
}

// FIM app-ai-blueprint.js
