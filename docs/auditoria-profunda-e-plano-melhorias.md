# Go Bible — Auditoria Profunda Completa e Plano Mestre de Melhorias (Lotes A1 a A27)

> **Elaborado por:** Antigravity (Arquiteta / Auditoria Completa) em **19/12/2026** sobre o commit `5ba104c`
> **Executor:** Zé (Muse) — **seguir rigorosamente 1 lote por vez (`A1` → `A27`), respeitando a skill `.agent/skills/arquitetura-modular/SKILL.md` (máximo 3 a 5 arquivos por lote, 1 commit funcional na `main` por lote, `node --check` + validações + marcação `[x]` + registro em `docs/estado-atual.md`).**
> **Escopo real auditado linha a linha:** `356` arquivos JS (`~261 mil` linhas em `www/js/`), `38` arquivos Java Android (`41.969` linhas em `native-android/`), `31` arquivos CSS (`24.297` linhas em `www/css/`), `www/index.html`, `14` workflows em `.github/workflows/`, `38` entradas em `scripts/`, `package.json`, `capacitor.config.json`, `AGENTS.md` e `docs/estado-atual.md`.
> **Baseline verificado:** `0` erros de sintaxe JS (`node --check`) e `0` imports relativos quebrados nos `356` arquivos.

---

## 1. Regras Inegociáveis para TODA esta Fila (Não Quebrar)

1. **Aplicar `.agent/skills/arquitetura-modular/SKILL.md` em cada lote:** definir camadas afetadas (`domain/`, `contracts/`, `adapters/`, `state/`, `ui/`), tocar no máximo **3 a 5 arquivos por lote** (lotes grandes já foram divididos em sublotes `a`/`b` para respeitar o teto), nunca colocar SQL/bridge/Gemini direto na UI, declarar entrada/saída/erro em pt-BR para toda função nova.
2. **NÃO reintroduzir nada que o Fabio mandou remover ou pausar:**
   - Sem popups das 4 áreas (Bíblia, Comentário, Dicionário, Biblioteca);
   - Sem cópias das 4 áreas dentro do Estudo (antiga Exegese) nem faixa de atalhos no rodapé do Estudo;
   - Sem função de criar/tocar música na interface da Harpa Cristã (`52460b0`);
   - Sem IA no Organizador OCR/PDF (100% local/off-line);
   - Sem mexer em **Falantes**, **NuBerea** nem propor o **ponto 7**;
   - Sem alterar decisões visuais já aprovadas (etiquetas D3, Festas, menu principal, letras das abas de Configurações, filtros B, Harpa na 2.ª caixa, Explorador Capa grande, Rodadas 1–5).
3. **Read-Only absoluto** nos arquivos originais do usuário (`.mybible`, `.ebapp`, PDFs/EPUBs originais).
4. **Interface 100% pt-BR** e **nunca exibir a palavra "MACULA"** em textos visíveis ao usuário (sempre **"Texto Original"**).
5. **Se travar em algum lote:** não improvise — marque `[bloqueado]` na tabela abaixo e registre a dúvida em `docs/estado-atual.md` para a Antigravity.

---

## 2. Retrato Consolidado da Saúde do Aplicativo (Achados Fatuais)

| Dimensão | Indicador medido no código real (`5ba104c`) |
|---|---|
| **Integridade básica JS** | `356` arquivos JS · `0` erros de sintaxe · `0` imports quebrados |
| **Bugs Críticos (`P0`)** | **18 bugs concretos** (loop 60ms na tela dividida, OOM >500 MB em download nativo, dados autorais fora do backup, 4 integrações quebradas no Editor de Texto, perda silenciosa de estudos em `localStorage`, migração vazia de "Adicionar a estudo", ressurreição de nota apagada, 2 abas montando dentro de `getSecondaryBoxLabel()`, race condition matando aba no Estúdio Visual, seletor MySword quebrado por assinatura errada, bypass do teto Pro, loop poison-pill no Piloto Automático, `smart_economy` morto + failover silencioso Free→Pro, guarda Read-Only ausente no Explorador nativo, `PDDocument.load` sem tempFileOnly, splash tampando erro fatal de boot, corrupção de memória pós-pré-voo, botão "Quem comenta" travado) |
| **Bugs/Gargalos Altos (`P1`)** | **~32 problemas concretos** (pré-voo gastando 42,3s fixos em toda abertura, 5 `MutationObserver(subtree:true)` simultâneos, `store.getBibles/Dictionaries/Commentaries` O(N²) sem memoização, perda de HTML rico em Notas, falha na rejeição de palma e perda de traços na Lousa, caches `Map` sem LRU em 10+ serviços, tempestade de `render()` via `verseTextFor()` em 16 telas, 158 IPCs incanceláveis em dicionários, `invalid_grant` zumbi no Google Drive, concorrência SQLite em `PdfTextCacheDb` e `LibraryCatalogDb`, `startService()` em 2º plano no Android 8+, XSS em 4 pontos de `innerHTML`, `ajustes-fabio.css` quebrando Tema Escuro/Sépia + 20 folhas ignorando `midnight`/`oled`, etc.) |
| **Dívida Arquitetural (`P2`/`P3`)** | **8 ciclos circulares** (`logger.js` com 7 serviços + `nav-modal ↔ reader-view`), **2.265 `!important`** em 6 folhas CSS, **121 cópias de `escapeHtml`/`esc`**, **24 telas `ui/` importando `native-bridge.js`** (9 com SQL/IA direto), **5.946 linhas de PDF off-line dentro de `www/js/ai/`**, **~3.200+ linhas de código morto confirmado** (fora as 4 réplicas e motores da Harpa), **15 monólitos acima de 2.000 linhas**, **`AGENTS.md` (143 KB) + `estado-atual.md` (234 KB)** |

---

## 3. Fila Mestre em Lotes Curtos (Checklist Oficial: `A1` → `A27`)

> **Regra de ordem:** primeiro **Onda 1 (P0 críticos — estabilidade e proteção dos dados do Fabio)** → **Onda 2 (P1 — performance 24k/234/226/158, Android nativo e segurança)** → **Onda 3 (Contratos, temas CSS, Harpa, deuterocanônicos e UX)** → **Onda 4 (Modularização real e quebra de monólitos/ciclos)** → **Onda 5 (CI/Build, scripts e higiene dos docs)**.

