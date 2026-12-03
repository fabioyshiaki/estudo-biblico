/**
 * ============================================================================
 * BLUEPRINT TÉCNICO OCULTO PARA MANUTENÇÃO E EVOLUÇÃO POR IA
 * ============================================================================
 * Este módulo permanece salvo no código-fonte e no APK, mas NÃO é exibido na
 * interface normal da aba Manual em Configurações. Serve como backup completo
 * da arquitetura, convenções, arquivos, storage, CSS e regras de build para
 * qualquer IA que precise diagnosticar, corrigir, expandir ou remover recursos
 * no futuro mesmo sem histórico completo de chat.
 * ============================================================================
 */

export const AI_ARCHITECTURE_BLUEPRINT = Object.freeze({
  schemaVersion: '1.0',
  appName: 'Estudo Bíblico Digital',
  repoHint: 'fabioyshiaki/estudo-biblico',
  runtime: 'Android APK via Capacitor WebView + ES Modules vanilla em www/ (sem bundler obrigatório)',
  targetDeviceProfile: 'Tablet Android 8,8" (também responsivo para smartphone), 4 temas (paper, light, sepia, dark)',

  invariants: [
    'NUNCA alterar, sobrescrever ou gravar nos arquivos originais do usuário (.bbl.mybible, .cmt.mybible, .dct.mybible, .bok.mybible, peopledata.mybible). Toda leitura de módulos SQLite é estritamente somente leitura.',
    'NUNCA expor ou incluir a chave apiKey do Gemini em relatórios copiados, logs ou mensagens de diagnóstico — mascarar sempre.',
    'TODO arquivo .js em www/js/ e .mjs em scripts/ precisa passar em `node --check` (etapa 2.5 obrigatória do workflow build-android-apk.yml).',
    'Na API Gemini (v1beta, modelos Free Tier gemini-4-hydrogen, gemini-3.8-flash, gemini-3.5-flash-lite): NÃO enviar `temperature`; usar `thinkingConfig.thinkingLevel` (MINIMAL|LOW|MEDIUM|HIGH); usar `functionCallingConfig.mode = "VALIDATED"` quando houver ferramentas; preservar `rawContent` intacto (incluindo thoughtSignature) no histórico de sessão.',
    'Manter `freeTierOnly: true` e `allowGoogleSearchGrounding: false` para impedir custos inesperados no Free Tier.',
    'Dividir código em módulos enxutos e claros para facilitar edição manual via GitHub no tablet.'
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
      '4-7: npm install -> npx cap add android (se ausente) -> cp -rf native-android/. android/ -> npx cap sync android',
      '7.5-7.6: Restaura keystore debug via secret ANDROID_DEBUG_KEYSTORE_B64 e injeta versionCode/versionName em android/app/build.gradle',
      '8-9: ./gradlew assembleDebug -> publica artifact estudo-biblico-debug-apk'
    ]
  },

  bootSequence: [
    'www/index.html normaliza pathname para "/", instala captura inicial de erros de boot (salvos em estudo_biblico_error_logs_v1), carrega /build-info.js e Leaflet (assíncrono).',
    'Importa /js/core/topbar-sync.js (sincroniza --app-topbar-h com altura real do #topbar).',
    'Importa /js/core/app.js -> instala appLogger.installGlobalHandlers() -> executa bootstrap().',
    'bootstrap(): aplica prefs visuais, carrega estilos dinâmicos (people, events, xref, word-action, exegesis), dispara pré-carga assíncrona de geo-layers e aerial-photos, registra setModalAiQuickHandler e initAiQuickAssistantBar, registra registerGeminiAppBridge, configura appLogger.setContextProvider, inicializa GlobalBibleRefs, ReaderView, CommentaryView, DictionaryView, SelectionLookupBar e BibleSearchFab, vincula eventos de shell/estado, executa syncPermissionAndData() e restoreInitialWorkspace(), e marca window.__APP_MAIN_LOADED__ = true.'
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
      'Dinâmicos/sob demanda: book-intro.css, events-timeline.css, people-tree.css, word-action-popover.css, xref-modal.css'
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
      'workspace-state.js (memória persistente dos 10 workspaces e vínculo Bíblia->Comentário)',
      'app-manual-content.js (manual completo visível na aba Manual)',
      'app-ai-blueprint.js (este blueprint técnico oculto para IA)'
    ],
    'www/js/bridge/': [
      'native-bridge.js (ponte Capacitor/Android para SQLite somente leitura, permissões, fontes, índices nativos, mapas e abrir pasta)'
    ],
    'www/js/ai/': [
      'gemini-app-bridge.js (handlers de controle do app e buildAppContextSnapshot)',
      'gemini-client.js (callGeminiGenerateContent, GeminiApiError, testGeminiConnection)',
      'gemini-config.js (FREE_TIER_MODELS, DEFAULT_AI_CONFIG, get/updateGeminiConfig, cota diária)',
      'gemini-orchestrator.js (sessões, loop de function calling, histórico salvo e exportação .md)',
      'gemini-router.js (resolveGeminiRoute e cascata anti-429)',
      'gemini-system-prompt.js (instruções de sistema para Pesquisa, Socrático e Documentário)',
      'gemini-tools-exegesis.js (ferramentas de leitura exegética, comentários, dicionário, xrefs, estúdio, profecias e Wikipedia)',
      'gemini-tools-executor.js (despachante central executeGeminiToolCall das 13 ferramentas)',
      'gemini-tools-schema.js (declarações JSON Schema VALIDATED das 13 ferramentas)',
      'gemini-ui-renderer.js (Markdown seguro e widgets generativos: tabela, quiasmo, grafo, mapa_calor, dossie, medidas)',
      'gemini-screen-translator.js (tradução de tela -> PT-BR, proteção [[T0]] de línguas bíblicas/Strong, parser 5 camadas, índice e IndexedDB)',
      'gemini-screen-guide.js (guia contextual de todas as telas e abas de Configurações, com fallback offline)',
      'gemini-maintenance-agent.js (motor de manutenção somente leitura — diagnóstico de problemas e executor de comandos de IA)'
    ],
    'www/js/formats/': [
      'aerial-photos-service.js', 'analytics-service.js', 'bible-search.js',
      'biblia-revelada-omega.js', 'biblia-ucrt.js', 'canon-literary-divisions.js',
      'canon-xray-analytics.js', 'commentary-search.js', 'companion-dicts.js',
      'compare-analytics.js', 'cooccurrence-analytics.js', 'dictionary-lookup.js',
      'dictionary-search.js', 'events-pt-translator.js', 'events-service.js',
      'format-registry.js', 'fs-internal-lookup.js', 'geo-layers-service.js',
      'interlinear-sup.js', 'interlinear.js', 'linguistic-bh.js',
      'linguistic-opentext.js', 'linguistic-shebanq.js', 'linguistic-totht.js',
      'map-gazetteer.js', 'map-service.js', 'media-cache.js', 'module-profiler.js',
      'morph-mapper.js', 'mysword-bible.js', 'mysword-commentary.js',
      'mysword-dictionary.js', 'numbers-questions-analytics.js', 'offline-cache.js',
      'people-pt-translator.js', 'people-service.js', 'study-notes-formatter.js',
      'xref-analytics.js', 'xref-service.js'
    ],
    'www/js/ui/ (verificados via imports e listagem)': [
      'ai-quick-assistant.js (assistente global: Traduzir, Ajuda e Manutenção + barra flutuante + etiqueta Tradução PT-BR)',
      'bible-search-modal.js', 'commentary-view.js', 'dictionary-view.js',
      'events-timeline-modal.js', 'exegesis-modal.js', 'feature-help-popover.js',
      'gemini-studio-modal.js', 'map-viewer-modal.js', 'nav-modal.js',
      'people-tree-modal.js', 'photo-viewer-modal.js', 'reader-view.js',
      'shebanq-freq-modal.js', 'shell-menus.js', 'sources-modal.js',
      'study-notes-modal.js', 'ui-icons.js', 'unified-search-config.js',
      'visual-studio-arcs.js', 'visual-studio-atlas.js', 'visual-studio-compare.js',
      'visual-studio-converter.js', 'visual-studio-cooccurrence.js', 'visual-studio-feasts.js',
      'visual-studio-harmony.js', 'visual-studio-miracles.js', 'visual-studio-modal.js',
      'visual-studio-numq.js', 'visual-studio-parables.js', 'visual-studio-prophecies.js',
      'visual-studio-renderers.js', 'visual-studio-translations.js', 'visual-studio-xray.js',
      'word-action-popover.js', 'xref-modal.js'
    ]
  },

  workspacesAndDocking: {
    readerWorkspaces: ['bible', 'commentary', 'dictionary'],
    modalRootDockedWorkspaces: ['maps', 'photos', 'search'],
    overlayDockedWorkspaces: ['exegesis', 'timeline', 'people', 'visual_studio', 'gemini_ai'],
    validWorkspaceStateIds: [
      'bible', 'commentary', 'dictionary', 'maps', 'photos',
      'timeline', 'people', 'visual_studio', 'gemini_ai', 'search'
    ],
    exegesisFlagKey: 'estudo_biblico_ws_exegesis_active_v1',
    dockingRule: 'Workspaces encaixados ocupam top: var(--app-topbar-h), height: calc(100dvh - var(--app-topbar-h)), z-index: 1200. Botões de fechar redundantes (#ev-btn-close, #pt-btn-close, #vs-btn-close, #ai-btn-close, #map-btn-close, #photo-btn-close, #ms-btn-close) são ocultados via CSS quando encaixados.'
  },

  zIndexLayers: [
    '1200: .ws-docked-overlay e #modal-root.is-ws-docked (workspaces abaixo da barra superior)',
    '1400: #topbar.ms-topbar (barra superior unificada)',
    '1460: #modal-root (modais centrais: Configurações, Seletor de Livros, Notas)',
    '1490: .ai-tr-floatbar (barra flutuante Traduzido/Original/Salvar)',
    '1500: .lookup-fab e .selection-lookup-bar',
    '1510-1520: .ms-popover-backdrop e .ms-popover-panel (Menu principal, seletor de módulos, 3 pontos)',
    '1560: .fhp-backdrop (popup explicativo de funcionalidades)',
    '1580: .ai-qa-overlay (Assistente IA Global — acima inclusive de Configurações)',
    '1600: .toast-box'
  ],

  storageKeys: {
    localStorage: [
      'estudo_biblico_v1_state (store.js: modo, módulos ativos, livro/cap/vers, prefs)',
      'estudo_biblico_workspace_mem_v1 (workspace-state.js: memória dos workspaces e scroll)',
      'estudo_biblico_ws_exegesis_active_v1 (app.js: flag de restauração da Exegese)',
      'estudo_biblico_recent_mods_v1 (shell-menus.js: últimos módulos usados)',
      'estudo_biblico_gemini_ai_v1 (gemini-config.js: config da IA e apiKey — SENSÍVEL)',
      'estudo_biblico_gemini_quota_v1 (gemini-config.js: consumo diário por modelo)',
      'estudo_biblico_ai_tr_lang_v1 (gemini-screen-translator.js: idioma de origem escolhido)',
      'estudo_biblico_ai_tr_fallback_v1 (gemini-screen-translator.js: fallback de traduções)',
      'estudo_biblico_error_logs_v1 (logger.js: até 220 logs com versão e sessionId)',
      'estudo_biblico_version_history_v1 (logger.js: até 15 versões instaladas)'
    ],
    indexedDB: [
      'estudo_biblico_ai_translations_v1 / store "translations" (traduções PT-BR salvas)',
      'offline-cache.js (pacotes GeoJSON offline e fotos aéreas Dalman 1925)'
    ]
  },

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
    '--- WORKSPACES E ENCAIXE ---',
    JSON.stringify(bp.workspacesAndDocking, null, 2),
    '',
    '--- CAMADAS DE Z-INDEX ---',
    ...bp.zIndexLayers.map((z) => `- ${z}`),
    '',
    '--- STORAGE (localStorage & IndexedDB) ---',
    JSON.stringify(bp.storageKeys, null, 2),
    '',
    '--- MAPA DE DIRETÓRIOS E ARQUIVOS ---',
    JSON.stringify(bp.directoryMap, null, 2),
    '',
    '--- GUIAS DE MANUTENÇÃO E ALTERAÇÃO PARA IA ---',
    JSON.stringify(bp.editingRecipesForAi, null, 2)
  ].join('\n');
}

// FIM app-ai-blueprint.js
