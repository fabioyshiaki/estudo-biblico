# Go Bible — Plano Mestre Fase 2 (19 Novas Aplicações e Funcionalidades: Lotes 9 a 14)

> **Elaborado por:** Antigravity (Arquiteta / Cérebro do Projeto) em **19/12/2026**
> **Executor:** Zé (Muse) — **terminar primeiro a fila atual de `docs/plano-24-ferramentas.md` (Lotes 1 a 8) e, logo em seguida, executar esta fila (Lotes 9 a 14), sempre 1 item por vez.**
> **Referências obrigatórias:** [`AGENTS.md`](../AGENTS.md), [`docs/estado-atual.md`](estado-atual.md) e [`docs/plano-24-ferramentas.md`](plano-24-ferramentas.md).

---

## 1. Regras de Execução (para o Zé executar sem ambiguidade)

1. **Ordem rígida de execução:**
   - **Passo A:** conclua primeiro o item em andamento e os lotes pendentes da Fase 1 (`docs/plano-24-ferramentas.md`, Lotes 1 a 8).
   - **Passo B:** ao encerrar a Fase 1 (ou caso algum item dela aguarde decisão do Fabio, pule apenas o bloqueado), inicie automaticamente o **Lote 9** abaixo e siga item por item até o **Lote 14**.
2. **1 item = 1 commit funcional na `main`:**
   - Todos os 19 itens desta Fase 2 operam **100% offline com dados e módulos que já existem no tablet** (zero módulo `.ebapp` novo obrigatório e zero gasto de IA).
   - Em todo item: reutilizar `www/js/ui/comparison-version-picker.js` (nunca ARC fixa) e `www/js/ui/evidence-ui.js` (selos `Fato`/`Inferência`/`Modelo`, grupos `<details>` nascendo fechados, estados carregando/vazio/erro copiável, rodapé de fonte/licença, pílula de referência sem popup).
   - Validar com `node --check`, registrar novas telas no pré-voo (`www/js/core/preflight.js`), marcar `[x]` + hash na tabela abaixo e registrar o resumo na seção *Registro da conversa* de `docs/estado-atual.md`.
3. **Aparência padronizada (obrigatória em todas):**
   - Padrão visual **Festas** + **Fundação** (`ev-card`, `ev-group`, `ev-chip.is-active`, `ev-badge`, `ev-ref-pill`), cores exclusivamente de `www/css/tokens.css`, funcionamento perfeito nos 3 temas (Claro, Sépia, Escuro), retrato e paisagem (Legion Y700), e compatibilidade total com a **Tela Dividida** (`--eb-panel-w`, `--eb-panel-h`, regra do painel sem popup).
   - Rolagem infinita (`www/js/core/auto-load-more.js`) com marcador honesto `"Fim da lista"` — nunca botão "Mostrar mais".
   - Ícones somente via `renderUiIcon` (`www/js/ui/ui-icons.js`) — nunca emoji como ícone.
4. **Proibições absolutas:** não mexer em Falantes, NuBerea, ponto 7, não alterar arquivos originais de módulos/PDFs (sempre read-only), não criar popups das 4 áreas, não duplicar controles abaixo da barra superior de 2 caixas.

---

## 2. Fila Geral da Fase 2 (Checklist Lotes 9 a 14)

| Ordem | Lote | Código | Aplicação / Funcionalidade | Casa (Onde abre) | Reaproveita | Status | Commit |
|---:|---|---|---|---|---|---|---|
| 1 | **Lote 9** | `N27` | **Cadeado de Sincronização na Tela Dividida** | Divisor da Tela Dividida (`global-split-screen.js`) | `global-split-screen.js`, `store.js` | `[x]` | `57b6b71` |
| 2 | **Lote 9** | `N29` | **Audiolivro Contínuo + Temporizador de Sono + Destaque** | Player TTS (`tts-player-bar.js`) + Bíblia + Biblioteca | `tts-service.js`, `cloud-tts-client.js` | `[x]` | `dc6dfdf` |
| 3 | **Lote 9** | `N28` | **Lousa Livre para Caneta Stylus** | Exegese → `Lousa Caneta` (+ botão inserir no Estudo) | `exegesis-markup-engine.js`, IndexedDB | `[x]` | `7a6ec80` |
| 4 | **Lote 10** | `N2` | **Hapax e Vocabulário Exclusivo** | Estúdio Visual → `Hapax e Exclusivos` | `macula_bible.db`, `LXXMorfologia`, LSJ | `[x]` | `57c75de` |
| 5 | **Lote 10** | `N3` | **Raízes e Jogos de Palavras (*Paronomásia*)** | Exegese → `Raízes e Jogos` | `macula_bible.db` + motor de N2 | `[x]` | `362cbdf` |
| 6 | **Lote 10** | `N5` | **Tempos Verbais e Aspecto** | Exegese → `Tempos e Aspecto` | `macula_bible.db` (morfologia) | `[x]` | `236681b` |
| 7 | **Lote 10** | `N1` | **Hebraico × Septuaginta × NT** | Exegese → `AT × LXX × NT` (+ ⋮ do versículo) | `macula_bible.db`, `LXXMorfologia`, Xrefs | `[x]` | `5bbcd90` |
| 8 | **Lote 10** | `N6` | **Alusões e Ecos Lexicais** | Estúdio Visual → `Ecos Lexicais` (+ ⋮ do versículo) | `macula_bible.db`, `LXXMorfologia` | `[x]` | `5b7c3e2` |
| 9 | **Lote 11** | `N7` | **Radar de Divergência entre Bíblias** | Estúdio Visual → `Radar de Divergência` | 234 Bíblias + `comparison-version-picker` | `[x]` | `6eb874c` |
| 10 | **Lote 11** | `N10` | **Consistência do Tradutor** | Exegese → `Perfil da Tradução` | `macula_bible.db` + motor de N7 | `[x]` | `8f327f8` |
| 11 | **Lote 11** | `N8` | **Comentários Lado a Lado** | Estúdio Visual → `Comentários Paralelos` (+ ⋮ Comentários) | 226 Comentários (`mysword-commentary.js`) | `[x]` | `6f7dee3` |
| 12 | **Lote 11** | `N9` | **Busca Unificada nos Dicionários** | Estúdio Visual → `Todos os Dicionários` (+ barra Dicionário) | 158 Dicionários (`dictionary-lookup.js`) | `[x]` | `c631918` |
| 13 | **Lote 12** | `N11` | **Dossiê Automático de Passagem** | Exegese → `Dossiê da Passagem` (+ ⋮ do versículo) | Bíblia, Xrefs, Notas, Catena, Biblioteca | `[x]` | `a405383` |
| 14 | **Lote 12** | `N20` | **Mapa de Calor dos Meus Estudos** | Estúdio Visual → `Mapa dos Meus Estudos` | Notas, Marcações, Estudos, Lousa | `[x]` | `a1e89a1` |
| 15 | **Lote 12** | `N19` | **Planos de Leitura Flexíveis** | Estúdio Visual → `Planos de Leitura` (+ ⋮ Bíblia) | Bíblia, `EventosTheographic`, TTS | `[x]` | `da9f381` |
| 16 | **Lote 13** | `N24` | **Pessoas e Lugares (Onde Passaram)** | Mapas + Pessoas + Estúdio Visual → `Pessoas e Lugares` | `PessoasTheographic`, `Eventos`, `Geografia` | `[x]` | `a752766` |
| 17 | **Lote 13** | `N21` | **Cronologia Paralela (Reis × Profetas × Impérios)** | Estúdio Visual → `Cronologia Paralela` | `EventosTheographic`, `Pessoas`, `Introducoes` | `[x]` | `990662d` |
| 18 | **Lote 13** | `N25` | **Realia do Capítulo (Plantas, Animais e Objetos)** | Estúdio Visual → `Realia do Capítulo` (+ ⋮ versículo) | `UBSOpenLicense`, `MoedasFotosMuseus`, Macula | `[x]` | `baa82a7` |
| 19 | **Lote 14** | `N30` | **Saúde da Biblioteca e Duplicatas Inteligentes** | Biblioteca (menu ⋮ → `Saúde da Biblioteca`) | `library-service.js`, `library-duplicates-dialog.js` | `[x]` | `b6b9f68` |