| Ordem | Onda | Lote | Título do Lote | Camadas | Qtde Arq. | Status | Commit |
|---:|---|---|---|---|---:|---|---|
| 1 | **Onda 1 (P0)** | **`A1`** | Tela Dividida: eliminar loop 60ms de `resize`, isolar `store.js` e `EXEGESIS_WS_FLAG_KEY` | `state`, `ui` | 3 | `[x]` | `179a66a` |
| 2 | **Onda 1 (P0)** | **`A2`** | Boot & Pré-voo: erro fatal acima do splash, preservar `workspace-state` e eliminar espera fixa de 42s | `state`, `ui` | 4 | `[x]` parcial* | `363e7dc` |
| 3 | **Onda 1 (P0)** | **`A3`** | Estúdio Visual P0: mover `busca-construcao`/`realia-capitulo`, cancelar corridas ao trocar aba e destravar "Quem comenta" | `ui` | 2 | `[x]` | `111dd71` |
| 4 | **Onda 1 (P0)** | **`A4`** | Editor de Texto P0: consertar 4 integrações quebradas, migração de "Adicionar a estudo", deep-copy e cota `localStorage`→IDB | `adapters`, `ui` | 3 | `[x]` | `c998332` |
| 5 | **Onda 1 (P0)** | **`A5`** | Notas & Lousa Caneta: eliminar ressurreição de notas, preservar HTML rico e corrigir flush/palma/exclusão da Lousa | `adapters`, `ui` | 4 | `[x]` | `7ec0133` |
| 6 | **Onda 1 (P0)** | **`A6`** | Orçamento Pro, Failover IA & Piloto Automático: fechar bypass Pro, matar loop poison-pill e corrigir `smart_economy`/Pacific Time | `adapters`, `state`, `ui` | 4 | `[x]` | `d5717d1` |
| 7 | **Onda 1 (P0)** | **`A7`** | Seletor MySword quebrado + OOM Nativo (`MapReader`, `PDDocument`) + Guarda Read-Only no Explorador | `native-android`, `ui` | 5 | `[x]` | `585cddb` + `95dd4aa` |
| 8 | **Onda 1 (P0)** | **`A8`** | Backup Consolidado Google Drive: cobrir dados autorais faltantes, tratar `invalid_grant`/CSRF e usar streaming + lock SQLite | `adapters`, `native-android`, `ui` | 4 | `[x]` | `7a06f5b` |
| 9 | **Onda 2 (P1)** | **`A9`** | Tarefas em 2.º Plano & Watchdogs: eliminar morte silenciosa de tarefa ativa, sequestro EPUB e falta de timeout em PDF/OCR | `state`, `adapters`, `ui` | 5 | `[x]` | `71f8bd5` |
| 10 | **Onda 2 (P1)** | **`A10a`** | Android Nativo — Concorrência SQLite, Serviços & Pools (`PdfTextCacheDb`, `Preflight`, `AiBackground`, `SqlReadOnlyPool`, `LibraryReader`) | `native-android` | 5 | `[x]` | `20fb4a1` |
| 11 | **Onda 2 (P1)** | **`A10b`** | Android Nativo — Segurança, Vazamentos de FD/Bitmap e Erros Amigáveis (`Manifest`, `BibleCore`, `CoverPicker`, `PdfGeometry`, `AuditWorker`) | `native-android` | 5 | `[x]` | `913680d` |
| 12 | **Onda 2 (P1)** | **`A11`** | Caches LRU & Escala 24.322 Livros (limitar `ebapp`, `media-cache`, `mysword-commentary`, `previewCache` e migrar mapa dividido p/ IDB) | `adapters`, `ui` | 5 | `[x]` | `06cdb68` |
| 13 | **Onda 2 (P1)** | **`A12`** | Performance do Núcleo & TTS (memoizar `store.js`, otimizar `PREFS_CHANGED`/favorito/`logger.js`, corrigir `stopTts`/`resumeTts` e N29) | `state`, `ui` | 5 | `[x]` | `78e321c` |
| 14 | **Onda 2 (P1)** | **`A13a`** | Performance & Corridas — Loader coalescido de `verseTextFor`, memoização SRTM/Viewshed e cancelamento em 158 Dics / 226 Coments | `adapters`, `ui` | 5 | `[x]` | `97cdc2f` |
| 15 | **Onda 2 (P1)** | **`A13b`** | Corridas & Observers — `overlaySeq` Mapas, `timelineSeq` Linha do Tempo, `{ rebuildDropdown: false }` e `createSentinelTracker` | `state`, `ui` | 5 | `[x]` | `35353ea` |
| 16 | **Onda 2 (P1)** | **`A14a`** | Segurança XSS — Sanitizar `innerHTML` em Dicionários internos, Editor de Texto, colagem, Notas ricas e `map-service.js` | `domain`, `adapters`, `ui` | 5 | `[x]` | `01772ae` |
| 17 | **Onda 2 (P1)** | **`A14b`** | Cloud Auth, TTS & Tradutor — Retry 401, clock skew, remover side-effect de `getCloudTtsStatusSnapshot` e corrigir retry 429 do Tradutor | `adapters`, `ui` | 4 | `[x]` | `145676f` |
| 18 | **Onda 3 (UX/Contratos)** | **`A15a`** | CSS Temas Escuro/Sépia/Midnight/OLED — polaridade `data-theme-mode="dark"` + corrigir 177 hex claros e duplicatas de `ajustes-fabio.css` | `css`, `state` | 4 | `[ ]` | — |
| 19 | **Onda 3 (UX/Contratos)** | **`A15b`** | CSS Vazamentos & SVG — remover lista negra `#vs-body svg text !important`, `article div !important`, global `select` e `var(--text)`→`var(--text-main)` | `css`, `ui` | 5 | `[ ]` | — |
| 20 | **Onda 3 (UX/Contratos)** | **`A16`** | Harpa Cristã (Letra/Cifras/Partitura) — scroll além de 60 itens, tirar varredura de `Download`, cache negativo, zoom fluido e erros limpos | `adapters`, `ui` | 2 | `[ ]` | — |
| 21 | **Onda 3 (UX/Contratos)** | **`A17a`** | Deuterocanônicos & Navegação — corrigir `canon.js` e `bible-refs.js` (Dn 3:31–90, Dn 13–14, Et 10:4–16, livros 67–81) + `app.js` 22 subáreas | `domain`, `state` | 3 | `[ ]` | — |
| 22 | **Onda 3 (UX/Contratos)** | **`A17b`** | Estudo & Catena — `navigateTo` em História/Manuscrito, `seq` em `macula-verse-panel.js`, toggle inicial da Catena e busca acentuada em Dicionário | `ui` | 5 | `[ ]` | — |
| 23 | **Onda 3 (UX/Contratos)** | **`A18a`** | Contratos Visuais & Textos — corrigir `"Falta o módulo de o módulo..."`, tirar `MACULA`/`macula_bible.db` visíveis, `.on`→`.is-active`, grupos fechados | `adapters`, `ui` | 5 | `[ ]` | — |
| 24 | **Onda 3 (UX/Contratos)** | **`A18b`** | Sem ARC fixa + Manual + Foco — substituir ARC fixa em Semântico/Fundação, atualizar `app-manual-content.js`/`app-ai-blueprint.js`, corrigir foco de busca e `library-health-view.js` | `state`, `ui` | 5 | `[ ]` | — |
| 25 | **Onda 4 (Modularização)** | **`A19`** | Quebrar os 8 Ciclos Circulares (`logger.js` por registro de provedores + `nav-modal ↔ reader-view`) e criar `core/html-utils.js` | `domain`, `state`, `ui` | 5 | `[ ]` | — |
| 26 | **Onda 4 (Modularização)** | **`A20`** | Eliminar SQL Direto na UI — extrair `formats/internal-dictionary-service.js`, limpar `nav-modal`/`verse-actions-menu` e registrar comentário no `format-registry` | `adapters`, `ui` | 5 | `[ ]` | — |
| 27 | **Onda 4 (Modularização)** | **`A21`** | Descontaminar `www/js/ai/` e `ebapp.js` — mover 3 motores PDF/OCR off-line p/ `formats/pdf/`, `gemini-ui-renderer.js` p/ `ui/` e `mountEbAppGate` p/ `ui/ebapp-gate.js` | `adapters`, `ui` | 5 | `[ ]` | — |
| 28 | **Onda 4 (Modularização)** | **`A22`** | Limpeza de Código Morto Confirmado (~3.200 linhas órfãs sem tocar nas 4 réplicas nem nos motores da Harpa) | `ui`, `css`, `ai` | 5 | `[ ]` | — |
| 29 | **Onda 4 (Modularização)** | **`A23`** | Fatiar `store.js` e `app.js` + Lazy Loading (`import()`) dos workspaces pesados (executar em 3 sublotes `A23a`/`A23b`/`A23c` de 4 arq. cada) | `state` | 4×3 | `[ ]` | — |
| 30 | **Onda 4 (Modularização)** | **`A24`** | Fatiar `visual-studio-modal.js` — `visual-studio-registry.js` único + unificar scroll `#vs-body`×`.ev-wrap` + extrair 5 abas embutidas (sublotes `A24a`/`A24b`) | `ui` | 5×2 | `[ ]` | — |
| 31 | **Onda 4 (Modularização)** | **`A25`** | Fatiar os demais Monólitos (`macula-verse-panel`, `macula-service`, `map-viewer-modal`, `library-modal`, `people-tree-modal`, `tools-file-explorer`, `tools-doc-translator`) — 1 sublote de 3–5 arq. por monólito | `domain`, `adapters`, `ui` | 4–5/sub | `[ ]` | — |
| 32 | **Onda 5 (CI & Higiene)** | **`A26`** | Hardening do CI/Build (`build-android-apk.yml`, `package.json`, `.gitignore`): `pull_request`, checagem de imports ESM/JSON/Python, `npm ci`, falha se keystore faltar | `ci`, `build` | 3 | `[ ]` | — |
| 33 | **Onda 5 (CI & Higiene)** | **`A27`** | Higiene de `scripts/` e Documentação (`build_stepbible_data.py` raw docstring, organizar `scripts/`, arquivar histórico antigo de `estado-atual.md`) | `scripts`, `docs` | 4 | `[ ]` | — |

---

## 4. Especificação Detalhada de Cada Lote (`A1` → `A27`)

---

### ONDA 1 — Estabilidade Crítica, Perda de Dados e Bugs P0

#### Lote `A1` — Tela Dividida: Loop Infinito de 60ms + Isolamento de Estado
- **Camadas:** `state/`, `ui/`
- **Arquivos (3):** `www/js/ui/global-split-screen.js`, `www/js/core/store.js`, `www/js/core/app.js`
- **Problemas exatos e correção:**
  1. **`global-split-screen.js:309-323, 466-471` (P0):** `applyLayout()` dispara `window.dispatchEvent(new Event('resize'))` e o listener de `resize` agenda `setTimeout(applyLayout, 60)` infinitamente (~16×/s). **Fix:** adicionar guarda booleana `let emittingSyntheticResize = false` em volta do `dispatchEvent`, ignorar no listener quando `emittingSyntheticResize === true`, adicionar guarda `let splitInitialized = false` em `initGlobalSplitScreen()`, fazer throttle por `requestAnimationFrame` no `pointermove` do divisor (`L390-400`) e só ligar o `MutationObserver` de `document.body` (`L243-247`) enquanto `active === true` (desconectando ao sair da divisão).
  2. **`store.js:551-577, 900-905` (P1):** No 2.º painel (`IN_SPLIT_PANE`), `persistNow()` regrava `STORAGE_KEY` inteiro com `state.prefs` e `state.moduleOverrides` locais ao navegar de versículo, revertendo mudanças feitas no painel principal. **Fix:** separar `persistNavigationOnly()` (no 2.º painel grava só em `sessionStorage`, nunca toca `STORAGE_KEY`) de `persistSharedPrefs()` (só grava `prefs`/`moduleOverrides` quando alterados explicitamente, fazendo merge fresco do `STORAGE_KEY`). Em `setActiveDictionary(..., { explicit: true })` (`L900-905`), chamar `announceSharedStateChanged()`.
  3. **`app.js:343-357, 2775-2799` (P1):** (a) `markActiveWorkspace` não pode gravar/apagar `EXEGESIS_WS_FLAG_KEY` no `localStorage` quando `isInSplitPane()` for `true`, e `'tools'`/`'exegesis'` devem constar em `VALID_WORKSPACES` (`workspace-state.js` fica p/ A2). (b) Em `app:split-sync-passage` (`L2789`), se `book` e `chapter` já forem os atuais, atualizar apenas `store.setActiveVerse(verse)` + `highlightAndScrollToVerse(verse)` sem forçar re-render SQLite completo do capítulo; trocar janela fixa de `400ms` por origem explícita (`source: 'split-sync'`) no evento de estado.
- **Invariantes:** Divisor arrastável, cadeado N27, troca de lado e abertura no outro painel continuam funcionando em retrato e paisagem.
- **Validação:** `node --check`; em headless com tela dividida ligada, confirmar 0 chamadas repetitivas a `applyLayout()` após 1s ocioso e mudança de tema no painel 1 preservada após navegar no painel 2.

