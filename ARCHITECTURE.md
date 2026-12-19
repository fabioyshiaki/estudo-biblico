# ARCHITECTURE.md — Mapa Atual do Aplicativo (Go Bible)

> **Escopo deste documento:** retrato curto e factual da estrutura atual do repositório (`356` arquivos JS em `www/js/` somando `~261 mil` linhas + `38` arquivos Java / `41.969` linhas em `native-android/` + `31` arquivos CSS / `24.297` linhas em `www/css/`), servindo de referência antes de qualquer reorganização gradual. **Nenhum arquivo foi movido ainda.**
> **Auditoria profunda e fila em lotes curtos (`A1` → `A27`):** veja [`docs/auditoria-profunda-e-plano-melhorias.md`](docs/auditoria-profunda-e-plano-melhorias.md) e a skill obrigatória [`.agent/skills/arquitetura-modular/SKILL.md`](.agent/skills/arquitetura-modular/SKILL.md).

---

## 1. Diagrama das Camadas (Atual vs. Alvo)

### Estado atual (onde o código mora hoje)
```text
+-----------------------------------------------------------------------+
|  UI & TELAS  (www/js/ui/ — 178 arquivos + word-editor/ + www/css/ 31) |
|  Telas principais, Estudo, Estúdio Visual, Mapas, Biblioteca, Harpa   |
|   |               |                           |                       |
|   | (esperado)    | (24 arquivos importam     | (11 arquivos importam |
|   v               |  bridge direto; 9 com     |  Gemini direto)       |
|  CORE / ESTADO    |  SQL/IA direto na UI)     |                       |
|  (www/js/core/ — 19 arquivos: app.js, store.js, events.js, tabs)      |
|   |               |                           |                       |
|   v               v                           v                       |
|  FORMATS / DADOS & SERVIÇOS (www/js/formats/ — 116 arquivos)          |
|  Adaptadores MySword/.ebapp + serviços de domínio + IndexedDB + áudio |
|  (32 arquivos também tocam DOM/window ou importam de ui/)             |
|   |                                           |                       |
|   |                 IA & CLOUD (www/js/ai/ — 33 arquivos)             |
|   |                 Gemini, Cloud TTS/Auth, Notebook + OCR PDF local  |
|   v                                           v                       |
|  BRIDGE NATIVA (www/js/bridge/native-bridge.js — 1 arquivo)           |
+-----------------------------------------------------------------------+
                                  |
                                  v
+-----------------------------------------------------------------------+
|  ANDROID NATIVO (native-android/.../plugins/ — 38 arquivos Java)      |
|  SQLite read-only pool, Storage, PDF/OCR local, EPUB→PDF, TTS, Drive  |
+-----------------------------------------------------------------------+
```

### Direção modular alvo (para novas entregas e migração gradual por lotes)
```text
ui/  --->  state/  --->  domain/  <---  adapters/
  \          \              |              /
   +----------+------> contracts/ <-------+
```

---

## 2. Inventário Inicial das Funcionalidades e Onde Moram Hoje