---

## 3. Especificação Técnica Completa — Item a Item

---

### LOTE 9 — Produtividade no Tablet (Tela Dividida, Áudio e Caneta)

#### N27 — Cadeado de Sincronização na Tela Dividida
- **Objetivo:** Permitir travar/destravar a passagem (livro, capítulo, versículo) entre os dois lados da Tela Dividida global.
- **Arquivos a editar:** `www/js/ui/global-split-screen.js`, `www/js/core/app.js`, `www/css/ajustes-fabio.css` (apenas estilo discreto do botão ativo no divisor).
- **Lógica completa:**
  1. **Persistência:** chave `estudo_biblico_split_sync_lock_v1` (`'1'` ou `'0'`, padrão `'0'` — desligado até o Fabio ligar).
  2. **UI no divisor (`ensureDivider()` em `global-split-screen.js`):**
     - Inserir botão `<button type="button" class="eb-split-divider-btn" data-eb-split-sync aria-pressed="false" title="Sincronizar passagem entre os dois lados">` usando SVG monocromático de cadeado aberto/fechado (nunca emoji). Quando ativo, aplicar classe `.is-active` (cor `--accent` com fundo `--accent-soft`).
     - Incluir `syncLocked: Boolean(syncLocked)` no `publishSplitState()` (`eb-split-state` + `STATE_KEY`) para ambos os lados saberem instantaneamente se o cadeado está ligado.
  3. **Protocolo `postMessage` anti-loop infinito:**
     - Exportar `isSplitSyncLocked()`, `setSplitSyncLocked(next)` e `broadcastSplitPassage({ book, chapter, verse })`.
     - Quando um lado muda de passagem no `store.js` (escutando `EVENTS.NAVIGATION_CHANGED` / `store.subscribe` em `app.js`): se `isSplitSyncLocked()` for `true` e a mudança **não** veio de um `eb-split-sync-passage` recebido nos últimos `350ms` (flag `suppressNextSyncUntil`), envia `{ type: 'eb-split-sync-passage', book, chapter, verse, ts: Date.now() }` para o outro lado (`window.parent` ou `frameEl.contentWindow`).
     - Ao receber `eb-split-sync-passage`: marca `suppressNextSyncUntil = Date.now() + 400`, e despacha `window.dispatchEvent(new CustomEvent('app:split-sync-passage', { detail: { book, chapter, verse } }))`.
     - Em `app.js`, o listener de `app:split-sync-passage` atualiza a passagem na tela ativa **sem trocar de aplicação**: se estiver na Bíblia, Comentário, Exegese, Estúdio Visual ou Mapas (quando no modo versículo/capítulo), navega suavemente para `(book, chapter, verse)` sem disparar novo broadcast.
- **Critério de aceite:** Ligar o cadeado com Bíblia à esquerda e Comentário (ou Exegese) à direita; mudar de capítulo na Bíblia atualiza o outro lado em < 200ms sem loop; desligar o cadeado devolve navegação independente; rotacionar o tablet preserva o estado do cadeado.

#### N29 — Audiolivro Contínuo na Bíblia e Biblioteca (Auto-Avançar + Sono + Destaque)
- **Objetivo:** Transformar o player de voz atual (`Google Cloud TTS` + fallback `Android Local`) num reprodutor contínuo confortável para ouvir capítulos seguidos ou livros da Biblioteca.
- **Arquivos a editar:** `www/js/core/tts-service.js`, `www/js/ui/tts-player-bar.js`, `www/js/core/app.js`, `www/js/ui/library-reader-view.js`.
- **Lógica completa:**
  1. **Preferências salvas (`estudo_biblico_tts_prefs_v2` em `tts-service.js`):**
     - Adicionar `autoAdvance: true` (booleano) e estado de sessão `sleepTimerMode: 'off' | '15' | '30' | '45' | '60' | 'end_of_unit'` + `sleepTimerEndsAt: 0`.
  2. **Destaque sincronizado do trecho lido:**
     - Em `startTtsReading({ text, title, chunkAnchors = [], onQueueFinished = null })`: aceitar array opcional `chunkAnchors` (ex.: número do versículo `verse` ou índice de parágrafo correspondente a cada trecho) e callback `onQueueFinished`.
     - Quando o trecho atual muda, emitir evento `window.dispatchEvent(new CustomEvent('app:tts-chunk-active', { detail: { index, total, text, anchor } }))`.
     - Na Bíblia (`app.js`): se `anchor.verse` existir, aplicar classe `.is-tts-reading` (borda esquerda discreta `--accent` + fundo `--accent-soft`) no `.verse-item[data-verse="..."]` e chamar `scrollIntoView({ behavior: 'smooth', block: 'center' })` somente se o versículo estiver fora da área visível. Remover `.is-tts-reading` ao pausar/parar.
  3. **Auto-avançar capítulo/página:**
     - Em `advanceChunkAfterDone()` de `tts-service.js`, ao concluir o último trecho:
       - Se `sleepTimerMode === 'end_of_unit'`, parar normalmente e mostrar toast `"Temporizador de sono concluído (fim do capítulo)."`.
       - Senão, se `prefs.autoAdvance` for `true` e `onQueueFinished` estiver definido, chamar `onQueueFinished({ title, currentContext })`.
       - Em `app.js` (Bíblia): `onQueueFinished` avança para o próximo capítulo (ou 1.º capítulo do próximo livro, parando em Ap 22), aguarda a renderização e inicia `startTtsReading` automaticamente (respeitando rigorosamente a trava de créditos do `cloud-tts-client.js`).
       - Em `library-reader-view.js` (PDF/EPUB): `onQueueFinished` avança para a próxima página/capítulo do livro e continua a leitura.
  4. **Temporizador de sono (Timer):**
     - Em `tts-service.js`: exportar `setTtsSleepTimer(mode)` (`'off' | '15' | '30' | '45' | '60' | 'end_of_unit'`). Um `setInterval` de 1s verifica `Date.now() >= sleepTimerEndsAt` → chama `pauseTts()`, limpa o timer e emite toast `"Leitura pausada pelo temporizador de sono."`.
     - Em `tts-player-bar.js`: adicionar na gaveta de controles (sem poluir o mini-player) linha compacta com toggle **`Avançar capítulo/página automaticamente`** e pílulas `.is-active` para **`Sono: Desl. | 15m | 30m | 45m | 60m | Fim do cap.`**, exibindo contagem regressiva discreta no subtítulo do player quando ativo.