#### Lote `A2` — Boot & Pré-voo: Erro Fatal Visível, Memória de Workspace e Fim da Espera de 42s
> *Parcial (19/12/2026, `363e7dc`): tudo feito EXCETO pular a navegação das telas na abertura normal da mesma versão — esse subitem conflita com a decisão vigente do Fabio de verificar tudo atrás da imagem em toda abertura e aguarda decisão dele (ver `docs/estado-atual.md`).
- **Camadas:** `state/`, `ui/`
- **Arquivos (4):** `www/index.html`, `www/css/base.css`, `www/js/core/preflight.js`, `www/js/core/workspace-state.js` (e ajuste mínimo em `www/js/core/app.js` — se preferir 4 arquivos exatos, mover `base.css` inline no `showBootError` ou fazer em 5 arquivos!)
- **Problemas exatos e correção:**
  1. **`index.html:74, 299-307` + `base.css:259` (P0):** `showBootError()` exibe `#boot-error` (`z-index: 999`) escondido atrás de `#gb-splash` (`z-index: 2147483000`) e imprime `err.stack` cru. **Fix:** em `showBootError()`, remover/ocultar `#gb-splash` imediatamente, elevar `.boot-error` para `z-index: 2147483600`, exibir mensagem amigável em pt-BR + botão "Copiar detalhe técnico" colapsado.
  2. **`app.js:3191-3229` + `workspace-state.js:29-43, 144-145, 211-229` (P0):** Após o pré-voo, `restorePreflightState()` restaura `localStorage`, mas `mem` em memória de `workspace-state.js` continua sujo com a última tela do pré-voo e sobrescreve o `localStorage` 180ms depois. **Fix:** exportar `setWorkspacePersistenceSuspended(bool)` e `reloadWorkspaceStateFromStorage()` em `workspace-state.js`; suspender persistência durante o pré-voo e recarregar `mem` ao restaurar. Incluir `'tools'` e `'exegesis'` em `VALID_WORKSPACES`.
  3. **`preflight.js:61, 149-153, 194-209, 505-611, 704-712` (P0/P2):**
     - As 94 telas × `450ms` impõem **42,3s+ fixos** em toda abertura! **Fix:** salvar hash/versão já verificada (`gobible_preflight_nav_ok_version_v1`); na abertura normal da mesma versão já aprovada, rodar apenas verificação rápida de integridade de módulos/inbox/bancos (~1–3s), mantendo a navegação completa das 94 telas automaticamente **após cada atualização de versão do APK** e manualmente via botão **"Verificação completa"** em Configurações → Sistema.
     - Cancelar o timer em `withActiveTimeout()` no `finally` (elimina ~54 timers vazados).
     - Adicionar flag `disposed` no listener assíncrono `capApp.addListener('appStateChange', ...)` (`L194-201`).
     - Passar `friendlyReason(err)` (`L203-209`) por `sanitizeUserMessage()` de `user-facing-error.js`.
- **Invariantes:** Primeira abertura após atualizar o APK continua rodando o pré-voo completo das 94 telas; relatório de abertura agrupado (auditoria 1/8) intacto.
- **Validação:** `node --check`; testar boot rápido (segunda abertura) + boot completo após limpar a versão salva + restauração da última aba salva sem corrupção.

#### Lote `A3` — Estúdio Visual P0: Abas Montando no Lugar Errado + Corridas ao Trocar Aba + "Quem Comenta"
- **Camadas:** `ui/`
- **Arquivos (2):** `www/js/ui/visual-studio-modal.js`, `www/js/ui/commentary-compare-view.js`
- **Problemas exatos e correção:**
  1. **`visual-studio-modal.js:658-676, 2240-2692` (P0):** `busca-construcao` e `realia-capitulo` estão sendo montadas dentro de `getSecondaryBoxLabel()` em vez de `renderBodyInner()`, destruindo e vazando a aba a cada clique na barra superior! **Fix:** retornar apenas o rótulo string em `getSecondaryBoxLabel()` (`'Busca e filtros'` / `'Capítulo'`) e mover a montagem de `renderSyntaxSearchTab` e `renderRealiaTab` para `renderBodyInner()` com `runPluginCleanup()` adequado.
  2. **`visual-studio-modal.js:953-982, 1439, 1591, 1809, 2067, 2210` (P0):** `switchHubTab()` não cancela análises em andamento das 5 abas embutidas (`Words`, `Compare`, `Xray`, `Cooc`, `Numq`), e seus `render*ResultsOnly()` chamam `renderBody()` quando não acham `#vs-...-slot`, destruindo a nova aba! **Fix:** chamar `cancelActiveWordsRun()`, `cancelActiveCompareRun()`, `cancelActiveCoocRun()`, `cancelActiveNumqRun()` e incrementar `xrayRunSeq` dentro de `switchHubTab()`; além disso, em cada `render*ResultsOnly()`, retornar cedo se `activeHubTab` não for mais a aba dona daquele slot.
  3. **`commentary-compare-view.js:204-212, 248-285` (P0):** `loadPassage()` não aborta `presenceAbort` nem reseta `state.presenceBusy = false`, travando o botão "Quem comenta" como desabilitado para sempre ao avançar versículo. **Fix:** em `loadPassage()`, abortar `presenceAbort`, zerar `presenceAbort = null` e definir `state.presenceBusy = false`.
- **Invariantes:** Todas as 50 abas do Estúdio Visual e o pré-voo continuam íntegros.
- **Validação:** `node --check`; abrir Busca por Construção e Realia do Capítulo em headless, abrir/fechar menus da topbar sem perder estado; testar troca rápida de aba durante execução.

#### Lote `A4` — Editor de Texto P0: 4 Integrações Quebradas, Migração de Estudos e Estouro de `localStorage`
- **Camadas:** `adapters/`, `ui/`
- **Arquivos (3):** `www/js/ui/exegesis-study-editor.js`, `www/js/ui/word-editor/word-io.js`, `www/js/formats/verse-user-data.js`
- **Problemas exatos e correção:**
  1. **`exegesis-study-editor.js:701-729` (P0):** Corrigir os 4 callbacks quebrados:
     - `insert-bible` (`L704`): ler `htmlBlock` (`({ htmlBlock, html }) => insertHtmlAtCursor(htmlBlock || html || '')`) em vez de `{ html }` (que inseria `"undefined"`).
     - `voice-dictation` (`L711`) e `ocr-scan` (`L718`): passar `onInsertText` (nome exigido por `google-cloud-tools-ui.js`).
     - `youtube-videos` (`L726`): passar `onInsertLink` formatando o objeto `vid` (`title`, `url`, `channel`) em bloco de link seguro.
  2. **`word-io.js:113-125, 141` (P0):** `convertStructuredStudyToHtml` lê `s.items`, mas `verse-user-data.js` salva `study.sections[].items[]` (`{ refLabel, text, comment }`). **Fix:** ler corretamente `study.sections` (com fallback para `study.items` legado) e, quando o usuário adicionar novos versículos via Bíblia → ⋮ → "Adicionar a estudo" a um estudo já migrado (`existingIds.has(s.id)`), anexar os itens novos ainda não incorporados (rastreando `syncedStructuredItemCount` ou IDs) em vez de pular silenciosamente.
  3. **`exegesis-study-editor.js:504, 1315` (P1):** Em "Duplicar Estudo" e "Salvar como", fazer `structuredClone`/cópia profunda de `pageConfig`, `tags`, `comments`, `footnotes`, `endnotes`, `versions` e **limpar `sourceStructuredId: ''`** na cópia para nunca corromper o original.
  4. **`word-io.js:196-215, 277-302` (P0/P2):**
     - Migrar a persistência principal dos estudos ricos (`estudo_biblico_exegesis_studies_rich_v1`) para **IndexedDB** (`gobible_rich_studies_v1`, mantendo espelho leve sem base64/snapshots antigos no `localStorage` ou aviso explícito se falhar, **nunca** engolindo `QuotaExceededError` em `catch (_) {}` e fingindo `"Documento salvo."`).
     - Corrigir `extractZipEntryText` (`L277-302`) lendo o **Central Directory** do ZIP (em vez do Local File Header `pos + 18` onde `compSize === 0` em `.docx` com *data descriptor*).
- **Invariantes:** Todos os estudos e pastas existentes em `localStorage` são migrados automaticamente na 1.ª abertura sem perda; backup do Google Drive (Lote A8) lerá o novo store.
- **Validação:** `node --check`; teste em Node de `convertStructuredStudyToHtml` com formato real de `verse-user-data.js`, deep-copy de estudo e extração de `.docx` com data descriptor.

#### Lote `A5` — Notas & Lousa Caneta: Fim da Ressurreição, Preservação de HTML Rico e Palma na Lousa
- **Camadas:** `adapters/`, `ui/`
- **Arquivos (4):** `www/js/ui/exegesis-notes-app.js`, `www/js/ui/exegesis-notes-panel.js`, `www/js/formats/exegesis-annotations-store.js`, `www/js/ui/exegesis-stylus-canvas.js`
- **Problemas exatos e correção:**
  1. **`exegesis-notes-app.js:466-474, 509-537, 1024-1067, 1108-1117` (P0/P1):**
     - Manter conjunto `deletedNoteIds` em sessão + versão de gravação (`saveToken`) e impedir `persistActiveNoteNow()` / `destroy()` de regravar qualquer nota excluída.
     - Substituir booleano `suppressNextSync` por contador `pendingLocalSaves` (só reage a eventos externos quando `pendingLocalSaves === 0`), e em `onExegesisAnnotationsChanged` não sobrescrever texto ainda com `saveTimer` ativo.
     - **Corrigir perda de HTML rico (`L466-474, 517-527`):** gravar o mesmo `updatedAt` (ou comparar `body` normalizado em vez de `prevTs >= sharedTs`, já que `saveExegesisNote` gera `Date.now()` ≥1 ms depois!).
     - Corrigir ternário morto (`L630` indicador de nota fixada) e comparação `'Nova nota'` vs `'Nova Nota'` (`L909`).
  2. **`exegesis-notes-panel.js:221-277, 281, 549-556, 903-912` (P1/P2):**
     - Ao apagar nota pelo painel lateral, purgar também `estudo_biblico_exegesis_simple_notes_v1` e limpar `setOpenNoteId('')` se era a nota aberta (Contrato §4.1).
     - Adicionar trava de reentrância em `openExegesisNoteEditor` (evita 2 modais/leak de `keydown`) e incluir livros `67..73` no seletor (`L281`).
  3. **`exegesis-annotations-store.js:220-257, 287-303, 569-606, 891-905` (P1/P2):**
     - Não cachear `null` permanentemente se `openDb()` falhar 1 vez; resolver `idbPut`/`idbDelete` em `tx.oncomplete`; tornar `importExegesisAnnotationsSnapshot` uma única transação atômica.
     - Aceitar `updatedAt` opcional em `saveExegesisNote` para sincronia exata com o HTML rico.
  4. **`exegesis-stylus-canvas.js:525-535, 552-555, 570-574, 625-632, 650-654` (P1):**
     - Em `destroy()`, chamar `commitEditingText()` e fazer flush síncrono/disparado de `saveStylusBoard(board)` se houver alteração pendente.
     - Elevar `lastPenAt` para escopo do componente (fora de `bind()`) e **não chamar `render()` completo ao fim de cada traço** (atualizar só o estado dos botões Desfazer/Refazer e redesenhar o canvas), restaurando a rejeição de palma de 600ms e eliminando flicker na caneta do Legion Y700.
     - Ao excluir a prancha atualmente aberta, abrir outra prancha ou criar prancha limpa nova para que traços seguintes não ressuscitem a excluída.