| Área / Funcionalidade | Onde mora hoje (arquivos principais) | Camadas misturadas hoje |
|---|---|---|
| **Orquestração, Abas, Topbar, Gestos e Pré-voo** | `www/js/core/app.js` (orquestrador/bootstrap), `app-navigation.js`, `app-chrome.js`, `app-sources-sync.js`, `app-workspaces.js` (áreas pesadas sob demanda via `import()`), `app-cross-links.js`, `app-shell-bindings.js`, `store.js` + `store-catalog.js`/`store-module-index.js`/`store-split-sync.js`, `events.js`, `app-tabs-bridge.js`, `workspace-state.js`, `workspace-topbar-bridge.js`, `swipe-gestures.js`, `preflight.js`, `bible-refs.js`, `canon.js` | `state` + `domain` + manipulação direta de DOM (`app.js`); fatiamento do lote A23 |
| **Leitores Principais (Bíblia, Comentário, Dicionário, Busca Global)** | `www/js/ui/reader-view.js`, `commentary-view.js`, `dictionary-view.js`, `bible-search-modal.js`, `nav-modal.js`, `verse-actions-menu.js`, `shell-menus.js`; dados em `www/js/formats/mysword-*.js`, `dictionary-lookup.js`, `format-registry.js` | `ui` + `adapters` (SQL direto em `dictionary-view.js`, `nav-modal.js`, `verse-actions-menu.js`) |
| **Estudo (antiga Exegese): Texto Original, Notas, Editor de Texto, Lousa, Ferramentas Exegéticas** | `www/js/ui/exegesis-modal.js`, `macula-verse-panel.js`, `exegesis-notes-app.js`, `exegesis-study-editor.js`, `ui/word-editor/`, `exegesis-stylus-canvas.js`, `exegesis-markup-engine.js`, `exegesis-*-view.js`, `pulpit-mode-view.js`; dados em `www/js/formats/macula-service.js`, `exegesis-annotations-store.js`, `verse-user-data.js`, `stylus-canvas-store.js` e serviços temáticos | `ui` + `domain` + `adapters` + estado local |
| **Estúdio Visual (50 ferramentas analíticas e visuais)** | `www/js/ui/visual-studio-modal.js`, `visual-studio-topbar.js`, `visual-studio-*.js` (~45 telas), `evidence-ui.js`, `comparison-version-picker.js`; serviços em `www/js/formats/*-service.js`, `ebapp.js` | `ui` + `domain` (melhor separado nas telas recentes da Fase 1/2, mas `visual-studio-modal.js` centraliza todo o roteamento) |
| **Biblioteca (PDF/EPUB), Organizador e OCR/PDF Off-line** | `www/js/ui/library-modal.js`, `library-reader-view.js`, `library-ai-organizer.js`, `library-ocr-audit-view.js`, `library-health-view.js`; motores em `www/js/formats/library-service.js`, `library-health-service.js`, `www/js/formats/pdf/library-pdf-ocr-audit-engine.js`, `library-pdf-layout-classification.js`, `library-split-pdf-offline.js` (100% off-line, lote A21) e `www/js/ai/library-ai-engine.js`; nativo em `Library*.java`, `Pdf*.java`, `NativePdfAuditWorker.java` | Motores PDF/OCR off-line em `formats/pdf/` desde o lote A21 (origens em `ai/` são reexportação fina, exclusão pendente) |
| **Mapas, Atlas, Fotos Aéreas, Pessoas e Linha do Tempo** | `www/js/ui/map-viewer-modal.js`, `map-place-card.js`, `map-*-view.js`, `people-tree-modal.js`, `people-places-map-view.js`, `events-timeline-modal.js`; dados em `www/js/formats/map-*.js`, `geo-layers-service.js`, `aerial-photos-service.js`, `people-*.js`, `events-service.js`, `travel-isochrone-service.js`, `hydrology-service.js`, `viewshed-service.js`; nativo em `Map*.java` | Monólitos de UI (`map-viewer-modal.js`, `people-tree-modal.js`) misturando controle de mapa, estado e interface |
| **Harpa Cristã (Letras, Cifras, Partitura e Áudio)** | `www/js/ui/harpa-crista-view.js`; serviço em `www/js/formats/harpa-service.js`; gerador em `scripts/build-harpa-crista.py` | `harpa-service.js` mistura leitura `.ebapp`/MySword, cache `localStorage`, chamada Gemini e síntese WebAudio |
| **Ferramentas (Explorador, Criador MySword, Tradutor de Docs, EPUB→PDF)** | `www/js/ui/tools-workspace-modal.js`, `tools-file-explorer.js`, `tools-mysword-builder.js`, `tools-doc-translator.js`, `tools-epub-to-pdf.js`; motor em `www/js/formats/mysword-builder-engine.js`; nativo em `Tools*.java`, `Epub*.java` | UI chama `nativeBridge` e `gemini-client.js` diretamente |
| **IA (Gemini Estúdio, Assistente Rápido, Notebook, Cloud TTS)** | `www/js/ai/gemini-*.js`, `cloud-tts-client.js`, `google-cloud-*.js`, `ai-background-*.js`; UI em `www/js/ui/gemini-*.js`, `ai-quick-assistant.js`, `tts-player-bar.js`; núcleo em `www/js/core/tts-service.js` | renderizador em `www/js/ui/gemini-ui-renderer.js` desde o lote A21; várias telas de `ui/` chamam `gemini-client.js` direto |
| **Tela Dividida Global, Menus, Configurações e Backup** | `www/js/ui/global-split-screen.js`, `menu-coordinator.js`, `settings-*.js`; nativo em `GoogleDriveBackupPlugin.java`, `SourceRegistryDb.java`, `DownloadInboxOrganizer.java` | Configurações acessam `nativeBridge` direto da UI |
| **Scripts de Geração Off-line de Módulos** | `scripts/build-*.py`, `scripts/build_*.py`, `scripts/build-*.mjs`, `scripts/macula_builder/`, `scripts/prepare-go-bible-assets.mjs` | Build de produção misturado com ~35 geradores offline de dados |