- **Critério de aceite:** Ler Gênesis 1 até o último versículo avança sozinho para Gênesis 2; versículo em leitura fica destacado e centralizado; temporizador "Fim do cap." para exatamente ao final do capítulo; se os créditos Pro do Cloud TTS acabarem no meio, alterna sozinho para o Android Local sem parar o audiolivro.

#### N28 — Lousa Livre para Caneta Stylus (Diagramação à Mão)
- **Objetivo:** Caderno vetorial dedicado à caneta stylus do Legion Y700 para esboçar quiasmos, diagramas de fluxo e anotações manuscritas vinculadas a versículos/capítulos e inseríveis no Editor de Estudo.
- **Arquivos a criar:**
  1. `www/js/formats/stylus-canvas-store.js`:
     - Banco IndexedDB próprio `gobible_stylus_boards_v1` (store `boards`, índice `byUpdatedAt`, `byRef`).
     - Registro de cada prancha: `{ id, title, refKey ('45:8:1' ou ''), refLabel, background ('blank'|'grid'|'dots'|'lines'), width, height, strokes: [{ id, color, width, tool ('pen'|'highlighter'), points: [[x,y,p], ...] }], createdAt, updatedAt }`.
     - Funções: `listStylusBoards()`, `getStylusBoard(id)`, `saveStylusBoard(board)`, `deleteStylusBoard(id)`, `exportBoardToPngDataUrl(board, themeBg)` e `exportBoardToSvgString(board)`.
     - **Backup:** registrar no serviço de backup consolidado (`Dados & Offline`) para incluir pranchas no backup/restauração.
  2. `www/js/ui/exegesis-stylus-canvas.js`:
     - **Onde abre:** Nova aplicação individual na **Exegese** → `"Lousa Caneta"` (menu da 1.ª caixa em `exegesis-modal.js`, compartilhando versículo/capítulo ativo) + botão `"Inserir da Lousa"` no editor de Estudo (`exegesis-study-editor.js`).
     - **Aparência e interação otimizada para Y700:**
       - `<canvas>` em alta resolução (`devicePixelRatio`), `touch-action: none`, **rejeição de palma** (quando `ev.pointerType === 'pen'`, ignora toques de dedo acidentais por 600ms ou ativa modo "Só caneta" com pílula `.is-active`; com dedo em modo livre, permite pan/zoom de 2 dedos).
       - Controles limpos na barra da tela (sem caixa dentro de caixa): **Caneta**, **Marca-texto**, **Borracha por traço** (toca no traço e remove), **Desfazer / Refazer** (pilha de 40 passos), 5 cores sóbrias (preto/tinta do tema, azul, verde, âmbar, vermelho), espessura (`Fina / Média / Grossa`), fundo (`Liso / Grade / Pontilhado / Pautado`), botão **Vincular passagem** e botão **Inserir no Estudo** (converte para PNG limpo e insere no Estudo aberto ou cria novo Estudo).
       - Lista de pranchas salvas em gaveta recolhível (nasce fechada), com exclusão + **Desfazer** por 5s.
- **Critério de aceite:** Desenhar com caneta sem rolar a página; desfazer/refazer funciona; trocar tema adapta a cor da tinta padrão; salvar, fechar e reabrir restaura exatamente os traços; "Inserir no Estudo" coloca a imagem do diagrama no Estudo.

---

### LOTE 10 — Exegese e Línguas Originais (100% Offline sobre Bancos Existentes)

#### N2 — Hapax e Vocabulário Exclusivo
- **Onde abre:** Nova aba individual no **Estúdio Visual** → `"Hapax e Exclusivos"` (registrar em `visual-studio-topbar.js`, `visual-studio-modal.js`, `preflight.js`).
- **Motor a criar:** `www/js/formats/original-lexicon-analytics.js` (compartilhado por N2 e N3):
  - Consulta somente leitura `macula_bible.db` via `nativeBridge` (mesmo padrão de `syntax-pattern-service.js`):
    - **Query 1 (Frequência global no testamento/Bíblia):** `SELECT lemma, strong, COUNT(*) AS total_cnt, COUNT(DISTINCT book) AS book_cnt FROM tokens WHERE edition = ? GROUP BY lemma, strong` (com cache em memória por sessão — roda em < 150ms uma única vez!).
    - **Modo 1 (`Hapax absoluto`):** `total_cnt = 1` em toda a Bíblia (ou no testamento).
    - **Modo 2 (`Exclusivo do livro`):** `book_cnt = 1` e `book = targetBook`.
    - **Modo 3 (`Exclusivo do autor`):** todas as ocorrências do lema pertencem ao conjunto de livros do autor (Paulo `45–57`, Lucas `42,44`, João `43,62,63,64,66`, Pedro `60,61`, Moisés `1–5`).
  - Enriquece cada palavra tocada sob demanda com: ocorrência na `LXXMorfologia` (se houver) e verbete no LSJ / Dicionários instalados via `lookupExactAcrossDictionaries`.
- **Tela a criar:** `www/js/ui/visual-studio-hapax.js`
  - Controles: Escopo (`Capítulo`, `Livro`, `Autor`), Filtro em pílulas `.is-active` (`Hapax (1x)`, `Só neste livro`, `Só neste autor`), versão de comparação (`comparison-version-picker.js`).
  - Resumo numérico solto (sem caixinhas): `X hapax • Y exclusivos do livro`.
  - Lista de cartões `.ev-card` com rolagem infinita (`auto-load-more.js`): palavra original (com fonte grega/hebraica), transliteração, Strong, morfologia, glosa, referência clicável (`renderPassagePill`), texto na versão escolhida com destaque e botão `"Ver na LXX / LSJ"` (expande `<details>` fechado).
  - Selos: `Fato` (contagem de ocorrências no banco `macula_bible.db`), `Inferência` (atribuição de autoria no filtro por autor — declarar explicitamente).