- **Invariantes:** Contrato §4.1 integral; layout D4 da Lousa e reforço leve (`709f665`) intocados.
- **Validação:** `node --check`; testar criar nota com negrito → sair → voltar (HTML preservado) → apagar pelo painel lateral e pela área Notas (não ressuscita); testar desenhar e trocar imediatamente de aba na Lousa.

#### Lote `A6` — Orçamento Pro, Failover IA e Piloto Automático (Proteção Financeira P0)
- **Camadas:** `adapters/`, `state/`, `ui/`
- **Arquivos (4):** `www/js/ai/gemini-config.js`, `www/js/ai/gemini-client.js`, `www/js/ai/library-ai-autopilot.js`, `www/js/ui/settings-ai-tab.js`
- **Problemas exatos e correção:**
  1. **`gemini-config.js:197-199, 242, 379-386, 401-421, 546-563` (P0/P1):**
     - Em `resolveExecutionInstanceOrder`, `forceInstance === 'pro'` DEVE respeitar `proCheck.ok` (teto mensal/pausa/disabled), aceitando bypass **apenas** com flag explícita `allowPausedDiagnostic: true` (usada exclusivamente no teste de conectividade).
     - Conectar `smart_economy`: considerar `'batch'`, `'background'`, `'heavy'`, `'notebook_rag'`, `'tts'` corretamente (ou respeitar política real: tarefas de lote/background no Free, pesadas interativas no Pro, nunca modo morto).
     - Corrigir `cooldownFallback` (`L409-421`) para não ignorar `proCooldownUntil`; corrigir espelho legado `cfg.apiKey` para não vazar `proApiKey` em `free_only` ou `proEnabled === false`; aplicar estimativa conservadora mínima quando `usageMetadata` vier ausente.
  2. **`gemini-client.js:54-58, 104, 289-290, 308-326` (P0/P1):**
     - Avaliar regex de Spend Cap/billing **antes** do retorno antecipado de 429 (`L54-58`).
     - Nunca fazer failover silencioso de **Free → Pro** em HTTP 400 (prompt malformado) nem ocultar em `usedFailover` quando migrou para Pro; gravar `freeCooldownUntil` quando `inst === 'free'` receber 429; adicionar timeout padrão (ex.: 90s) no `fetch` quando o chamador não passar sinal com timeout.
  3. **`library-ai-autopilot.js:45-50, 194-215, 390-408, 485-486, 550-712` (P0/P1):**
     - Adicionar `sessionFailedBookIds` (com teto de 2 tentativas por livro na sessão) e filtrá-los da fila, eliminando o **loop infinito poison-pill** sobre 1 PDF ilegível.
     - Alinhar janelas de cota diária ao fuso `America/Los_Angeles` (usando `getPacificDateStamp()` de `gemini-config.js`) para evitar bloqueio falso entre 00:00–05:00 BRT.
     - Remover listener `abort` no término normal do timer em `interruptibleSleep` (`L390-408`) e limitar `sessionSiblingsMap`.
  4. **`settings-ai-tab.js:94-96, 343-355, 398-399` (P0/P1):**
     - Remover `resetMonthlyProPause()` automático ao testar chave Pro (`L399`) — manter botão separado e explícito caso o usuário queira reabrir manualmente.
     - Corrigir resumo de prioridade (`L95-96`) para mapear os 4 valores reais (`pro_first`, `smart_economy`, `pro_only`, `free_only`).
     - Botão "Mostrar/Ocultar" chave (`L343-355`) não deve chamar `updateGeminiConfig()` (apenas alternar `input.type`).
- **Invariantes:** Trava mensal de US$ 9,50 da Instância Pro inviolável; layout em lista de linhas de Configurações → Assistente IA preservado.
- **Validação:** `node --check`; testes unitários em Node cobrindo `forceInstance: 'pro'` com Pro pausada, failover Free→Pro bloqueado em HTTP 400, poison-pill pulado após 2 falhas e rótulos dos 4 modos de prioridade.

#### Lote `A7` — Seletor MySword Quebrado + OOM Nativo + Guarda Read-Only no Explorador
- **Camadas:** `native-android/`, `ui/`
- **Arquivos (5):** `www/js/ui/tools-mysword-builder.js`, `www/js/ui/tools-file-explorer.js`, `native-android/.../plugins/MapReaderPlugin.java`, `native-android/.../plugins/ToolsDocumentTranslatorEngine.java` + `ToolsMySwordBuilderEngine.java` *(e guarda Read-Only em `ToolsFileManagerEngine.java` — fazer em **A7a** [JS+MapReader+FileManager, 4 arq] e **A7b** [ToolsDocumentTranslatorEngine + ToolsMySwordBuilderEngine, 2 arq] para ficar estritamente ≤ 5 arquivos!)*
- **Problemas exatos e correção:**
  1. **`tools-mysword-builder.js:1216-1222` (P0):** Corrigir chamada `nativeBridge.fmListDirectory({ path: pickerPath, sortBy: 'name', sortDir: 'asc' })` e ler `res.currentPath || res.path || pickerPath`.
  2. **`MapReaderPlugin.java:49, 511-559` (P0):** Eliminar `ByteArrayOutputStream` + `Base64.encodeToString` de 120 MB na RAM (>500 MB heap). Gravar stream direto em arquivo temporário e devolver `filePath` (com compatibilidade/helper para leitura do arquivo no JS).
  3. **`ToolsDocumentTranslatorEngine.java:373` e `ToolsMySwordBuilderEngine.java:334` (P0):** Trocar `PDDocument.load(pdfFile)` por `PDDocument.load(pdfFile, MemoryUsageSetting.setupTempFileOnly())`.
  4. **`ToolsFileManagerEngine.java:263-420, 807-818` + `tools-file-explorer.js:1826-1867` (P0/P1):**
     - No nativo: rejeitar `deleteItems`/`renameItem`/`moveItems` se o caminho corresponder a módulo registrado ativo ou extensão de módulo original MySword/`.ebapp` fora de pastas temporárias/exportações (ou exigir flag `allowProtectedConfirmed: true` apenas após confirmação explícita de alto risco), e impedir exclusão de raízes (`/storage/emulated/0`, `mysword`, `EstudoBiblico/Modulos`).
     - Na UI do Explorador (`tools-file-explorer.js`): trocar o duplo clique silencioso de 4,5s por modal claro listando quantidade + nomes dos arquivos selecionados (e aviso vermelho se houver pasta/módulo), preservando o padrão visual de confirmação.
- **Invariantes:** Guardrail §2.3 Read-Only reforçado no nativo; Explorador Capa grande e leitor interno de conferência intactos.
- **Validação:** `node --check`; revisão Java sem erros de compilação/imports; teste do seletor do Criador MySword em headless/mock.

#### Lote `A8` — Backup Consolidado Google Drive (Completude de Dados + `invalid_grant` + Streaming + Lock SQLite)
- **Camadas:** `adapters/`, `native-android/`, `ui/`
- **Arquivos (4):** `www/js/formats/google-drive-backup-service.js`, `native-android/.../plugins/GoogleDriveBackupPlugin.java`, `native-android/.../plugins/LibraryCatalogDb.java`, `www/js/ui/settings-reading-prio-tabs.js`
- **Problemas exatos e correção:**
  1. **`google-drive-backup-service.js:30-53, 98, 118, 154, 207-294, 454-460` (P0/P1):**
     - Incluir no backup consolidado os dados autorais que estavam de fora: `estudo_biblico_exegesis_simple_notes_v1` (HTML rico das notas), `estudo_biblico_reader_verse_edits_v1`, `estudo_biblico_studies_v1`, `estudo_biblico_exegesis_pen_strokes_v1`, `estudo_biblico_exegesis_pen_text_marks_v1`, `estudo_biblico_exegesis_pen_prefs_v1`, `go_bible_fundacao_grafo_v1`, `go_bible_fundacao_citacoes_v1`, `gobible_arg_map_user_v1`, `estudo_biblico_gemini_sessions_v1`, `gobible_rich_studies_v1` (IndexedDB do A4), `gobible_stylus_boards_v1` (garantir inclusão), mais preferências seguras (`estudo_biblico_tts_prefs_v2`, `estudo_biblico_vs_nave_state_v1`, `estudo_biblico_pdf_reviewed_v1`, `gobible_cmp_bible_v1`, `gobible_pulpit_v1`, etc.) — **continuando a excluir chaves de API/segredos**.
     - Respeitar `restorePrefs: false` em `restoreSafePreferencesAndExegesisPayload` (não sobrescrever preferências quando desmarcado).
     - Remover `rows.length ? rows : readFallback()` (`L118`) para não ressuscitar cadernos apagados.
     - Abrir IndexedDB sem versão `1` hardcoded (`indexedDB.open(dbName)`) para não falhar com `VersionError`.
  2. **`GoogleDriveBackupPlugin.java:125-127, 245, 340, 363, 442, 459, 620-649, 874-909, 1057-1099` + `LibraryCatalogDb.java:50, 691, 757-790` (P1):**
     - Ao receber `invalid_grant` no refresh (`L897`), limpar `access_token`/`refresh_token`/`expires_at` em `SharedPreferences` e devolver mensagem amigável em pt-BR orientando reconectar (eliminando o estado "Conectado" zumbi); salvar novo `refresh_token` se o Google rotacionar; renovar token em HTTP 401 durante uploads longos.
     - Corrigir bypass de CSRF `state` (`L245`): `if (returnedState == null || !state.equals(returnedState))`.
     - Trocar `readFileBytes`/`downloadDriveFileBytes` (`L363, 459`) pelos métodos de streaming já existentes (`upsertDriveFileStream`/`downloadDriveFileToFile`) — elimina pico OOM no backup do DB de 24k livros.
     - Coordenar `replaceLocalLibraryDb()` passando por `LibraryCatalogDb.restoreLocalBackup()` com `ReadWriteLock` (`ReentrantReadWriteLock`) protegendo leituras e a troca do arquivo contra `SQLiteDatabaseCorruptException`.
  3. **`settings-reading-prio-tabs.js:600-710` (P2):** Passar mensagens de erro por `userErrorMessage()` e propor recarregar o app após qualquer restauração (notas/estudos/lousa/cadernos), não apenas quando `prefsCount > 0`.