---

## 3. Pontos de Bagunça Priorizados (Mais Crítico → Menos Crítico)

> **Apenas diagnóstico — não mover arquivos sem plano aprovado em lotes de 3–5 arquivos.**

### Crítico (P1 — Alto risco de regressão e acoplamento direto)
1. **UI acoplada a SQLite, Bridge Nativa e Gemini (`24` arquivos em `www/js/ui/`):**
   - `9` telas executam SQL ou chamadas diretas de API/IA na camada visual: `dictionary-view.js`, `nav-modal.js`, `verse-actions-menu.js`, `tools-doc-translator.js`, `tools-mysword-tester.js`, `exegesis-token-inspector.js`, `exegesis-resource-insert-dialog.js`, `shebanq-freq-modal.js` e `exegesis-replica-readers.js`.
   - `11` telas importam `gemini-client.js`/`gemini-config.js` diretamente (`ai-quick-assistant.js`, `tools-doc-translator.js`, `tools-mysword-builder.js`, `library-ai-organizer.js`, `inbox-organizer-modal.js`, telas `gemini-*` e `settings-*`).
2. **Monólitos gigantes de UI e orquestração (`> 2.500 linhas` num único arquivo):**
   - `www/js/ui/macula-verse-panel.js` (`4.243` linhas)
   - `www/js/ui/map-viewer-modal.js` (`3.986` linhas)
   - `www/js/core/app.js` (1.143 linhas após o lote A23 — orquestrador/bootstrap; navegação, chrome, sincronização, áreas, ligações e casca em módulos `app-*.js`)
   - `www/js/ui/library-modal.js` (`3.119` linhas)
   - `www/js/ui/visual-studio-modal.js` (`2.915` linhas — hub central de 50 abas)
   - `www/js/formats/macula-service.js` (`2.763` linhas)
   - `www/js/ui/people-tree-modal.js` (`2.747` linhas)

### Alto (P2 — Mistura de responsabilidades entre pastas)
3. **Pastas planas superlotadas (`www/js/ui/` com 178 arquivos e `www/js/formats/` com 116 arquivos):**
   - `formats/` mistura adaptadores SQLite/MySword, serviços de domínio puro, IndexedDB, síntese de áudio e `32` arquivos que tocam `window`/`document` ou importam `../ui/`.
   - `ui/` mistura shells, 50 telas do Estúdio Visual, 22 telas do Estudo, mapas, biblioteca, ferramentas, configurações e componentes compartilhados no mesmo diretório.