- **Critério de aceite:** Em `2Pe 1` ou `Rm 1`, lista os hapax reais do capítulo com contagem exata `1x`, abre o versículo pela regra do painel e consulta LSJ sem popup.

#### N3 — Raízes e Jogos de Palavras (*Paronomásia*)
- **Onde abre:** Nova aplicação individual na **Exegese** → `"Raízes e Jogos"` (menu da 1.ª caixa em `exegesis-modal.js`, compartilhando livro/capítulo/versículo ativo).
- **Motor:** Adicionar em `www/js/formats/original-lexicon-analytics.js` a função `analyzeChapterWordplay(book, chapter)`:
  - Carrega todos os tokens do capítulo de `macula_bible.db`.
  - **Camada 1 — Famílias de raiz/lema (`Fato`):** agrupa tokens que compartilham mesmo lema ou mesma raiz consonantal hebraica (extraída das 3 consoantes base de `normalized` sem niqqud/prefixos) ou mesmo radical grego (prefixo + tronco comum ≥ 4 letras, ex.: *charis / charisma / charizomai / eucharistia*; *pistis / pisteuo / pistos / apistos*). Ignora palavras funcionais (artigos, preposições, conjunções, pronomes).
  - **Camada 2 — Ecos sonoros / *Paronomásia* (`Modelo`):** calcula distância fonética (Levenshtein normalizada sobre `translit` simplificado) entre palavras de lemas **diferentes** no mesmo versículo ou versículos vizinhos (`Δv ≤ 1`), sinalizando pares com alta semelhança sonora (ex.: `Jr 1:11-12` *shaqed* / *shoqed*, `Am 8:1-2` *qayits* / *qets*, `Is 5:7` *mishpat* / *mispach*, *tsedaqah* / *tse'aqah*, `Fp 3:2-3` *katatome* / *peritome*).
- **Tela a criar:** `www/js/ui/exegesis-wordplay-view.js`
  - Topo: capítulo atual, seletor de versão de comparação, pílulas `.is-active` (`Todas`, `Mesma raiz`, `Eco sonoro`).
  - Grupos recolhíveis (nascendo fechados) por família de raiz ou par sonoro, mostrando contagem e versículos; abrir exibe as palavras originais + transliteração lado a lado com o texto da versão escolhida (mostrando onde o jogo de palavras se perdeu na tradução).
  - Selos: `Fato` (lemas/formas no texto), `Modelo` (agrupamento por semelhança sonora/radical), `Inferência` (efeito retórico intencional).
- **Critério de aceite:** Em `Is 5` (v. 7) e `Fp 3` (vv. 2–3) detecta os jogos de palavras reais com transliteração e texto na versão escolhida.

#### N5 — Tempos Verbais e Aspecto na Narrativa
- **Onde abre:** Nova aplicação individual na **Exegese** → `"Tempos e Aspecto"` (menu da 1.ª caixa em `exegesis-modal.js`).
- **Motor a criar:** `www/js/formats/verbal-aspect-service.js`
  - Lê os tokens da perícope/capítulo no `macula_bible.db` filtrando verbos (`pos` verbal).
  - Classifica em categorias nomeadas com **no máximo 5 cores distintas semânticas** (funcionando nos 3 temas):
    - **NT (Grego):** `Aoristo (linha narrativa)` · `Imperfeito (pano de fundo)` · `Presente (processo/destaque)` · `Perfeito/Mais-que-perfeito (estado)` · `Imperativo/Subjuntivo (ordem/exortação)` · `Futuro`.
    - **AT (Hebraico):** `Wayyiqtol / Perfeito (narrativa)` · `Imperfeito / Yiqtol (incompleto/modal)` · `Particípio (contínuo/estado)` · `Imperativo / Jussivo / Coortativo (ordem)` · `Infinitivo`.
  - Calcula o perfil estatístico do trecho (barra proporcional + lista de verbos por categoria) e marca os **pontos de ruptura** (onde a narrativa muda abruptamente para imperativo ou estado).
- **Tela a criar:** `www/js/ui/exegesis-verbal-aspect-view.js`
  - Topo: perícope ou capítulo inteiro + versão de comparação + pílulas `.is-active` para ligar/desligar o destaque de cada categoria verbal (cor nunca é o único sinal — cada verbo traz abreviação discreta como `[AOR]`, `[IMP]`, `[PERF]`).
  - Corpo: texto interlinear compacto dos versículos com verbos destacados + resumo de transições (`Ex.: Rm 12:1 muda de indicativo para imperativo`).
  - Tocar num verbo abre ficha limpa (forma, lema, morfologia completa em pt-BR via `macula-pt-labels.js`, tradução e atalho para `Texto Original`).
  - Selos: `Fato` (morfologia verbal do banco), `Inferência` (papel discursivo de plano principal × pano de fundo).
- **Critério de aceite:** Em `Mc 1:14-20` ou `Rm 12:1-21`, colore e rotula corretamente aoristos, presentes, perfeitos e imperativos; funciona no AT (`Gn 1`) e no NT.

#### N1 — Comparador AT Hebraico × Septuaginta (LXX) × Citação no NT
- **Onde abre:** Nova aplicação individual na **Exegese** → `"AT × LXX × NT"` (menu da 1.ª caixa em `exegesis-modal.js`) + atalho no menu `⋮` do versículo (`verse-actions-menu.js`, quando o versículo tiver referência cruzada entre Testamentos).
- **Motor a criar:** `www/js/formats/ot-lxx-nt-service.js`
  - Dado um versículo do NT (ou do AT), consulta `getXrefsForVerse` (`xref-service.js`) e filtra pares **NT ↔ AT** (ex.: `Hb 10:5 ↔ Sl 40:6`, `Mt 1:23 ↔ Is 7:14`, `At 15:16-17 ↔ Am 9:11-12`).
  - Para cada par:
    1. Busca o **Hebraico** do versículo do AT em `macula_bible.db` (`getMaculaVerseBundle`);
    2. Busca a **Septuaginta (LXX)** do versículo do AT em `LXXMorfologia` (`lxxVersiculo`);
    3. Busca o **Grego do NT** em `macula_bible.db` (`getMaculaVerseBundle`);
    4. Busca os textos na **versão de comparação escolhida** (`readVersePlainText` do AT e do NT);
    5. **Comparação lexical automática LXX × NT (`Fato`/`Modelo`):** compara os lemas gregos da LXX com os lemas gregos do NT (normalizando acentos), destacando em verde os lemas idênticos (`Fato`), calculando % de sobreposição lexical (`Modelo`) e sinalizando se o NT acompanha de perto a LXX ou diverge dela.
- **Tela a criar:** `www/js/ui/exegesis-ot-lxx-nt-view.js`
  - Seletor de versão de comparação + lista de pares AT ↔ NT do versículo (pílulas `.is-active` se houver mais de um).
  - Em paisagem: 3 colunas limpas (**AT Hebraico** | **Septuaginta (LXX)** | **NT Grego**), cada uma com o texto original + glosa + versão escolhida abaixo; em retrato: cartões empilhados.
  - Faixa de análise com lemas compartilhados entre LXX e NT destacados e selos `Fato` (textos e lemas coincidentes) + `Modelo` (% de proximidade LXX × NT).
  - Degradação honesta se `LXXMorfologia.ebapp` não estiver instalado (usa `ebappMissingMessage('lxx-morfologia')`).
- **Critério de aceite:** Em `Hb 10:5` (`Sl 40:6`) e `Mt 1:23` (`Is 7:14`), exibe Hebraico, LXX e NT lado a lado com coincidências lexicais destacadas.

#### N6 — Rastreador de Alusões e Ecos por Raridade Lexical
- **Onde abre:** Nova aplicação individual no **Estúdio Visual** → `"Ecos Lexicais"` + atalho no menu `⋮` do versículo (`verse-actions-menu.js`).
- **Motor a criar:** `www/js/formats/lexical-echoes-service.js`
  - Algoritmo determinístico TF-IDF sobre lemas originais (`macula_bible.db`):
    1. Pega os lemas de conteúdo do versículo de origem (excluindo artigos/preposições/conjunções e lemas muito comuns com frequência > 300 no testamento).
    2. Calcula o peso de raridade de cada lema: `IDF = log(totalVerses / freqLema)`.
    3. Consulta os versículos no banco que contêm **pelo menos 2 lemas raros** do versículo de origem (no mesmo testamento; ou no outro testamento via ponte de `LXXMorfologia` se o módulo estiver instalado).
    4. Pontua cada versículo candidato pela soma dos IDFs compartilhados (`escore`), filtrando versículos já listados em `ReferenciasCruzadas` com badge `"Já nas Refs."` vs `"Eco descoberto"`.
- **Tela a criar:** `www/js/ui/visual-studio-echoes.js`
  - Seletor de versículo (2.ª caixa / picker), versão de comparação, filtro (`Todos`, `Só ecos novos`, `Mesmo livro`, `Outros livros`) e controle de raridade mínima.
  - Lista ordenada por escore com rolagem infinita (`auto-load-more.js`): cada cartão mostra referência clicável, texto na versão escolhida, os **lemas raros exatos compartilhados** (`Fato`) com a frequência global de cada um e o escore (`Modelo`).
  - Aviso claro: coincidência lexical sugere eco ou vocabulário comum — não prova dependência literária (`Inferência`).
- **Critério de aceite:** Em `Ap 1:13-16` ou `Rm 8:32`, encontra ecos reais em outros livros mostrando exatamente quais lemas raros coincidiram e quantas vezes ocorrem na Bíblia.

---

### LOTE 11 — Comparação Profunda (234 Bíblias, 226 Comentários e 158 Dicionários)

#### N7 — Radar de Divergência entre Bíblias Instaladas
- **Onde abre:** Nova aplicação individual no **Estúdio Visual** → `"Radar de Divergência"`.
- **Motor a criar:** `www/js/formats/bible-divergence-service.js` (compartilhado com N10):
  - Permite selecionar um conjunto de **2 a 10 Bíblias instaladas** (salvo em `localStorage` sob `gobible_radar_bibles_v1`; padrão = primeiras 5 Bíblias instaladas no idioma pt-BR ou ativas).
  - Para um capítulo inteiro:
    1. Carrega o capítulo de cada Bíblia escolhida via `getAdapterForModule` + limpeza de texto (`readVersePlainText`).
    2. Para cada versículo `v`, normaliza o texto (minúsculas, sem acento/pontuação, removendo *stopwords* comuns do português) e calcula a **divergência média por pares** (`1 - Jaccard(tokensA, tokensB)` + diferença de comprimento relativo).
    3. Ordena os versículos do capítulo do **mais divergente para o menos divergente** e identifica as palavras exclusivas de cada versão (palavras que aparecem em uma tradução e não nas outras).
- **Tela a criar:** `www/js/ui/visual-studio-divergence.js`
  - Topo: seletor de livro/capítulo + grupo recolhível fechado `"Escolher Bíblias do radar (N selecionadas)"` com checkboxes em grade compacta.
  - Gráfico compacto de barras horizontais mostrando o índice de divergência por versículo do capítulo (tocar salta para o cartão).
  - Lista de versículos ordenada por divergência com rolagem infinita: cada cartão mostra versículo, escore de divergência (`Modelo`), textos das Bíblias comparadas com palavras divergentes em destaque discreto (`<mark>`) e atalho para abrir o versículo na Bíblia ou na Exegese (`Perguntas de Tradução` / `Variantes e Impacto`).
  - Selos: `Fato` (textos das traduções), `Modelo` (índice de divergência lexical).
- **Critério de aceite:** Escolher 4 Bíblias em `Rm 3` ou `Gn 1` ranqueia no topo os versículos onde as traduções mais diferem entre si; funciona com 2 até 10 Bíblias sem travar.

#### N10 — Consistência do Tradutor (Perfil de Uso da Versão)
- **Onde abre:** Nova aplicação individual na **Exegese** → `"Perfil da Tradução"` (menu da 1.ª caixa em `exegesis-modal.js`, compartilhando palavra ativa do Texto Original).
- **Motor:** Extensão em `www/js/formats/bible-divergence-service.js` (`analyzeWordTranslationConsistency({ lemma, strong, biblePaths, scope })`):
  - Pega até 120 ocorrências do lema/Strong em `macula_bible.db`, lê os versículos nas 1 a 3 Bíblias escolhidas pelo Fabio e, usando `AlinhamentosJFA11` (quando disponível) ou extração de palavras de conteúdo correlatas (`Modelo`, declarado), estima quantas expressões diferentes cada tradução usa para renderizar o mesmo lema original (índice de concordância/variedade).
- **Tela a criar:** `www/js/ui/exegesis-translator-profile-view.js`
  - Seletores para 1 a 3 Bíblias instaladas (padrão = versão de comparação ativa + 1 opcional), palavra ativa e escopo.
  - Cartões lado a lado por versão mostrando: total de ocorrências analisadas, variedade de traduções encontradas, pílulas com exemplos de versículos clicáveis e nota explícita de que concordância literal ≠ melhor tradução (cada método tem objetivo distinto).
  - Selos: `Fato` (ocorrências do lema e versículos das Bíblias), `Modelo` (extração da palavra traduzida quando não houver alinhamento exato).
- **Critério de aceite:** Compara 2 Bíblias instaladas para `G25` (*agapaō*) ou `H2617` (*ḥesed*), mostrando versículos reais clicáveis para cada versão.

#### N8 — Comentários Lado a Lado (Mesa Comparativa)
- **Onde abre:** Nova aplicação individual no **Estúdio Visual** → `"Comentários Paralelos"` + botão discreto `"Comparar"` no menu `⋮` de **Comentários** (`shell-menus.js`).
- **Tela a criar:** `www/js/ui/commentary-compare-view.js`
  - **Configuração persistida (`gobible_cmt_compare_v1`):** guarda 2 ou 3 comentários selecionados (padrão = comentário ativo + próximo comentário instalado que tenha entrada para o livro).
  - **Layout responsivo Y700:**
    - Paisagem (≥ 840px): 2 ou 3 colunas lado a lado com rolagem independente por coluna e cabeçalho fixo com seletor do comentário daquela coluna;
    - Retrato (< 840px): cartões empilhados recolhíveis ou pílulas de alternância rápida.
  - **Navegação sincronizada:** mudar o versículo na 2.ª caixa da barra superior (ou setas `< Versículo >`) atualiza simultaneamente todas as colunas, exibindo também o texto do versículo no topo na **versão de comparação escolhida**.
  - **Filtro útil:** indicador discreto no seletor mostrando quais comentários têm texto para o versículo atual vs os que não comentam aquele versículo (evitando abrir coluna vazia).
  - **Regra do painel:** qualquer referência bíblica clicada dentro de um comentário abre pela regra do painel sem popup (`app:open-bible`).
- **Critério de aceite:** Abrir 2 ou 3 comentários em `Jo 3:16` ou `Rm 8:28`, avançar para o versículo seguinte e ver todas as colunas atualizarem juntas; trocar um comentário mantém os outros.

#### N9 — Busca Unificada nos 158 Dicionários
- **Onde abre:** Nova aplicação individual no **Estúdio Visual** → `"Todos os Dicionários"` + atalho no menu `⋮` do **Dicionário** (`shell-menus.js`).
- **Tela a criar:** `www/js/ui/dictionary-hub-search-view.js`
  - Reaproveita integralmente `findDictionariesWithTerm`, `lookupExactAcrossDictionaries` e `rankDictionariesForQuery` de `www/js/formats/dictionary-lookup.js` (não reimplementa busca SQLite!).
  - Campo único de busca (aceita palavra em pt-BR, grego, hebraico, transliteração ou código Strong `H1234`/`G5678`), histórico recente clicável e agrupamento automático por categoria em grupos recolhíveis fechados (`Léxicos Originais / Strong`, `Enciclopédias e Dicionários Bíblicos`, `Aquifer / ACAI`, `Outros Módulos`).
  - Cada resultado mostra: nome do dicionário, título do verbete, prévia das primeiras 2 linhas em texto limpo e botão `"Abrir verbete"` (abre na tela do Dicionário pela regra do painel, sem popup) ou expansão inline do verbete completo ali mesmo.
  - Rolagem infinita (`auto-load-more.js`) com `"Fim da lista"`.
- **Critério de aceite:** Buscar `"graça"`, `"G5485"` ou `"Jerusalém"` lista em < 1s todos os dicionários que contêm o termo agrupados por categoria e permite ler o verbete completo ou abrir no Dicionário.

---

### LOTE 12 — Estudo Pessoal, Mapa de Calor e Planos de Leitura

#### N11 — Dossiê Automático de Passagem (100% Offline, Sem IA)
- **Onde abre:** Nova aplicação individual na **Exegese** → `"Dossiê da Passagem"` (menu da 1.ª caixa) + atalho no menu `⋮` do versículo (`verse-actions-menu.js`).
- **Motor a criar:** `www/js/formats/passage-dossier-service.js`
  - Recebe `{ book, chapter, startVerse, endVerse, biblePath, sections }` e coleta de forma 100% local e paralela (com tratamento gracioso se algum módulo faltar):
    1. **Texto da passagem** na versão de comparação escolhida;
    2. **Perícope** (`pericopes-pt-service.js`);
    3. **Principais Referências Cruzadas** (top 12 ranqueadas por votos em `xref-service.js`);
    4. **Palavras-chave do Texto Original** (lemas mais raros da passagem via `macula-service.js`);
    5. **Suas Notas e Marcações anteriores** nessa passagem (`exegesis-annotations-store.js`);
    6. **Citações da Catena Patrística** (top 6 de `catena-service.js`, com aviso de recepção);
    7. **Obras da Biblioteca** que citam a passagem (via índice de `library-study-service.js` / cache de OCR já existente — instantâneo, sem travar).
  - Função `saveDossierAsStudy(dossier)` que grava o dossiê formatado em HTML limpo como um novo Estudo no armazenamento oficial (`verse-user-data.js` / `exegesis-study-editor.js`), abrindo o Estudo pronto para o Fabio editar.
- **Tela a criar:** `www/js/ui/exegesis-passage-dossier-view.js`
  - Topo: intervalo de versículos (ex.: `Rm 8:1–17`), seletor de versão de comparação, checkboxes para escolher quais seções incluir no dossiê e botão principal **`Montar Dossiê`**.
  - Prévia organizada em grupos recolhíveis (nascendo fechados) com contagem em cada seção + selos `Fato`/`Modelo`.
  - Botão de ação principal: **`Criar Estudo a partir deste Dossiê`** (salva e abre no editor de Estudo) e **`Copiar texto`**.
- **Critério de aceite:** Montar dossiê de `Rm 8:1-8` em < 2s offline, visualizar cada seção com suas fontes reais e criar um Estudo editável com 1 toque.

#### N20 — Mapa de Calor Canônico dos Meus Estudos
- **Onde abre:** Nova aplicação individual no **Estúdio Visual** → `"Mapa dos Meus Estudos"`.
- **Motor e Tela a criar:** `www/js/ui/visual-studio-study-heatmap.js`
  - Lê `listAllExegesisNotes()`, `listAllExegesisMarks()` (`exegesis-annotations-store.js`), lista de Estudos (`verse-user-data.js`) e pranchas da Lousa (`stylus-canvas-store.js`, quando existir).
  - Agrega por livro (1–66) e por capítulo: total de notas, marcações, estudos e desenhos.
  - **Visualização (Padrão Festas, 1 cor em 5 níveis de intensidade usando `--accent` + opacidade, nunca arco-íris):**
    - Filtros em pílulas `.is-active`: `Tudo`, `Notas`, `Marcações`, `Estudos`, `Lousa`.
    - Grade compacta dos 66 livros (AT separado de NT), cada bloco com sigla + contagem + intensidade de cor proporcional ao estudo do Fabio.
    - Tocar num livro expande abaixo a **grade de capítulos** do livro com o mesmo mapa de calor; tocar num capítulo mostra a lista das suas notas/estudos daquele capítulo e botão `"Abrir capítulo na Bíblia"`.
    - Selo: `Fato` (contagem exata dos seus registros salvos no aparelho).
- **Critério de aceite:** Mostra imediatamente onde o Fabio já tem notas/marcações/estudos; criar ou apagar uma nota atualiza o mapa ao reabrir; funciona vazio dizendo como começar.

#### N19 — Planos de Leitura Bíblica Flexíveis
- **Onde abre:** Nova aplicação individual no **Estúdio Visual** → `"Planos de Leitura"` + atalho no menu `⋮` da Bíblia (em *Texto* / *Leitura*, sem criar "Continuar leitura").
- **Motor a criar:** `www/js/formats/reading-plans-service.js`
  - Persistência em `localStorage` (`gobible_reading_plans_v1` — incluído no backup consolidado).
  - 4 geradores 100% locais e determinísticos:
    1. **Canônico** (Bíblia inteira, só AT ou só NT em `30 / 90 / 180 / 365 dias`);
    2. **Cronológico** (ordena capítulos pela cronologia de `EventosTheographic` + tabela canônica para capítulos sem evento);
    3. **Por Livro / Estudo** (escolhe 1 ou mais livros + capítulos por dia);
    4. **Sabedoria & Salmos** (Salmos + Provérbios em 30/60 dias).
  - **Flexibilidade sem culpa:** botão **"Recalcular a partir de hoje"** redistribui os dias restantes sem marcar "atrasado" em vermelho.
- **Tela a criar:** `www/js/ui/visual-studio-reading-plans.js`
  - Cartão limpo da **Leitura de Hoje**: mostra capítulos do dia, checkboxes para marcar lido, botão **`Abrir na Bíblia`** (abre pela regra do painel) e botão **`Ouvir leitura do dia`** (dispara o player de áudio TTS com o texto dos capítulos do dia na versão escolhida).
  - Progresso geral discreto (barra + `X de Y dias • Z%`).
  - Lista de todos os dias em rolagem infinita (`auto-load-more.js`) + formulário recolhível fechado para criar novo plano.
- **Critério de aceite:** Criar plano do NT em 90 dias, marcar Dia 1 como lido, testar "Recalcular a partir de hoje" e tocar em "Ouvir leitura do dia" iniciando o player TTS.

---

### LOTE 13 — Pessoas × Lugares no Mapa, Cronologia Paralela e Realia

#### N24 — Pessoas e Lugares (Aplicação Dedicada: Onde Cada Pessoa Passou ↔ Quem Passou por Cada Lugar)
> *Pedido explícito do Fabio: "n24 criar uma aplicação que ligar pessoas e lugares onde passaram".*
- **Onde abre:** Aplicação própria dedicada acessível por 3 caminhos naturais:
  1. **Mapas e Atlas** → botão/ferramenta **`Pessoas e Lugares`**;
  2. **Pessoas e Genealogia** → botão **`Lugares onde passou`** na ficha de qualquer pessoa;
  3. **Estúdio Visual** → aba **`Pessoas e Lugares`**.
- **Motor a criar:** `www/js/formats/people-places-service.js`
  - Cruza **3 bancos já presentes no tablet**:
    - `PessoasTheographic` (`people-service.js`, 3.068 pessoas);
    - `EventosTheographic` (`events-service.js`, 501 eventos com data, participantes, lugares e versículos);
    - `GeografiaBiblica` (`map-gazetteer.js` + `geo-layers-service.js`, 1.353 locais com coordenadas, nível de confiança e rotas existentes).
  - Constrói dois índices rápidos (cacheados em memória na primeira abertura):
    1. **Por Pessoa (`getJourneyForPerson(personId)`):** coleta todos os lugares associados à pessoa — (a) via eventos em que ela participa (ordenados cronologicamente pelo ano do evento e ordem canônica dos versículos), (b) via local de nascimento/morte/residência da ficha da pessoa, (c) via co-ocorrência direta no mesmo versículo (`getPeopleForVerse` × lugares do versículo). Para cada parada retorna: `{ order, placeName, lat, lng, confidence, role ('evento'|'nascimento'|'morte'|'mencao_versiculo'), eventTitle, yearLabel, refs: [...], coTravelers: [pessoas presentes na mesma parada], selo ('Fato'|'Inferência') }`. Calcula também distâncias aproximadas entre paradas consecutivas via `computeDistanceKm`.
    2. **Por Lugar (`getPeopleTimelineForPlace(placeName)`):** lista em ordem cronológica/bíblica **todas as pessoas que passaram por aquele lugar**, com o evento/motivo, época e referências clicáveis.
    3. **Cruzamento entre 2 Pessoas (`getSharedPlacesBetweenPeople(idA, idB)`):** mostra quais lugares duas pessoas visitaram (ao mesmo tempo ou em épocas diferentes).
- **Tela a criar:** `www/js/ui/people-places-map-view.js`
  - **Estrutura visual limpa (Padrão Festas + Mapa integrado):**
    - 2 modos em pílulas `.is-active` (preservando estado): **`Por Pessoa`** (onde passou) e **`Por Lugar`** (quem passou aqui) — além de um filtro opcional *"Cruzar com 2.ª pessoa"*.
    - **Seção 1 — Mapa interativo integrado:** reutiliza Leaflet offline (`www/vendor/leaflet`) / motor de Mapas mostrando pinos numerados (`1, 2, 3...`) com linha tracejada conectando as paradas em ordem, controles **`◀ Parada anterior`** / **`Próxima parada ▶`** / **`Ver rota inteira`**. Sítios de identificação incerta sinalizados discretamente.
    - **Seção 2 — Linha das Paradas (cartões `.ev-card` com rolagem infinita):** cada parada mostra número, nome do lugar, distância da parada anterior, época/evento, quem estava junto (clicável para pular para aquela pessoa!), pílulas de versículos clicáveis (regra do painel, na versão escolhida) e selo `Fato` (mencionado no texto/evento) ou `Inferência` (ordem/trajeto entre paradas quando o texto não detalha o percurso).
    - **Atalhos rápidos de pessoas notáveis:** pílulas para *Abraão*, *Moisés*, *Davi*, *Elias*, *Jesus*, *Paulo*, *Pedro*, além de busca livre para qualquer uma das 3.068 pessoas ou 1.353 lugares.
    - Botão **`Abrir no Mapa Principal`** para levar a rota/lugar direto ao Mapas e Atlas em tela cheia.
- **Critério de aceite:** Selecionar *Abraão* traça Ur → Harã → Siquém → Betel → Egito → Hebrom → Berseba com versículos clicáveis; selecionar *Paulo* mostra suas paradas com companheiros em cada uma; alternar para *Por Lugar* e escolher *Jerusalém* ou *Cafarnaum* lista em ordem cronológica quem passou ali.

#### N21 — Cronologia Paralela (Reis de Israel × Judá × Profetas × Impérios)
- **Onde abre:** Nova aplicação individual no **Estúdio Visual** → `"Cronologia Paralela"`.
- **Motor a criar:** `www/js/formats/parallel-chronology-service.js`
  - Consolida dados de `EventosTheographic`, `PessoasTheographic` (datas de reinado/vida), `IntroducoesLivros` e tabela estruturada compacta de referência histórica das 4 faixas paralelas (Reino do Norte / Israel, Reino do Sul / Judá, Profetas contemporâneos, Impérios do Antigo Oriente — Egito, Assíria, Babilônia, Pérsia, Grécia, Roma), com **incerteza de datação declarada** (ex.: cronologia Thiele / tradicional).
- **Tela a criar:** `www/js/ui/visual-studio-parallel-chronology.js`
  - Diagrama horizontal interativo com **zoom (pinça + botões) e arrastar** (mesma ergonomia do Sankey de Seções), dividido em 4 trilhas alinhadas pela mesma régua de anos a.C./d.C.
  - Pílulas de período rápido (`Monarquia Unida`, `Reino Dividido`, `Exílio e Retorno`, `Período Intertestamentário`, `Novo Testamento`).
  - Tocar em qualquer barra (ex.: *Ezequias* ou *Isaías*) destaca verticalmente **todos os contemporâneos nas outras 3 trilhas** e abre ficha abaixo com: período aproximado, quem reinava no outro reino, quais profetas atuavam, qual império dominava e passagens bíblicas clicáveis (versão escolhida).
  - Selos: `Fato` (sincronismos bíblicos explícitos), `Modelo` (datas absolutas a.C. aproximadas — declarar margem de ± anos).
- **Critério de aceite:** Tocar em *Isaías* destaca imediatamente Uzias, Jotão, Acaz e Ezequias em Judá, a queda de Samaria no Norte e a Assíria nos Impérios, com referências clicáveis.

#### N25 — Realia do Capítulo (Plantas, Animais, Pedras e Objetos)
- **Onde abre:** Nova aplicação individual no **Estúdio Visual** → `"Realia do Capítulo"` + atalho no menu `⋮` do versículo/capítulo (`verse-actions-menu.js`).
- **Motor a criar:** `www/js/formats/chapter-realia-service.js`
  - Lê os tokens do capítulo aberto em `macula_bible.db` (`strong`, `lemma`, `domain_code`, `gloss_en`).
  - Cruza automaticamente cada Strong/lema do capítulo com:
    1. **UBS Léxicos da Natureza (`UBSOpenLicense`)** via `ubsTematicoBusca` / `ubsDicionarioPorStrong` (`fontes-novas-service.js`): separa em categorias `Plantas e Árvores`, `Animais`, `Minerais e Pedras`, `Objetos e Vestes`, `Alimentos`;
    2. **Fotos reais de museu (`MoedasFotosMuseus`)** via `objetosMuseusBusca` — **só exibe imagem se carregar dentro do app** (nunca lista de links);
    3. **Dicionários instalados** (`dictionary-lookup.js`) como complemento recolhível.
- **Tela a criar:** `www/js/ui/visual-studio-realia.js`
  - Topo: capítulo atual, versão de comparação, filtros por categoria em pílulas `.is-active`.
  - Grade de cartões `.ev-card` (Padrão Festas, borda esquerda por categoria) com: nome em pt-BR, original + Strong, versículos do capítulo onde aparece (clicáveis), explicação prática do verbete UBS e foto real do artefato/espécie quando disponível offline.
  - Selos: `Fato` (ocorrência no texto e fonte UBS/museu), `Inferência` (identificação biológica/botânica quando debatida entre espécies).
- **Critério de aceite:** Em `Lv 11`, `Ct 2` ou `Mt 6`, lista os animais/plantas/objetos reais do capítulo com verbetes UBS e versículos clicáveis.

---

### LOTE 14 — Saúde da Biblioteca de 24 Mil Livros

#### N30 — Diagnóstico de Saúde da Biblioteca e Duplicatas Inteligentes
- **Onde abre:** Dentro da **Biblioteca** → menu `⋮` → `"Saúde da Biblioteca"` (painel próprio seguindo o padrão de `library-duplicates-dialog.js` e registrado nas Abas via `app-tabs-bridge.js`).
- **Motor a criar:** `www/js/formats/library-health-service.js`
  - Varredura **100% somente leitura** sobre o catálogo SQLite da Biblioteca (`queryLibraryBooks`, `getLibrarySummary`, `getPdfGlobalCacheSummary`) em lotes de 500 registros (sem travar a UI, com barra de progresso real e cancelar):
    1. **Duplicatas inteligentes (`Modelo`):** normaliza `autor + título` (sem acentos, sem pontuação, sem sufixo de edição/formato) e agrupa obras diferentes em caminho/nome mas provavelmente o mesmo livro (ex.: `livro.pdf` e `Autor - Livro (2).epub`), mostrando tamanho e caminho de cada cópia;
    2. **Arquivos com falha/ilegíveis (`Fato`):** livros marcados com erro na auditoria local ou tamanho `0 bytes` ou caminho ausente;
    3. **Pendências de catalogação (`Fato`):** livros sem capa, sem autor ou sem gênero/assunto;
    4. **Uso de espaço por pasta/categoria (`Fato`):** ranking das pastas que mais ocupam MB/GB no cartão SD / armazenamento interno.
- **Tela a criar:** `www/js/ui/library-health-view.js`
  - 4 abas em pílulas `.is-active` (`Duplicatas`, `Com erro`, `Sem dados/capa`, `Espaço`) + rolagem infinita (`auto-load-more.js`) com `"Fim da lista"`.
  - **Segurança máxima (regra Read-Only):** o diagnóstico nunca altera nem apaga nada sozinho. Ações por item: **`Abrir livro`**, **`Abrir no Organizador`** ou **`Excluir arquivo`** (somente com modal de confirmação explícita mostrando título, tamanho e caminho completo, usando a rotina oficial de exclusão já existente na Biblioteca).
  - Selos: `Fato` (tamanho, erro de leitura, campos vazios), `Modelo` (duplicata provável por título+autor — sempre avisar para conferir antes de excluir).
- **Critério de aceite:** Roda sobre os ~24 mil livros sem estourar memória nem travar a interface, mostra contagens reais e espaço ocupado, e só exclui após confirmação explícita do Fabio.