- **Invariantes:** Nunca enviar chaves de API Gemini/Google Cloud no backup; backup anterior continua restaurável (retrocompatibilidade).
- **Validação:** `node --check`; teste unitário do payload de backup/restore com `restorePrefs: false` e lista vazia no IDB.

---

### ONDA 2 — Concorrência, Memória (24k/234/226/158), Android Nativo e Segurança

#### Lote `A9` — Controlador de Tarefas em 2.º Plano & Watchdogs de Lote Contínuo
- **Camadas:** `state/`, `adapters/`, `ui/`
- **Arquivos (5):** `www/js/ai/ai-background-controller.js`, `www/js/ui/tools-epub-pdf-queue.js`, `www/js/ui/tools-doc-translator.js`, `www/js/ai/library-pdf-ocr-audit-engine.js`, `www/js/ai/library-ai-engine.js`
- **Correções:**
  1. `ai-background-controller.js:842-844, 894-896`: em vez de matar silenciosamente `activeTask` quando outra tarefa inicia, bloquear/avisar com mensagem pt-BR indicando qual tarefa está rodando (ou exigir opção explícita `replaceActive: true`), e remover o listener `abort` de `externalSignal` em `waitIfPaused`.
  2. `tools-epub-pdf-queue.js:386-402, 430, 469` e `tools-doc-translator.js:1056-1133, 1120`: integrar ambos ao `ai-background-controller.js` (eliminando o sequestro de `controlListenerBound` na notificação Android e o `stopNativeBackgroundService()` derrubando outra tarefa; só desfixar `ws:tools` quando nenhuma ferramenta de `Tools` estiver ativa) + adicionar timeout por item em `epubConvertToPdf`.
  3. `library-pdf-ocr-audit-engine.js:1193, 1584, 1683, 1935, 2116, 2248` e `library-ai-engine.js:1301`: setar `running = true` (ou flag `starting = true`) **antes** do primeiro `await` (elimina lotes duplicados em duplo toque); envolver `runSeparatorForBook`, `runLocalCorrectionForBook` e `runReviewForBook` em watchdog por arquivo (ex.: 180s) que marca o arquivo com erro/pula e segue o lote contínuo (Contrato §4.7); normalizar caminho em `reviewedMap` (`L955`) usando `normalizePdfPathKey(book.path)`.
- **Invariantes:** Tarefas em 2.º plano continuam fixadas na aba até pausar/terminar; modo `Contínuo (todos)` e zero IA no OCR preservados.

#### Lote `A10a` — Android Nativo: Concorrência SQLite, Serviços e Pools
- **Camadas:** `native-android/`
- **Arquivos (5):** `PdfTextCacheDb.java`, `PreflightBackgroundService.java`, `AiBackgroundPlugin.java`, `SqlReadOnlyPool.java`, `LibraryReaderPlugin.java`
- **Correções:**
  1. `PdfTextCacheDb.java:33-51`: ativar `enableWriteAheadLogging()` em `onConfigure()` + `PRAGMA busy_timeout = 5000` (elimina `SQLITE_BUSY` entre Biblioteca e Auditoria em 2.º plano).
  2. `PreflightBackgroundService.java:61-94, 203-253`: proteger estado compartilhado e `wakeLock` com `synchronized (STATE_LOCK)` e tratar falha de `startForeground()` sem silenciar `RemoteServiceException`.
  3. `AiBackgroundPlugin.java:271-291, 305-309`: atualizar progresso e parar via referência sincronizada de `AiBackgroundService` (como já feito no `PreflightBackgroundService`) em vez de `ctx.startService()`, que lança `IllegalStateException` no Android 8+ com tela apagada.
  4. `SqlReadOnlyPool.java:124-160`: canonicalizar `dbPath` na chave do LRU e tirar `SQLiteDatabase.openDatabase()` / `safeClose()` de dentro de `synchronized (poolLock)` (evita travar todos os leitores durante I/O em cartão SD).
  5. `LibraryReaderPlugin.java:79-113, 137-164`: tornar `initExecutors()` `synchronized` e em `handleOnDestroy()` parar os executors com `shutdownNow()` + `awaitTermination(2s)` **antes** de fechar `engine`, `pdfOcrEngine`, `pdfGeoEngine`, `catalogDb` e `pdfTextCacheDb`.

#### Lote `A10b` — Android Nativo: Segurança, Vazamentos de FD/Bitmap e Erros Amigáveis
- **Camadas:** `native-android/`
- **Arquivos (5):** `AndroidManifest.xml`, `BibleCorePlugin.java`, `GoogleImagesCoverPickerDialog.java`, `PdfGeometryAndSpreadEngine.java`, `NativePdfAuditWorker.java`
- **Correções:**
  1. `AndroidManifest.xml:60`: alterar `android:allowBackup="false"` (impede extração de tokens/segredos de `SharedPreferences` via backup ADB/nuvem).
  2. `BibleCorePlugin.java:222, 1653-1752, 3093-3100, 3221-3313`: restringir `downloadAndInstallApk()` a hosts permitidos (`github.com`, `objects.githubusercontent.com`, `release-assets.githubusercontent.com`), corrigir `startsWith(dirPath + File.separator)` em `installDownloadedApk()` (L3310), rejeitar `"."`/`".."` em `writeVisibleTextDocument()`, e passar exceções por `userFacingReject`.
  3. `GoogleImagesCoverPickerDialog.java:133-189, 240-268`: decodificar com `inJustDecodeBounds` + `inSampleSize` (máx. 1200px) e limite de bytes; reciclar `bmp` no ramo `<30px`; fechar `HttpURLConnection` em `finally` mesmo em HTTP não-2xx; restringir `shouldOverrideUrlLoading` para não expor `EbCoverBridge` a domínios arbitrários.
  4. `PdfGeometryAndSpreadEngine.java:1147-1365, 1898-2056, 5707-5764`: garantir fechamento de `pfd` em `try/finally` se `new PdfRenderer(pfd)` falhar; garantir `bmp.recycle()` em `renderPageBitmap()` e `work.recycle()` em `ocrRegionBoxes()` em caso de exceção.
  5. `NativePdfAuditWorker.java:168-184, 262-297`: usar cancelamento cooperativo por flag antes de `interrupt()` (evita `ClosedByInterruptException` em `PdfTextCacheDb`/PDFBox) e usar mensagem amigável pt-BR sem concatenar `e.getMessage()` cru.

#### Lote `A11` — Caches LRU & Escala para 24.322 Livros (Anti-OOM na WebView)
- **Camadas:** `adapters/`, `ui/`
- **Arquivos (5):** `www/js/formats/ebapp.js`, `www/js/formats/media-cache.js`, `www/js/formats/mysword-commentary.js`, `www/js/ui/tools-file-explorer.js`, `www/js/ai/library-split-pdf-offline.js`
- **Correções:**
  1. `ebapp.js:73, 138-150`: aplicar LRU com teto de bytes/entradas em `dataCache` (ex.: máx. 40 entradas ou ~25 MB estimado, evictando chaves grandes de `partitura-NNN`), deduplicar `listAllModules()` *in-flight* e remover a 2.ª chamada redundante `listModules()`.
  2. `media-cache.js:9-11, 475-531`: aplicar teto LRU (ex.: máx. 80 URLs / ~20 MB) em `memoryUrlCache` revogando `blob:` quando despejado e limpar em `clearMediaIndexCache()`.
  3. `mysword-commentary.js:6-15`: aplicar teto LRU em `entriesCache`, `chapterSectionsCache`, `bookIntroCache`, `unindexedMapCache`, `passagePresenceCache`.
  4. `tools-file-explorer.js:40-41, 978-999, 2456-2468`: aplicar teto LRU (máx. 120 miniaturas) em `previewCache` e `.clear()` no `destroy()`.
  5. `library-split-pdf-offline.js:194, 1105-1122, 1680-1693`: migrar persistência do mapa de PDFs divididos de `localStorage` para IndexedDB (`gobible_split_pdf_map_v1`) e salvar apenas por lote/fim (nunca `JSON.stringify` a cada cluster dentro do loop).