4. **Pasta `www/js/ai/` com itens que NÃO são IA ou que são UI:**
   - `library-pdf-ocr-audit-engine.js`, `library-pdf-layout-classification.js` e `library-split-pdf-offline.js` são **100% locais/off-line sem IA** e moram em `formats/pdf/` desde o lote A21 (reexportações finas em `ai/`, exclusão pendente).
   - `gemini-ui-renderer.js` é renderização de UI e mora em `ui/` desde o lote A21 (reexportação fina em `ai/`, exclusão pendente).
   - `google-maps-rest.js` e `cloud-tts-client.js` são adaptadores Google Cloud/serviços externos misturados com orquestração Gemini.

### Médio (P3 — Higiene estrutural e manutenção)
5. **Segundo escalão de arquivos grandes (`1.800–2.450` linhas) misturando UI + fluxo:**
   - `dictionary-view.js` (`2.422`), `tools-file-explorer.js` (`2.325`), `shell-menus.js` (`2.270`), `mysword-builder-engine.js` (`2.218`), `tools-doc-translator.js` (`2.071`), `map-place-card.js` (`2.061`), `library-reader-view.js` (`2.028`), `tools-mysword-builder.js` (`1.975`), `exegesis-markup-engine.js` (`1.962`), `ai-quick-assistant.js` (`1.947`), `events-timeline-modal.js` (`1.893`), `reader-view.js` (`1.883`), `bible-search-modal.js` (`1.878`).
6. **Código desligado convivendo com telas ativas em `www/js/ui/`:**
   - Cópias removidas da antiga Exegese (`exegesis-bible-replica.js`, `exegesis-replica-readers.js`, `exegesis-replica-library.js`, `exegesis-catalog-view.js`) seguem na pasta principal de `ui/` (preservadas por segurança, porém sem separação visual de arquivo inativo).
7. **Estilos (`www/css/` — 31 arquivos) e Scripts (`scripts/` — ~38 itens) sem subgrupos:**
   - `www/css/` acumula folhas por tela e patches soltos no mesmo nível.
   - `scripts/` mistura `prepare-go-bible-assets.mjs` (usado no `npm postinstall` do APK) com geradores offline Python/Node de bancos `.ebapp` usando padrões de nome diferentes (`build_*.py` vs `build-*.py`).

### Baixo (P4 — Contexto e documentação)
8. **Documentos mestres muito grandes:**
   - `AGENTS.md` (`~143 KB`) e `docs/estado-atual.md` (`~192 KB`) concentram regras permanentes + histórico extenso de conversa, exigindo fatiamento/arquivamento periódico para não truncar contexto das IAs.

### Atualização 19/12/2026 — Onda 4 concluída (A19–A25) e Onda 5 (A26/A27)

- **Monólitos fatiados no A25** (corpos idênticos, API preservada, estado por host): painel do Texto Original 4.278→1.830L, serviço do Texto Original 2.763→1.229L, Mapas (`map-viewer-modal.js` 3.995→1.740L, `map-place-card.js` 2.061→1.584L), Biblioteca 3.129→1.621L, Pessoas 2.767→1.068L, Tradutor 2.139→1.120L, Explorador 2.560→1.464L e motor de auditoria OCR/PDF 2.674→202L (módulos em `formats/pdf/`). Estúdio Visual com registro único das 50 abas (`ui/visual-studio-registry.js`, A24); `store.js`/`app.js` fatiados com lazy loading (A23); 8 ciclos quebrados (A19) e SQL direto fora da UI (A20). Ao fim: 412 JS, 0 imports quebrados, 0 ciclos estáticos.
- **CI/build (A26):** validação de imports ESM/JSON/Python no workflow, `npm ci` com cache, `setup-gradle`, falha sem keystore e `abiFilters` conferido — arquivo de workflow pronto aguardando permissão `workflows` do aplicativo do GitHub para publicar (a rota de snapshot recebe 403 nesse caminho); `.gitignore` cobre os binários gerados no postinstall.
- **Docs (A27):** histórico antigo da conversa entre as IAs arquivado em `docs/historico-conversa-ias-2026-12.md`; `docs/estado-atual.md` volta a ser retrato vigente + entradas recentes.
