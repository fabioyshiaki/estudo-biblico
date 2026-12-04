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
  schemaVersion: '1.4',
  appName: 'Estudo Bíblico Digital',
  repoHint: 'fabioyshiaki/estudo-biblico',
  runtime: 'Android APK via Capacitor WebView + ES Modules vanilla em www/ (sem bundler obrigatório)',
  targetDeviceProfile: 'Tablet Android 8,8" (também responsivo para smartphone), 4 temas (paper, light, sepia, dark)',

  invariants: [
    'NUNCA alterar, sobrescrever ou gravar nos arquivos originais do usuário (.bbl.mybible, .cmt.mybible, .dct.mybible, .bok.mybible, peopledata.mybible, .pdf, .epub). Toda leitura de módulos SQLite e livros da Biblioteca é estritamente somente leitura; partes temporárias de PDF ficam exclusivamente em context.getCacheDir()/pdf_chunks/ e são apagadas após o uso.',
    'Na Biblioteca (SQLite privado v5), a classificação Pessoal (`category_path` / `all_categories` / `library_groups`) é EXCLUSIVA do usuário e possui blindagem nativa em `LibraryCatalogDb.updateBookMeta`: escritas com `metaSource = "ai"` NUNCA podem alterá-la.',
    'Etiquetas de origem da catalogação (`IA`, `Humano`, `Pendente`) devem aparecer SOMENTE dentro da janela do Organizador IA (`library-ai-organizer.js`), nunca na estante principal (`library-modal.js`).',
    'O título da área da Biblioteca deve ser exibido sempre apenas como "Biblioteca" (sem "(PDF & EPUB)" ou "PDF/EPUB").',
    'O título da área de inteligência artificial (`gemini_ai`) deve ser exibido sempre apenas como "IA" (substituindo o antigo "IA Gemini"), reunindo as abas internas "Chat" e "Notebook".',
    'NUNCA expor ou incluir nenhuma chave de API (`proApiKey`, `freeApiKey`, `apiKey`) em relatórios copiados, logs ou mensagens de diagnóstico — mascarar sempre.',
    'TODO arquivo .js em www/js/ e .mjs em scripts/ precisa passar em `node --check` (etapa 2.5 obrigatória do workflow build-android-apk.yml).',
    'Na API Gemini (v1beta, modelos gemini-4-hydrogen, gemini-3.8-flash, gemini-3.5-flash-lite): NÃO enviar `temperature`; usar `thinkingConfig.thinkingLevel` (MINIMAL|LOW|MEDIUM|HIGH); usar `functionCallingConfig.mode = "VALIDATED"` quando houver ferramentas; preservar `rawContent` intacto (incluindo thoughtSignature) no histórico de sessão.',
    'Manter `allowGoogleSearchGrounding: false` por padrão e respeitar a trava mensal local de segurança (`proMonthlyBudgetUsd` <= US$ 10,00) na Instância Pro para impedir cobranças fora dos créditos mensais do plano Google AI Pro.',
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
      'Dinâmicos/sob demanda: gemini-notebook.css, library.css, book-intro.css, events-timeline.css, people-tree.css, word-action-popover.css, xref-modal.css'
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
      'ai-background-controller.js (controlador global de 2º plano: estrela pulsante #btn-ai-quick-top, Pausar/Retomar/Parar, espera de cota e interceptação condicional do botão no topo)',
      'gemini-app-bridge.js (handlers de controle do app e buildAppContextSnapshot)',
      'gemini-client.js (callGeminiGenerateContent Dual-Instance com failover automático Pro -> Free em 402/Spend Cap/teto/429, GeminiApiError, testGeminiConnection por instância)',
      'gemini-config.js (Dual-Instance Pro + Free Tier, MODEL_PRICING_USD, INSTANCE_PRIORITY_MODES, trava mensal USD, ritmo RPM e cota diária por instância)',
      'gemini-notebook-store.js (persistência IndexedDB + fallback de cadernos, fontes, notas, mensagens e exportação .md/.json)',
      'gemini-notebook-engine.js (chat ancorado com citações [Fonte N], 5 geradores do Estúdio e importadores somente leitura do acervo)',
      'gemini-orchestrator.js (sessões, loop de function calling, histórico salvo e exportação .md)',
      'gemini-router.js (resolveGeminiRoute integrado ao estado Pro/Free e cascata anti-429)',
      'gemini-system-prompt.js (instruções de sistema para Pesquisa, Socrático e Documentário)',
      'gemini-tools-exegesis.js (ferramentas de leitura exegética, comentários, dicionário, xrefs, estúdio, profecias e Wikipedia)',
      'gemini-tools-executor.js (despachante central executeGeminiToolCall das 13 ferramentas)',
      'gemini-tools-schema.js (declarações JSON Schema VALIDATED das 13 ferramentas)',
      'gemini-ui-renderer.js (Markdown seguro e widgets generativos: tabela, quiasmo, grafo, mapa_calor, dossie, medidas)',
      'gemini-screen-translator.js (tradução de tela -> PT-BR, proteção [[T0]] de línguas bíblicas/Strong, parser 5 camadas, índice e IndexedDB)',
      'gemini-screen-guide.js (guia contextual de todas as telas e abas de Configurações, com fallback offline)',
      'gemini-maintenance-agent.js (motor de manutenção somente leitura — diagnóstico de problemas e executor de comandos de IA)',
      'library-ai-engine.js (motor de catalogação progressiva da Biblioteca com Dual-Instance, ritmo anti-429 e segundo plano com pausa real)'
    ],
    'www/js/formats/': [
      'aerial-photos-service.js', 'analytics-service.js', 'bible-search.js',
      'biblia-revelada-omega.js', 'biblia-ucrt.js', 'canon-literary-divisions.js',
      'canon-xray-analytics.js', 'commentary-search.js', 'companion-dicts.js',
      'compare-analytics.js', 'cooccurrence-analytics.js', 'dictionary-lookup.js',
      'dictionary-search.js', 'events-pt-translator.js', 'events-service.js',
      'format-registry.js', 'fs-internal-lookup.js', 'geo-layers-service.js',
      'interlinear-sup.js', 'interlinear.js', 'library-pdf-ocr-service.js (Fase 1: ponte JS para PdfBox/ML Kit OCR off-line, sumário nativo, divisão temporária e leitura pausável)',
      'library-service.js', 'linguistic-bh.js', 'linguistic-opentext.js',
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
      'gemini-notebook-view.js (interface da aba Notebook dentro da área IA: Fontes, Chat ancorado, Estúdio & Notas e ponte externa)',
      'gemini-studio-modal.js (tela principal da área IA com abas Chat, Notebook, Salvos e Configurações)',
      'library-ai-dialogs.js (subdiálogo de edição manual Humano/Pessoal do Organizador IA)',
      'library-ai-organizer.js (interface enxuta do Organizador IA conectada ao motor em 2º plano)',
      'library-modal.js (estante v5 da Biblioteca, menu em 2 colunas e Backup no Celular)',
      'library-reader-view.js (leitor integrado de PDF e EPUB)',
      'map-viewer-modal.js', 'nav-modal.js', 'people-tree-modal.js',
      'photo-viewer-modal.js', 'reader-view.js', 'shebanq-freq-modal.js',
      'settings-ai-tab.js (aba IA Dual-Instance de Configurações)',
      'settings-reading-prio-tabs.js (abas Leitura, Prioridades e Dados & Offline de Configurações)',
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
    'native-android/app/src/main/java/com/fabio/estudobiblico/plugins/': [
      'LibraryCatalogDb.java (SQLite privado v5: library_books, library_groups, library_folders, library_meta; backup/restore .eblib)',
      'LibraryReaderPlugin.java (plugin Capacitor LibraryReader em ExecutorService de 2 threads — 30 métodos incluindo os 5 métodos da Fase 1)',
      'EpubPdfEngine.java (motor somente leitura PdfRenderer + ZipFile/OPF/NCX/NAV + inspectBookForAi progressivo págs. 1..7)',
      'PdfOfflineOcrEngine.java (Fase 1: PdfBox-Android digital + ML Kit OCR v2 Latin off-line + PDDocumentOutline + análise de tokens + Splitter temporário em cacheDir/pdf_chunks/)'
    ]
  },

  pdfOfflineOcrArchitectureV1: {
    nativeModule: 'native-android/app/src/main/java/com/fabio/estudobiblico/plugins/PdfOfflineOcrEngine.java',
    jsService: 'www/js/formats/library-pdf-ocr-service.js',
    dependenciesInjectedAtBuild: [
      'com.tom-roush:pdfbox-android:2.0.27.0',
      'com.google.mlkit:text-recognition:16.0.1'
    ],
    pluginMethods: [
      'extractPdfOutline(path) -> sumário nativo PDDocumentOutline com pageNumber e metadados PDDocumentInformation',
      'extractPdfTextPages(path, startPage, endPage, useOcrFallback, ocrMaxWidth) -> texto digital via PDFTextStripper + fallback automático ML Kit OCR v2 quando página tiver < 35 caracteres úteis',
      'analyzePdfForChunking(path, targetChunkTokens, maxPartBytes) -> amostra 5 páginas, detecta likelyScanned, estima chars/tokens e calcula faixas ideais',
      'splitPdfToTempParts(path, pagesPerPart, maxPartBytes, startPage, endPage) -> divide com PdfBox Splitter gravando SOMENTE em context.getCacheDir()/pdf_chunks/<sessionId>/, subdividindo recursivamente se algum pedaço exceder maxPartBytes',
      'cleanupTempPdfChunks(sessionId) -> apaga os arquivos temporários da sessão (ou toda a pasta pdf_chunks)'
    ],
    safetyAndPerformance: [
      'Todo processamento pesado roda em Process.THREAD_PRIORITY_BACKGROUND e abre PDFs em MemoryUsageSetting.setupTempFileOnly() (modo somente leitura).',
      'withTempPdfParts() garante limpeza das partes temporárias em bloco finally.',
      'extractPdfRangeWithControls() integra-se ao ai-background-controller.js (estrela pulsante + Pausar/Retomar/Parar), usando blocos menores (4 págs.) em PDFs escaneados para pausa rápida.'
    ],
    knownLimitation: 'ML Kit Text Recognition v2 (Latin) não reconhece grego politônico nem hebraico com vogais; páginas escaneadas nesses alfabetos devem usar fallback visual via Gemini quando necessário.'
  },

  dualInstanceAndBackgroundV1: {
    instances: {
      pro: 'Projeto A (Google Cloud com Billing Prepay + US$ 10/mês Google AI Pro / Tier 1). Chave em `proApiKey`. Protegida por `proMonthlyBudgetUsd` (padrão US$ 9,50, máx. US$ 10,00) + estacionamento mensal automático (`proPausedMonth`) em teto local ou erro 402/Spend Cap.',
      free: 'Projeto B (Google AI Studio sem billing vinculado / Free Tier). Chave em `freeApiKey`. Recebe migração automática da antiga `apiKey` e atua como failover imediato sem reconfiguração.'
    },
    priorityModes: ['pro_first (padrão)', 'smart_economy', 'pro_only', 'free_only'],
    failoverTriggers: ['Teto local mensal em USD atingido', 'HTTP 402 / Spend Cap / créditos esgotados (estaciona Pro até próximo mês)', 'HTTP 429 (cooldown temporário + troca imediata para Free)', 'HTTP 400/403/5xx quando houver instância alternativa'],
    backgroundController: {
      module: 'www/js/ai/ai-background-controller.js',
      topbarTarget: '#btn-ai-quick-top',
      visualStates: ['idle (estático)', 'running (estrela pulsante/brilhante: dourado=Pro, verde=Free)', 'cooldown (pulso lento em espera de RPM/429)', 'paused (sem brilho + ponto fixo âmbar)'],
      interceptionRule: 'Intercepta clique em #btn-ai-quick-top em fase de captura APENAS quando há tarefa ativa ou pausada, exibindo painel Pausar/Retomar/Parar + atalho "Abrir Assistente IA". Sem tarefa ativa, não altera o fluxo normal.',
      pacingConfig: 'bgMaxRpmPro (padrão 12), bgMaxRpmFree (padrão 4), bgReserveFreePct (padrão 30%).'
    },
    roadmapNextPhases: [
      'Fase 2: SQLite Biblioteca v6 (library_book_toc, library_book_bookmarks separados no leitor, library_book_enrichment + FTS5 + indicação inteligente na IA)',
      'Fase 3: Notebook v2 (leitura integral por partes Map-Reduce + File Search com fallback local no failover + extração automática de sumário/metadados/enriquecimento + citações clicáveis + Mapa Mental/Flashcards/Quiz + Podcast 2 vozes TTS)',
      'Fase 4: Segundo plano nativo com tela desligada (Android WorkManager + Foreground Service + ações na notificação + Batch API Tier 1)',
      'Fase 5: Backup incremental organizado no Google Drive via OAuth 2.0 (drive.file)'
    ]
  },

  aiNotebookArchitectureV1: {
    approach: 'Opção C (Híbrida): Notebook nativo integrado ao acervo local via Gemini API + atalho externo seguro para o Gemini Notebook oficial (https://notebooklm.google.com/).',
    technicalRationale: [
      'Não usa iframe porque o Google bloqueia incorporação via X-Frame-Options/CSP frame-ancestors.',
      'Não usa API Preview OAuth 2.0 do Gemini Notebook Enterprise porque exige licença corporativa.'
    ],
    mountPoint: 'Aba "Notebook" em www/js/ui/gemini-studio-modal.js (activeView = "notebook" -> #ai-notebook-mount -> mountGeminiNotebookView).',
    subTabs: ['sources (Fontes com checkboxes)', 'chat (Chat ancorado com citações [Fonte N])', 'studio (Estúdio & Notas)'],
    readOnlyImporters: {
      text: 'Colagem direta ou carregamento local de arquivos .txt / .md.',
      bible: 'execBuscarPassagem (passagem ou capítulo, com opções de Strong e comparação de traduções).',
      commentary: 'execConsultarComentarios (1 a 6 comentários locais + introdução do livro opcional).',
      dictionary: 'execConsultarDicionario (1 a 6 verbetes/Strong locais).',
      library: 'EPUB (até 12 capítulos extraídos localmente via openEpubBook/loadEpubChapter com 0 tokens) e PDF (em evolução na Fase 3 para usar PdfOfflineOcrEngine + Map-Reduce / File Search).'
    },
    studioPresets: ['briefing (Resumo Executivo)', 'study_guide (Guia de Estudo)', 'faq (FAQ)', 'timeline (Linha do Tempo / Estrutura)', 'cross_compare (Comparar Fontes)'],
    externalBridge: 'Botão "Gemini Notebook ↗" permite copiar o pacote Markdown das fontes marcadas e abrir o site oficial fora do WebView.',
    backupAndExport: 'Exportação em Markdown (.md), backup completo em JSON (.json) e importação de backups .json.'
  },

  libraryArchitectureV5: {
    dbName: 'estudo_biblico_library.db',
    dbVersion: 5,
    upgradeSafetyRule: 'onUpgrade sempre executa createTables(db) primeiro, depois ALTER TABLE (addColumnIfMissing) de cada versão, e SOMENTE no final chama createIndexes(db) para nunca falhar por coluna inexistente.',
    taxonomy: {
      personal: 'category_path / all_categories / library_groups — árvore hierárquica própria do usuário (Subgrupos: Ocultos/Visíveis), 100% blindada contra escritas da IA.',
      favorites: 'is_favorite — acesso direto às obras marcadas com estrela ★ (sem subgrupos).',
      pinned: 'is_pinned / pinned_order — obras fixadas no topo da estante via botão Pin.',
      aiManagedFields: ['title', 'author', 'book_genre (bookGenre)', 'subject', 'publisher', 'pub_year (pubYear)'],
      removedFields: ['series (removida da navegação, edição e prompt da IA em v5)'],
      navDropdownSections: [
        'Todos os livros', 'Favoritos ★', 'Pessoal (árvore)', 'Por título (índice INITIAL: A–Z + busca direta)',
        'Por autor', 'Gênero', 'Assunto', 'Editora', 'Por ano', 'Pasta', 'Avaliações'
      ]
    },
    aiOrganizer: {
      entryPoint: 'Menu ⋮ da Biblioteca -> Organizador IA (library-ai-organizer.js + library-ai-engine.js + library-ai-dialogs.js)',
      progressiveScan: 'Ondas 1–2 -> 3–4 -> 5–7 (teto configurável até pág. 7), parando antes assim que todos os dados essenciais são encontrados ou quando a IA retorna needMorePages: false.',
      pdfInspection: 'Metadados XMP/Info (com decodificação octal) + renderização JPEG leve via PdfRenderer para leitura visual de capa, folha de rosto e ficha catalográfica.',
      epubInspection: 'Metadados OPF (title, creator, publisher, date, language, subject, description) + texto limpo das seções iniciais.',
      tokenControl: 'Limite configurável por lote (1 a 100, padrão 10), pausa real com liberação de CPU, ritmo anti-429 por instância, failover automático Pro -> Free e execução em 2º plano mantendo a leitura livre.',
      originAudit: 'meta_source ("" | "ai" | "human"), meta_updated_at, meta_ai_note. Etiquetas IA/Humano/Pendente exibidas SOMENTE dentro do Organizador IA.'
    },
    localBackup: {
      extension: '.eblib (ou .db)',
      defaultDir: 'Documents/EstudoBiblico/Backups',
      methods: ['exportLocalBackup (WAL checkpoint + cópia atômica .tmp)', 'restoreLocalBackup (validação SQLite antes de substituir e limpeza de -wal/-shm/-journal)'],
      moonReaderImport: 'Removido em v4/v5 em favor do backup/restauração local no aparelho.'
    }
  },

  workspacesAndDocking: {
    readerWorkspaces: ['bible', 'commentary', 'dictionary'],
    modalRootDockedWorkspaces: ['maps', 'photos', 'search'],
    overlayDockedWorkspaces: ['library', 'exegesis', 'timeline', 'people', 'visual_studio', 'gemini_ai'],
    validWorkspaceStateIds: [
      'bible', 'commentary', 'dictionary', 'library', 'maps', 'photos',
      'timeline', 'people', 'visual_studio', 'gemini_ai', 'search'
    ],
    exegesisFlagKey: 'estudo_biblico_ws_exegesis_active_v1',
    dockingRule: 'Workspaces encaixados ocupam top: var(--app-topbar-h), height: calc(100dvh - var(--app-topbar-h)), z-index: 1200 (ou 110 em .lib-overlay.ws-docked-overlay). Botões de fechar redundantes (#ev-btn-close, #pt-btn-close, #vs-btn-close, #ai-btn-close, #map-btn-close, #photo-btn-close, #ms-btn-close) são ocultados via CSS quando encaixados.'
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
    '1530-1560: .lib-ai-backdrop (Organizador IA), .nb-dialog-backdrop (diálogos do Notebook IA em 1540), subdiálogos do Organizador (1560) e .fhp-backdrop',
    '1570: .ai-bg-backdrop (painel de controle Pausar/Retomar/Parar da IA em segundo plano)',
    '1580: .ai-qa-overlay (Assistente IA Global — acima inclusive de Configurações)',
    '1600: .toast-box'
  ],

  storageKeys: {
    localStorage: [
      'estudo_biblico_v1_state (store.js: modo, módulos ativos, livro/cap/vers, prefs)',
      'estudo_biblico_workspace_mem_v1 (workspace-state.js: memória dos workspaces e scroll)',
      'estudo_biblico_ws_exegesis_active_v1 (app.js: flag de restauração da Exegese)',
      'estudo_biblico_library_prefs_v1 (library-service.js: visualização, ordenação, leitor PDF/EPUB, limite de lote e teto de páginas da IA)',
      'estudo_biblico_recent_mods_v1 (shell-menus.js: últimos módulos usados)',
      'estudo_biblico_gemini_ai_v1 (gemini-config.js: config Dual-Instance, proApiKey e freeApiKey — SENSÍVEL)',
      'estudo_biblico_gemini_quota_v1 (gemini-config.js: consumo diário total e separado por instância pro/free)',
      'estudo_biblico_gemini_pro_monthly_v1 (gemini-config.js: consumo estimado mensal em USD da Instância Pro para trava de segurança)',
      'estudo_biblico_ai_active_notebook_v1 (gemini-notebook-store.js: último caderno aberto)',
      'estudo_biblico_ai_notebooks_fallback_v1 (gemini-notebook-store.js: fallback de cadernos se IndexedDB indisponível)',
      'estudo_biblico_ai_tr_lang_v1 (gemini-screen-translator.js: idioma de origem escolhido)',
      'estudo_biblico_ai_tr_fallback_v1 (gemini-screen-translator.js: fallback de traduções)',
      'estudo_biblico_error_logs_v1 (logger.js: até 220 logs com versão e sessionId)',
      'estudo_biblico_version_history_v1 (logger.js: até 15 versões instaladas)'
    ],
    indexedDB: [
      'estudo_biblico_ai_notebooks_v1 / store "notebooks" (cadernos, fontes, notas e histórico do Notebook da área IA)',
      'estudo_biblico_ai_translations_v1 / store "translations" (traduções PT-BR salvas)',
      'offline-cache.js (pacotes GeoJSON offline e fotos aéreas Dalman 1925)'
    ],
    sqliteNative: [
      'estudo_biblico_library.db (LibraryCatalogDb v5 — catálogo privado da Biblioteca, exportável/restaurável em .eblib)'
    ],
    tempCache: [
      'context.getCacheDir()/pdf_chunks/<sessionId>/ (partes temporárias de PDFs grandes geradas pelo PdfOfflineOcrEngine e apagadas em finally)'
    ]
  },

  changelogHistory: [
    {
      version: 'v1.0.739 e anteriores',
      date: '2026-12-03',
      summary: 'Estabilização do leitor MySword, Exegese, Mapas/GeoJSON, Fotos Aéreas 1925, Linha do Tempo, Personagens, Estúdio Visual (14 abas), IA (13 ferramentas + Assistente Global Traduzir/Ajuda/Manutenção) e lançamento inicial da Biblioteca com leitor PDF/EPUB e hierarquia de grupos.'
    },
    {
      version: 'v1.0.750 (Biblioteca v4)',
      date: '2026-12-03',
      summary: 'Separação limpa de Favoritos ★ (estrela) e Fixados (Pin), limpeza de autores/séries antigos sujos, remoção do importador Moon+ Reader em favor de Backup/Restauração local no celular (.eblib), simplificação do nome para "Biblioteca" (sem PDF & EPUB) e criação do Organizador IA com limite por lote e etiquetas exclusivas IA/Humano.'
    },
    {
      version: 'v1.0.751 (Correção SQLite v4)',
      date: '2026-12-03',
      summary: 'Separação de createTables(db) e createIndexes(db) em LibraryCatalogDb.java para garantir que onUpgrade adicione colunas novas antes de criar índices.'
    },
    {
      version: 'v1.0.760 (Biblioteca v5 + Sincronia Manual/Blueprint)',
      date: '2026-12-03',
      summary: 'Remoção de Série; transferência integral da árvore hierárquica do usuário para classificação "Pessoal" (intocável pela IA com blindagem nativa); inclusão de Por título (A–Z + busca), Gênero, Assunto, Editora e Por ano; varredura progressiva do Organizador IA em ondas até a página 7 (1–2 -> 3–4 -> 5–7) parando antes ao encontrar os dados; correção do import java.util.Collections em EpubPdfEngine.java; atualização sincronizada do Manual e Blueprint v1.1.'
    },
    {
      version: 'v1.0.775 (Área IA + Aba Notebook v1)',
      date: '2026-12-03',
      summary: 'Renomeação de "IA Gemini" para "IA" na interface, menus e documentação; criação da aba "Notebook" dentro da área IA com cadernos salvos em IndexedDB (gemini-notebook-store.js), importadores somente leitura de Texto/.txt/.md, Bíblia, Comentários, Dicionários e livros da Biblioteca PDF/EPUB (gemini-notebook-engine.js), chat estritamente ancorado com citações [Fonte N], 5 geradores do Estúdio & Notas, exportação .md/.json e ponte externa "Gemini Notebook ↗" (gemini-notebook-view.js + gemini-notebook.css); atualização do Manual e Blueprint v1.2.'
    },
    {
      version: 'Fase 0 — Dual-Instance (Pro + Free), Monitor Pulsante e Modularização',
      date: '2026-12-04',
      summary: 'Implementação de duas instâncias simultâneas de IA (Pro com trava mensal local em USD + Free Tier sem billing) com failover automático em teto/402/429 e 4 modos de prioridade (gemini-config.js, gemini-client.js, gemini-router.js); criação do controlador global de 2º plano (ai-background-controller.js) com estrela pulsante/brilhante na barra superior (#btn-ai-quick-top) e painel Pausar/Retomar/Parar; modularização completa de sources-modal.js em 4 arquivos independentes (settings-ai-tab.js, settings-reading-prio-tabs.js, settings-sources-tab.js, settings-system-manual-tabs.js) e do Organizador IA em 3 arquivos (library-ai-engine.js, library-ai-dialogs.js, library-ai-organizer.js) com execução contínua em 2º plano e ritmo anti-429; sincronia do Manual e Blueprint v1.3.'
    },
    {
      version: 'Fase 1 — Motor Off-line de PDF, ML Kit OCR v2, Divisão Temporária e Cache Gradle',
      date: '2026-12-04',
      summary: 'Adição de cache do Gradle (etapa 3.5) e injeção automática de PdfBox-Android 2.0.27.0 + ML Kit Text Recognition v2 16.0.1 (etapa 7.7) em build-android-apk.yml; criação de PdfOfflineOcrEngine.java (extração digital rápida + OCR off-line automático em páginas escaneadas + leitura de Outline + análise de tokens + divisão temporária segura em cacheDir/pdf_chunks/ em prioridade THREAD_PRIORITY_BACKGROUND); exposição dos 5 métodos em LibraryReaderPlugin.java; criação do serviço JS dedicado library-pdf-ocr-service.js integrado ao controle pulsante Pausar/Retomar/Parar; sincronia do Manual e Blueprint v1.4.'
    }
  ],

  editingRecipesForAi: {
    addNewWorkspace: [
      '1. Adicionar ID em VALID_WORKSPACES e seção default em www/js/core/workspace-state.js.',
      '2. Adicionar ícone SVG e entrada em WORKSPACE_META em www/js/ui/ui-icons.js.',
      '3. Adicionar item e callback em openViewsDropdown de www/js/ui/shell-menus.js.',
      '4. Suportar docked + restoreMemory no modal do workspace usando classe .ws-docked-overlay.',
      '5. Integrar close*, open*Dialog, menu e restoreInitialWorkspace em www/js/core/app.js.',
      '6. Ajustar regras de encaixe em editorial-theme.css e, se houver overrides posteriores, em editorial-modals-extra.css.',
      '7. Atualizar detectActiveScreenContext (gemini-screen-translator.js), SCREEN_GUIDE_MAP (gemini-screen-guide.js), app-manual-content.js e app-ai-blueprint.js.'
    ],
    updateDocumentationRule: [
      'Em toda atualização relevante, atualizar obrigatoriamente www/js/core/app-manual-content.js (visível ao usuário) e www/js/core/app-ai-blueprint.js (oculto para IA), acrescentando novo registro em changelogHistory sem apagar entradas anteriores.'
    ],
    cssSpecificityGotchas: [
      'editorial-modals-extra.css e editorial-unified-v3.css carregam DEPOIS de editorial-theme.css e usam seletores com html[data-theme] body ... !important.',
      'Para sobrescrever padding/cores/bordas de modais ou chips, verifique sempre editorial-modals-extra.css e editorial-unified-v3.css.',
      'Botões de nível 1 usam --v3-main-chip-h (34px), nível 2 --v3-sub-chip-h (28px), etiquetas nível 3 --v3-radius-tag (6px).'
    ],
    translationEngineNotes: [
      'SKIP_SELECTOR em gemini-screen-translator.js exclui barras de UI (.cmt-context-bar, .cmt-sections-strip, .cmt-entry-head, .dct-toolbar, .chapter-header) e elementos originais (Strong, Morph, Lemma, RTL, <heb>, <grk>, badges).',
      'Termos em alfabetos antigos e códigos Strong são trocados por placeholders [[T0]] antes do envio e restaurados após o retorno.',
      'Parser de resposta tem 5 camadas (<seg id="N">, <<<N>>>, JSON, bloco único, linhas numeradas) com retry automático em modelo balanced se hitCount < 60%.'
    ],
    maintenanceProtocol: [
      'O agente em gemini-maintenance-agent.js opera exclusivamente em modo SOMENTE LEITURA.',
      'Suporta blocos <<<MAINT_CMD>>> { "actions": [...] } <<</MAINT_CMD>>> para inspeção determinística sem custo de API (read_file, inspect_dom, inspect_styles, inspect_state, inspect_logs, inspect_storage, inspect_translations, get_blueprint, run_health_checks, run_readonly_tool) e também instruções em texto livre interpretadas pela IA local.'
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
    '--- MOTOR PDF OFF-LINE, OCR LOCAL E DIVISÃO TEMPORÁRIA (v1) ---',
    JSON.stringify(bp.pdfOfflineOcrArchitectureV1, null, 2),
    '',
    '--- DUAL-INSTANCE (PRO + FREE) E SEGUNDO PLANO (v1) ---',
    JSON.stringify(bp.dualInstanceAndBackgroundV1, null, 2),
    '',
    '--- ARQUITETURA DO NOTEBOOK DA ÁREA IA (v1) ---',
    JSON.stringify(bp.aiNotebookArchitectureV1, null, 2),
    '',
    '--- ARQUITETURA DA BIBLIOTECA (v5) ---',
    JSON.stringify(bp.libraryArchitectureV5, null, 2),
    '',
    '--- WORKSPACES E ENCAIXE ---',
    JSON.stringify(bp.workspacesAndDocking, null, 2),
    '',
    '--- CAMADAS DE Z-INDEX ---',
    ...bp.zIndexLayers.map((z) => `- ${z}`),
    '',
    '--- STORAGE (localStorage, IndexedDB, SQLite nativo & Cache Temporário) ---',
    JSON.stringify(bp.storageKeys, null, 2),
    '',
    '--- MAPA DE DIRETÓRIOS E ARQUIVOS ---',
    JSON.stringify(bp.directoryMap, null, 2),
    '',
    '--- HISTÓRICO CUMULATIVO DE MUDANÇAS ---',
    JSON.stringify(bp.changelogHistory, null, 2),
    '',
    '--- GUIAS DE MANUTENÇÃO E ALTERAÇÃO PARA IA ---',
    JSON.stringify(bp.editingRecipesForAi, null, 2)
  ].join('\n');
}

// FIM app-ai-blueprint.js