#### Lote `A12` — Performance do Núcleo, TTS & Redução de Observers
- **Camadas:** `state/`, `ui/`
- **Arquivos (5):** `www/js/core/store.js`, `www/js/core/app.js`, `www/js/core/tts-service.js`, `www/js/core/logger.js`, `www/js/core/app-tabs-bridge.js`
- **Correções:**
  1. `store.js:339-468`: memoizar `getBibles()`, `getCommentaries()` e `getDictionaries()` por versão de estado (`modulesVer`/`overridesVer`/`sortVer`) e trocar `ordered.indexOf(kept)` (O(N²)) por `Map` O(1).
  2. `app.js:2611-2669, 2818-2834, 2901`:
     - Em `PREFS_CHANGED`, distinguir preferências puramente visuais/CSS (`theme`, `fontSize`, `fontFamily`, `lineSpacing`, `justifyText`, `readerMargin`, `verseGap`) de preferências estruturais — **não** re-renderizar Bíblia/Comentário/Dicionário via SQLite quando apenas CSS mudou!
     - Favoritar um módulo não deve emitir invalidação total dos 18 caches (`SOURCES_UPDATED`).
     - Em `app:tts-advance-chapter` (`L2818-2834`), aguardar evento real de conclusão do render do novo `(book, chapter)` (ex.: `data-rendered-chapter` no DOM ou promessa de `renderReader`) em vez de testar `.verse-item[data-verse]` do capítulo anterior.
     - Em `restoreInitialWorkspace()` (`L2901`), não renderizar Bíblia se `savedWs` vai abrir imediatamente um workspace docked cobrindo o leitor.
  3. `tts-service.js:97-119, 183, 436, 561, 795-885, 924-946`: limpar `sleepTimerInterval` e zerar timer em `stopTts()`; incrementar `playbackToken` **antes** do 1.º `await` em `startTtsReading`; chamar `emitChunkActive()` em `resumeTts()` e `seekTtsToChunk()`; revogar Blob URL adiado ao terminar `activeAudio`; sanear erros do TTS com `userErrorMessage()`.
  4. `logger.js:146-157, 471-522`: aplicar debounce (500ms) na escrita no `localStorage` e ler `getLogs()`/`getStats()` direto de `memoryLogs` em vez de `JSON.parse` repetido.
  5. `app-tabs-bridge.js:122-245, 481-522`: aplicar debounce via `requestAnimationFrame` no `MutationObserver` do `document.body` + guarda `initialized` contra listeners duplicados.

#### Lote `A13a` — Performance & Cancelamento no Estúdio Visual, Mapas, 158 Dicionários e 226 Comentários
- **Camadas:** `adapters/`, `ui/`
- **Arquivos (5):** `www/js/ui/comparison-version-picker.js`, `www/js/ui/map-travel-reach-view.js`, `www/js/ui/map-viewshed-view.js`, `www/js/formats/dictionary-lookup.js`, `www/js/formats/commentary-genealogy-service.js`
- **Correções:**
  1. `comparison-version-picker.js`: exportar `createVerseTextLoader({ getPath, onBatchReady })` que acumula pedidos num microtask/frame, lê em lote e dispara **1 único callback coalescido** (eliminando a tempestade de N `innerHTML = ...` nas 16 telas; aplicar de imediato em `map-travel-reach-view.js` e `map-viewshed-view.js`, e propagar nas demais telas nos lotes seguintes).
  2. `map-travel-reach-view.js:114-130`: cachear/memoizar o SVG da grade SRTM (~11.664 `<rect>`) por `(elevHash, bounds)` para não reconstruí-lo a cada texto de versículo!
  3. `map-viewshed-view.js:29, 88-94`: memoizar o resultado de `computeViewshed()` por `(origem, altura, raio)` fora do `render()` e corrigir normalização do preset `'socó'` (`L29`).
  4. `dictionary-lookup.js:647-668`: aceitar `signal` e limitar concorrência/curto-circuito em `lookupExactAcrossDictionaries` (usado por `visual-studio-hapax.js:220`).
  5. `commentary-genealogy-service.js:87-92, 149-183`: limpar `clearTimeout` no `withTimeout`, suportar `signal`/`isCancelled` no loop de comentários e priorizar módulos que realmente comentam o versículo.

#### Lote `A13b` — Corridas Assíncronas, Observers Vazados & Foco da Caixa 2
- **Camadas:** `state/`, `ui/`
- **Arquivos (5):** `www/js/core/auto-load-more.js`, `www/js/ui/map-viewer-modal.js`, `www/js/ui/events-timeline-modal.js`, `www/js/ui/dictionary-hub-search-view.js`, `www/js/ui/visual-studio-modal.js`
- **Correções:**
  1. `auto-load-more.js:158-174`: salvar `rafId` no ramo síncrono, tratar rejeição no `.finally()` com `.catch()` e exportar helper `createSentinelTracker()` (`track(cleanup)` + `clearAll()`).
  2. `map-viewer-modal.js:3680-3749`: adicionar `overlaySeq` em `loadOverlayEntry` (impede mapa lento anterior sobrescrever mapa novo) e sanear os 4 toasts de erro cru (`L1988, 2008, 3747, 3991`).
  3. `events-timeline-modal.js:575-596, 1628-1695`: adicionar `timelineReqSeq` em `ensureTimelineItemsLoadedForCurrentPeriod`, guardar callbacks de `setTimeout`/`rAF` com `destroyed` e paginar a lista de eventos com rolagem infinita em vez de renderizar 1.000 itens de uma vez.
  4. `dictionary-hub-search-view.js:101, 228-252, 360`: limpar `state.previews` ao iniciar nova busca, adicionar guarda `seq === runSeq` em `loadPreviews` e passar `{ rebuildDropdown: false }` em `syncTopControls`.
  5. `visual-studio-modal.js:620`: alterar o padrão de `syncTopControls(opts)` para `rebuildDropdown = false` quando o dropdown da Caixa 2 já estiver aberto (resolve de uma vez o bug de destruição de foco/teclado nas 23 telas!).

#### Lote `A14a` — Segurança XSS em `innerHTML`
- **Camadas:** `domain/`, `adapters/`, `ui/`
- **Arquivos (5):** `www/js/ui/dictionary-view.js`, `www/js/ui/word-editor/word-engine.js`, `www/js/ui/word-editor/word-io.js`, `www/js/ui/exegesis-notes-app.js`, `www/js/formats/map-service.js`
- **Correções:**
  1. Criar/reutilizar sanitizador HTML seguro por allowlist de tags/atributos (removendo `<script>`, `<svg>`, `<embed>`, `<iframe>`, qualquer atributo `on*` e URLs `javascript:`/`data:text/html`).
  2. Aplicar em `dictionary-view.js:469, 888` (dicionários internos), `word-engine.js:551-570` (`sanitizePastedHtml`), `word-io.js:345-350, 453` (importação `.html`) e `exegesis-notes-app.js:696` (HTML rico carregado do `localStorage`).
  3. Em `map-service.js:241-246` (`stripHtmlToPlainText`), remover `document.createElement('div'); tmp.innerHTML = spaced` (risco XSS `onerror` + violação de camada em `formats/`) e usar apenas o caminho puro de regex/entidades já existente (`L248-257`).

#### Lote `A14b` — Google Cloud Auth, Cloud TTS & Tradutor de Documentos
- **Camadas:** `adapters/`, `ui/`
- **Arquivos (4):** `www/js/ai/google-cloud-auth.js`, `www/js/ai/google-cloud-services.js`, `www/js/ai/cloud-tts-client.js`, `www/js/ui/tools-doc-translator.js`
- **Correções:**
  1. `google-cloud-auth.js:388-398, 423-476, 601, 627-631`: deduplicar trocas de token *in-flight* (promessa compartilhada); subtrair `60s` em `iat` (tolerância a *clock skew* evitando `invalid_grant`); só estacionar Pro no mês quando saldo restante for realmente `<= 0` (não por 1 estimativa isolada grande); corrigir limite `safeFree` de `books`/`youtube`; adicionar timeout em `fetch`.
  2. `google-cloud-services.js:125-135, 398-411`: adicionar retry 1× em HTTP 401 após limpar cache de token; alinhar contagem de unidades do Natural Language ao texto realmente enviado (`slice(0, 6000)`); adicionar timeout em `fetch`.
  3. `cloud-tts-client.js:457, 467-471, 493, 644, 669-671`: **remover efeito colateral** de `getCloudTtsStatusSnapshot()` (nunca pausar Pro ao apenas ler status!); adicionar retry 1× em HTTP 401; validar/fatiar limite de 5.000 bytes UTF-8; alinhar regra de créditos Pro com Conta de Serviço JSON.
  4. `tools-doc-translator.js:961-978`: quando o último modelo recebe 429/503 e dorme o backoff, **realmente tentar 1 nova chamada** em vez de sair do `for` e jogar fora o tempo esperado!

---

### ONDA 3 — Temas CSS, Harpa, Deuterocanônicos, Contratos e UX

#### Lote `A15a` — CSS Temas Escuro, Sépia, Midnight e OLED (`ajustes-fabio.css` + polaridade)
- **Camadas:** `css/`, `state/`
- **Arquivos (4):** `www/js/core/app.js` (ou `store.js` onde seta `data-theme`), `www/css/tokens.css`, `www/css/ajustes-fabio.css`, `www/css/editorial-theme.css`
- **Correções:**
  1. Setar atributo de polaridade `document.documentElement.dataset.themeMode = isDark ? 'dark' : isSepia ? 'sepia' : 'light'` sempre que `data-theme` mudar (cobrindo `dark`, `midnight`, `oled` como `dark`, e `sepia`, `parchment` como `sepia`) + definir `color-scheme: dark` para `midnight` e `oled` em `tokens.css`.
  2. Em `ajustes-fabio.css`: remover os blocos duplicados já sobrescritos internamente (`L267-278` sobrescrito por `L585-596`; `L302-310` por `L603-611`; `L1240`/`L1373`; `L327`/`L1787`) e adicionar equivalentes escuros/sépia (ou tokens semânticos) para as 12 pílulas `v-orig-pill`, os 9 botões de versículo e badges do Organizador OCR — acabando com os fundos pastel claros ofuscantes no Tema Escuro!

#### Lote `A15b` — CSS Vazamentos `!important` e Token Inexistente `var(--text)`
- **Camadas:** `css/`, `ui/`
- **Arquivos (5):** `www/css/editorial-overlays.css`, `www/css/ajustes-fabio.css`, `www/js/ui/map-travel-reach-view.js`, `www/js/ui/map-viewshed-view.js`, `www/js/ui/visual-studio-temple.js` *(mais `map-water-survival-view.js` e `visual-studio-house.js` na sequência imediata — ou trocar `var(--text)` nos 5 arquivos num micro-lote dedicado!)*
- **Correções:**
  1. `editorial-overlays.css:583-608`: trocar a lista negra frágil `#vs-body svg:not(...) text { font-size: 13.8px !important; }` por classe explícita nos SVGs que realmente precisam, e restringir `#vs-body article div { font-size: 14.5px !important; }` para não esmagar subtítulos/badges.
  2. `ajustes-fabio.css:240-246`: escopar o seletor global `select` e `input[type="search"]` para não vazar para o Editor de Texto / Ferramentas.
  3. Substituir todas as 12 ocorrências do token inexistente `var(--text)` por `var(--text-main)` em `map-travel-reach-view.js`, `map-viewshed-view.js`, `map-water-survival-view.js`, `visual-studio-house.js` e `visual-studio-temple.js` (restaurando legibilidade dos SVGs no Tema Escuro).

#### Lote `A16` — Harpa Cristã (Apenas Recursos Ativos: Letra, Cifras e Partitura)
- **Camadas:** `adapters/`, `ui/`
- **Arquivos (2):** `www/js/formats/harpa-service.js`, `www/js/ui/harpa-crista-view.js`
- **Correções (SEM reintroduzir criar/tocar música!):**
  1. `harpa-service.js:43-44, 155-232`: aplicar LRU (máx. 15 partituras) em `partituraCache` e `letraCache` + exportar `clearHarpaServiceCaches()` chamado ao tentar de novo; **remover `'Download'` da lista de varredura** (`L210`, regra definitiva do Fabio); reduzir as 6 chamadas `listModules(...)` (`L176-184`) para 1 chamada `listModules()`; cachear também o resultado negativo de `findHarpaCifrada` (com TTL ou `force = true` no botão "Procurar de novo").
  2. `harpa-crista-view.js:135, 272, 319-334, 388, 481-483, 580-644`:
     - Preservar `viewState.scrollTop` da lista ao abrir um hino (não zerar em `openHymn()`!) e carregar lotes suficientes até cobrir a posição salva ao voltar para "Todos os hinos".
     - Limpar `debounce` em `activeClose()` / `openHymn()` e checar `destroyed || mySeq !== seq`.
     - Otimizar zoom/pinça de imagem da Partitura e Cifra para usar transform acelerado sem reflow em cada `pointermove` e sem conflito de `pointercancel` na pinça (mantendo rolagem vertical com 1 dedo funcionando!).
     - Corrigir título fixo `"Módulo não instalado"` (`L272`) para erros genéricos, passar `err.message` por `userErrorMessage()` e remover frase estilo chat (`"me mande uma captura..."`).

#### Lote `A17a` — Deuterocanônicos Completos + Subáreas do Estudo
- **Camadas:** `domain/`, `state/`
- **Arquivos (3):** `www/js/core/canon.js`, `www/js/core/bible-refs.js`, `www/js/core/app.js`
- **Correções:**
  1. `canon.js:291-303`: permitir Daniel 13–14, Daniel 3:31–90, Ester 10:4–13 e Ester 11–16 quando em contexto/Bíblia católica (sem truncar em `clampReference` nem `getChapterMaxVerse`).
  2. `bible-refs.js:6-37, 451-466, 498-501, 598-602`: aceitar livros `67..81` em `parseNumericRef`, validar `getChapterMaxVerse` em `spaceMatch`, aceitar `Dn 3:31-90` quando presente e adicionar suporte aos temas `midnight` e `oled` no `BREF_CSS`.
  3. `app.js:255-265, 286-305, 325-338, 613, 2460`: trocar `SHORT_BOOK_ABBR` duplicado por `getBookAbbr()` de `canon.js`; atualizar `getExegesisActiveSubArea()` e `subNames` para cobrir todas as **22 aplicações do Estudo**; remover `"Leitura"` do subtítulo de Configurações (`L613`).

#### Lote `A17b` — Estudo, Catena e Dicionário (Corridas, Navegação e Busca Acentuada)
- **Camadas:** `ui/`
- **Arquivos (5):** `www/js/ui/exegesis-manuscript-reader-view.js`, `www/js/ui/exegesis-reading-history-view.js`, `www/js/ui/macula-verse-panel.js`, `www/js/ui/commentary-view.js`, `www/js/ui/dictionary-view.js`
- **Correções:**
  1. Implementar `navigateTo(book, chapter, verse)` em `exegesis-manuscript-reader-view.js` (com guarda `seq` em `loadCntr`) e `exegesis-reading-history-view.js` (salvando nota no versículo atual), e remover whitelist antiga em `exegesis-modal.js:1112` (no A18a ou junto).
  2. `macula-verse-panel.js:2100-2456, 3402-3461`: adicionar contador de sequência `bundleSeq` / `sourceSeq` para impedir que versículo lento anterior sobrescreva o atual.
  3. `commentary-view.js:101-127, 408-526`: definir `data-showing-pt="1"` no botão inicial da Catena quando já houver tradução em cache (elimina o 2.º clique e chamada duplicada), adicionar `seq` + `host.isConnected` em `mountCatenaSection` e limpar listener `keydown` em `openImageLightbox`.
  4. `dictionary-view.js:1884-1897`: aplicar normalização sem acento (mesma de `queryInternalEntry`) na busca do modal de termos internos.

#### Lote `A18a` — Contratos Visuais e Textos (Módulo Ausente, "MACULA", `.is-active`, Grupos Fechados)
- **Camadas:** `adapters/`, `ui/`
- **Arquivos (5):** `www/js/formats/ebapp.js`, `www/js/ui/visual-studio-sankey.js`, `www/js/ui/visual-studio-hapax.js`, `www/js/ui/exegesis-modal.js`, `www/js/ui/inbox-organizer-modal.js`
- **Correções:**
  1. `ebapp.js:295`: corrigir `"Falta o módulo de o módulo..."` (remover prefixo duplicado de `spec.rotulo` na exibição) e sanear erro cru em `L299`.
  2. Remover strings `"MACULA"` / `"macula_bible.db"` visíveis ao usuário nas mensagens de estado vazio (trocar por *"base do Texto Original"*, mantendo o nome do arquivo apenas dentro do detalhe técnico expansível "Como instalar ▾" sem gritar "MACULA" no título/rótulo — iniciar em `inbox-organizer-modal.js:950` e `visual-studio-hapax.js:324`, completando os demais com busca global em sublote se necessário).
  3. `visual-studio-sankey.js:249`: trocar `.on` por `.is-active`.
  4. `visual-studio-hapax.js:268`: remover `open` padrão do `<details class="ev-group">`.
  5. `exegesis-modal.js:1112-1116`: preservar a aplicação ativa ao navegar âncora bíblica em qualquer uma das 22 aplicações de passagem (sem resetar para `macula`).

#### Lote `A18b` — Sem ARC Fixa, Manual Atualizado, Foco de Busca e Saúde da Biblioteca
- **Camadas:** `state/`, `ui/`
- **Arquivos (5):** `www/js/ui/visual-studio-semantic.js`, `www/js/ui/visual-studio-fundacao.js`, `www/js/core/app-manual-content.js`, `www/js/ui/exegesis-study-editor.js`, `www/js/ui/library-health-view.js`
- **Correções:**
  1. `visual-studio-semantic.js:695-733` e `visual-studio-fundacao.js:176, 249, 862, 882`: substituir ARC hardcoded por `comparison-version-picker.js` (versão escolhível pelo usuário), fechar o 1.º grupo em `fundacao.js:882` e preservar scroll nos `innerHTML` de `fundacao.js`.
  2. `app-manual-content.js:37, 65, 69, 173-195, 413, 456`: remover referências à aba `Leitura` removida, às `4 Réplicas` removidas e à criação de música da Harpa; atualizar nome para **Go Bible**.
  3. `exegesis-study-editor.js:1116-1119` (e `verse-actions-menu.js:990` em seguida): ao digitar na busca, atualizar apenas a lista de resultados (nunca recriar o `<input>` ativo perdendo foco/teclado).
  4. `library-health-view.js:328-360, 445-448`: atualizar apenas o elemento de progresso durante a varredura de 24k livros (não destruir `#lib-health-cancel` 49 vezes) e adicionar fechamento por `Escape`.

---

### ONDA 4 — Organização Modular (Aplicando `arquitetura-modular` & `ARCHITECTURE.md`)

#### Lote `A19` — Quebrar os 8 Ciclos Circulares + Utilitário Compartilhado `html-utils.js`
- **Camadas:** `domain/`, `state/`, `ui/`
- **Arquivos (5 + registro):** `www/js/core/logger.js`, `www/js/core/html-utils.js` (novo), `www/js/ui/nav-modal.js`, `www/js/ui/reader-view.js`, `www/js/core/app.js`
- **Correções:**
  1. **`logger.js` (quebra 7 ciclos de uma vez!):** remover os 7 imports estáticos de `formats/*-service.js`; exportar `registerDiagnosticProvider(name, fn)` em `logger.js` e registrar os provedores a partir de `app.js` (ou dos próprios serviços no boot).
  2. **`nav-modal.js <-> reader-view.js` (8.º ciclo):** quebrar a dependência mútua usando `eventBus` ou extraindo o helper compartilhado.
  3. Criar `www/js/core/html-utils.js` (puro `domain/`): exportar `escapeHtml`, `stripHtmlToText`, `normalizeAsciiFold`, `formatBytes`, `isStrongCode` — passa a ser a fonte única para todas as telas novas e migradas (eliminando gradualmente as 121 cópias de `escapeHtml`).

#### Lote `A20` — Eliminar SQL Direto na UI & Registrar Adaptador de Comentários
- **Camadas:** `adapters/`, `ui/`
- **Arquivos (5):** `www/js/formats/internal-dictionary-service.js` (novo), `www/js/ui/dictionary-view.js`, `www/js/ui/exegesis-resource-insert-dialog.js`, `www/js/ui/nav-modal.js`, `www/js/formats/format-registry.js` *(+ `verse-actions-menu.js` no sublote seguinte)*
- **Correções:**
  1. Mover as 16 queries SQL diretas de `dictionary-view.js` e as 2 de `exegesis-resource-insert-dialog.js` para `www/js/formats/internal-dictionary-service.js`.
  2. Mover as 2 queries deuterocanônicas de `nav-modal.js:62,68` para serviço em `formats/` e registrar `myswordCommentaryAdapter` em `format-registry.js:29-31`.

#### Lote `A21` — Descontaminar `www/js/ai/` e `ebapp.js`
- **Camadas:** `adapters/`, `ui/`
- **Arquivos (5):** mover/reexportar `library-pdf-ocr-audit-engine.js`, `library-pdf-layout-classification.js`, `library-split-pdf-offline.js` de `www/js/ai/` → `www/js/formats/pdf/` (com *barrel* de transição se houver muitos importadores, limpando em seguida), mover `gemini-ui-renderer.js` → `www/js/ui/`, e extrair `mountEbAppGate` de `www/js/formats/ebapp.js` → `www/js/ui/ebapp-gate.js`.

#### Lote `A22` — Limpeza de Código Morto Confirmado (~3.200+ linhas)
- **Camadas:** `ui/`, `ai/`, `css/`
- **Arquivos (5+):**
  - Remover arquivos 100% órfãos (0 importadores ativos, verificados por grafo de imports): `www/js/ui/exegesis-workbench-view.js` (1.294L), `www/js/ui/exegesis-token-inspector.js` (747L), `www/js/ui/exegesis-replica-filter.js` (435L), `www/js/ai/macula-ai-translator.js`, e `www/js/ui/visual-studio-pseudepigrafos.js` (removido de propósito pelo Fabio).
  - Limpar os ~620L mortos de `exegesis-study-export.js`, `initSelectionLookupBar` (75L) de `dictionary-view.js:2197-2271` e o bloco CSS morto das réplicas em `www/css/exegesis.css:221-288`.
  - **NÃO apagar** os 4 arquivos de réplica preservados (`exegesis-bible-replica.js`, `exegesis-replica-readers.js`, `exegesis-replica-library.js`, `exegesis-catalog-view.js`) nem os motores da Harpa (`harpa-audio-engine.js`, `harpa-chord-engine.js`, `harpa-score-*.js`), salvo autorização explícita do Fabio.

#### Lote `A23` — Fatiar `store.js` e `app.js` + Lazy Loading de Workspaces (3 sublotes de 4 arquivos)
- **`A23a` (`store.js`, 4 arq.):** extrair `store-catalog.js`, `store-module-index.js` e `store-split-sync.js`, mantendo `store.js` (~280L) re-exportando a mesma API pública.
- **`A23b` (`app.js` parte 1, 4 arq.):** extrair `app-chrome.js`, `app-navigation.js` (com `navToken` e `try/finally`) e `app-sources-sync.js`.
- **`A23c` (`app.js` parte 2, 4 arq.):** extrair `app-workspaces.js` (migrando workspaces pesados — Estúdio Visual, Estudo, Biblioteca, Mapas, IA, Ferramentas, Harpa, Pessoas, Linha do Tempo — para `import()` dinâmico sob demanda!), `app-cross-links.js` e `app-shell-bindings.js`, deixando `app.js` como orquestrador limpo de ~250L.

#### Lote `A24` — Fatiar `visual-studio-modal.js` + Unificar Scroll (2 sublotes)
- **`A24a`:** criar `www/js/ui/visual-studio-registry.js` como fonte única das 50 abas (substituindo as 5 listas duplicadas e os 40 `if (activeHubTab === ...)`) e unificar o container de rolagem (`#vs-body` único, removendo `overflow-y:auto` inline de `.ev-wrap` para consertar memória de scroll e botão "Ir para o topo").
- **`A24b`:** extrair as 5 abas embutidas (`words`, `compare`, `xray`, `cooc`, `numq`) para plugins próprios seguindo o mesmo contrato `{ registerTopControls, syncTopControls, cleanup }`.

#### Lote `A25` — Fatiar os Demais Monólitos (1 sublote de 3–5 arquivos por monólito)
Executar somente após `A24`, um monólito por vez:
- **`A25a`:** `macula-verse-panel.js` (4.250L) → `macula-panel-styles.js`, `macula-panel-config.js`, `macula-panel-tree.js`, `macula-panel-translation-drawer.js`, `macula-panel-sections.js`.
- **`A25b`:** `macula-service.js` (2.763L) → `macula-db-client.js`, `macula-edition-diff.js`, `macula-enrichment.js`, `macula-analytics.js`.
- **`A25c`:** `map-viewer-modal.js` (3.995L) + `map-place-card.js` (2.061L) → `map-engine-controller.js`, `map-pins-layer.js`, `map-streetview-controller.js`, `map-drawers-view.js`, `formats/map-place-pt-helpers.js`.
- **`A25d`:** `library-modal.js` (3.129L) → `library-book-actions-dialog.js`, `library-nav-dropdown.js`, `library-filter-popover.js`, `library-shelf-renderer.js`.
- **`A25e`:** `people-tree-modal.js` (2.767L) → `people-formatters.js`, `people-family-view.js`, `people-groups-view.js`, `people-search-view.js` (com rolagem infinita em vez de corte fixo de 90), `people-timeline-view.js`.
- **`A25f`:** `tools-file-explorer.js` (2.472L) + `tools-doc-translator.js` (2.071L) → extrair `ai/doc-translator-engine.js`, estilos e operações/previews.
- **`A25g`:** `library-pdf-ocr-audit-engine.js` (2.509L) → `pdf-audit-state-store.js`, `pdf-audit-native-sync.js`, `pdf-audit-scan-runner.js`, `pdf-local-correction-runner.js`, `pdf-corrected-reviewer-runner.js`.

---

### ONDA 5 — CI/Build, Scripts e Higiene da Documentação

#### Lote `A26` — Hardening do GitHub Actions & `.gitignore`
- **Camadas:** `ci/`, `build/`
- **Arquivos (3):** `.github/workflows/build-android-apk.yml`, `package.json`, `.gitignore`
- **Correções:**
  1. Adicionar gatilho `pull_request` em `build-android-apk.yml`.
  2. Adicionar passo de validação automática de **imports ESM quebrados**, JSONs válidos e `python3 -m py_compile` nos scripts Python (além do `node --check` já existente).
  3. Trocar `npm install` por `npm ci` com `cache: 'npm'` e adotar `gradle/actions/setup-gradle@v4`.
  4. **Falhar o job (`exit 1`)** se o secret do keystore de assinatura estiver ausente antes de publicar Release (evita publicar APK com assinatura incompatível com o tablet do Fabio); adicionar verificação explícita se a injeção de `abiFilters` no `build.gradle` teve sucesso.
  5. Adicionar ao `.gitignore` os 28 binários gerados automaticamente pelo `postinstall` (`prepare-go-bible-assets.mjs`) para não sujar `git status`.

#### Lote `A27` — Higiene de `scripts/` e Compactação Segura dos Docs Mestres
- **Camadas:** `scripts/`, `docs/`
- **Arquivos (4):** `scripts/build_stepbible_data.py`, `docs/estado-atual.md`, `docs/historico-conversa-ias-2026-12.md` (novo arquivo de arquivo morto), `ARCHITECTURE.md`
- **Correções:**
  1. Corrigir `SyntaxWarning: invalid escape sequence` em `scripts/build_stepbible_data.py:11` (`r"""`).
  2. Arquivar as entradas já concluídas/antigas da seção *Registro da conversa* de `docs/estado-atual.md` (hoje com `234 KB`) para `docs/historico-conversa-ias-2026-12.md`, mantendo em `docs/estado-atual.md` o retrato vigente + últimas entradas ativas + link para o arquivo histórico (reduz drasticamente o risco de truncamento de contexto das duas IAs, sem apagar uma linha do histórico!).
  3. Atualizar `ARCHITECTURE.md` conforme cada lote da Onda 4 for sendo concluído.

---

## 5. Continuação Obrigatória Após o `A27` — Plano de Frontend, Design Tokens & Acessibilidade (`UX-1` → `UX-6`)

Somente **depois de concluir toda a fila `A1` → `A27` acima**, siga automaticamente para **[`docs/plano-frontend-ux-tokens.md`](plano-frontend-ux-tokens.md)** (**Lotes `UX-1` a `UX-6`**, 8 commits curtos de 4–5 arquivos cada), que traz:
- Fundação enxuta de tokens (`--space-1..5`, `--border-strong`, `--focus-ring`, piso `--fs-1: 12px`) e regra global `:focus-visible`;
- Correção cirúrgica dos 3 defeitos de contraste medidos ao vivo no navegador (lupa do botão `"Pesquisar"` e `.ui-ic` em botões primários; Nuvem de Palavras em `midnight`/`oled`; badge `*` de nota de rodapé no escuro);
- Piso `12px`, `:focus-visible` e suporte completo a `midnight`/`oled`/`sepia` nas folhas restantes;
- Propagação de `createVerseTextLoader` + `createSentinelTracker` nas 15 telas restantes (`UX-5a`/`UX-5b`/`UX-5c`);
- Polimento final de foco, XSS remanescente (`dictionary-hub-search-view` e `exegesis-resource-insert-dialog`), loading de Personagens e gesto/WakeLock do Modo Púlpito (`UX-6`).

