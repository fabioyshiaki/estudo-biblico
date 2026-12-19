# Go Bible — Plano Mestre: Tocar Partituras e Cifras da Harpa Cristã

> **Elaborado por:** Antigravity (Arquiteta / Planejamento Difícil) em **19/12/2026**
> **Executor:** Zé (Muse) — **1 item por vez (`H1` → `H5`), 1 commit funcional na `main` por item.**
> **Regra de ouro (Fabio, 19/12/2026):** Nenhum conteúdo da Harpa Cristã (letra, imagem de partitura, cifra ou notas de hino) vai para o GitHub. No repositório ficam apenas o código do aplicativo, este plano e o script gerador sem dados.
> **Referências:** [`AGENTS.md`](../AGENTS.md), [`docs/estado-atual.md`](estado-atual.md), `www/js/formats/harpa-service.js`, `www/js/ui/harpa-crista-view.js`.

---

## 1. Diagnóstico Técnico Honesto (Por que o atual erra/demora e qual o melhor caminho)

### Por que a leitura atual em 1 chamada por página falha e demora
1. **Resolução por pauta insuficiente:** uma página inteira reduzida a `1600px` de largura deixa cada espaço entre duas linhas da pauta com apenas **4 a 6 pixels**. A IA confunde facilmente linha × espaço (erro de 1 grau diatônico = nota desafinada).
2. **Desalinhamento em cascata:** o esquema atual (`{ midi, inicio, duracao }` plano do início ao fim da música) faz um único erro de `0,5` batida no compasso 2 propagar para todos os compassos seguintes, dessincronizando melodia e baixo.
3. **Latência alta numa chamada monolítica:** pedir `thinkingLevel: 'MEDIUM'` + 16.384 tokens de saída para 1–2 páginas inteiras de coral a 4 vozes leva 45–120 segundos e tem alta chance de timeout ou JSON cortado.
4. **Síntese atual rígida:** agendar todos os osciladores de uma vez com `triangle + sine` impede pausar, retomar, pular para o coro, mudar andamento/tom ao vivo e soa como "bip eletrônico", sem timbre de órgão ou piano.

### Avaliação honesta de OMR local no tablet (WebView Android)
- **Audiveris (Java desktop):** depende de AWT/Swing/OpenCV desktop; **inviável** em Android WebView.
- **OEMER / Homr / SMT (Transformer OMR em ONNX-WASM):** exige 80–180 MB de pesos + alto uso de memória RAM (o WebView/Java do Legion Y700 tem limite de 512 MB de heap, onde já tivemos `OutOfMemoryError` no PDF) e ainda sofre em scans com vazamento do verso. **Descartado embutir motor neural OMR no APK.**
- **Onde o poder de processamento realmente brilha:**
  1. **No tablet (ultraleve, < 150 ms, 0 MB de pesos):** visão computacional clássica em `<canvas>` para **limpar o scan e fatiar automaticamente cada sistema** (par Clave de Sol + Clave de Fá) em alta nitidez, mais **validação matemática local** (soma de batidas por compasso, armadura/tonalidade, saltos melódicos e contagem de sílabas da 1.ª estrofe).
  2. **Fora do tablet (script Python em lote):** pré-computar os **216 hinos com partitura** (ou os 640 se o Fabio enviar um PDF completo) uma única vez com alta resolução (300 DPI) + fatiamento OpenCV/Pillow + OMR em lote/híbrido, gerando um módulo simbólico minúsculo (**~1 a 2 MB para todos os 216 hinos**, porque notas por compasso ocupam ~3–5 KB por hino!). Esse módulo (`HarpaMusica.ebapp` ou chave `musica-NNN` dentro de `HarpaCrista.ebapp` v2) é entregue só na conversa e torna o tocar **instantâneo (< 50 ms) e 100% offline**.
  3. **No tablet para os 424 hinos sem partitura (e modo acompanhamento nos 640):** parser local de **cifras textuais** do `HARPACRISTA-cifrada.bok.mybible` (quando o `.bok` tiver acordes em texto; se for imagem, declara honestamente sem inventar), gerando base harmônica offline em ~20 ms.

---

## 2. Arquitetura Alvo em 3 Camadas (Cascata de Fonte Musical)

Ao abrir um hino na Harpa Cristã, `resolveHarpaMusic(numero)` procura as notas nesta ordem exata (sempre 100% offline se já estiver disponível):

1. **Edição conferida pelo Fabio no IndexedDB (`gobible_harpa_scores_v2`, `origem === 'usuario'`):** sempre vence — nunca é sobrescrita por atualizações nem por releituras automáticas.
2. **Música pré-computada no módulo local (`musica-NNN` dentro de `HarpaCrista.ebapp` v2 OU módulo complementar opcional `HarpaMusica.ebapp`):** instantânea (< 50 ms), 100% offline, 0 gasto de IA.
3. **Cache de leitura anterior no IndexedDB (`gobible_harpa_scores_v2`, migrando automaticamente o antigo `gobible_harpa_notas_v1` do `localStorage`):** instantânea, 100% offline.
4. **Sob demanda no tablet (quando não houver nenhuma das anteriores):**
   - **Com partitura:** botão **"Ler partitura com IA (por sistema)"** — usa o fatiador local + leitura rápida por sistema + validação matemática + auto-reparo cirúrgico de sistema com aviso, salvando no IndexedDB.
   - **Com cifra em texto (mesmo nos 424 hinos sem partitura!):** botão **"Tocar acompanhamento das cifras (offline)"** — 0 rede, 0 IA, instantâneo.

---

## 3. Fila de Execução (5 Itens — 1 Commit Funcional por Item)

| Ordem | Item | Entrega | Arquivos principais | Status | Commit |
|---:|---|---|---|---|---|
| 1 | **`H1`** | Esquema v2 por Compasso + Cache IndexedDB + Leitura `musica-NNN` + Validador Musical | `harpa-score-schema.js`, `harpa-service.js` | `[x]` | H1 (ver estado-atual) |
| 2 | **`H2`** | Motor WebAudio Profissional (3 Timbres, Lookahead, Pause/Seek/Vozes/Estrofes) + Player Novo | `harpa-audio-engine.js`, `harpa-crista-view.js` | `[x]` | H2 (ver estado-atual) |
| 3 | **`H3`** | Fatiador Local de Sistemas (`<canvas>`) + Leitura IA por Sistema com Auto-Reparo + Destaque na Partitura | `harpa-score-slicer.js`, `harpa-service.js`, `harpa-crista-view.js` | `[x]` | — |
| 4 | **`H4`** | Conferência & Correção Manual Nota a Nota + Exportação MIDI (`.mid`) | `harpa-score-editor.js`, `harpa-crista-view.js` | `[x]` | — |
| 5 | **`H5`** | Acompanhamento Offline pelas Cifras + Script Python Gerador (`build-harpa-musica.py`) | `harpa-chord-engine.js`, `harpa-crista-view.js`, `scripts/build-harpa-musica.py` | `[x]` | — |

---

## 4. Especificação Completa — Item a Item

### Item `H1` — Esquema v2 por Compasso + Cache IndexedDB + `musica-NNN` + Validador Musical

- **Por que primeiro:** elimina a propagação de erro de tempo entre compassos, tira o risco de estourar os 5 MB do `localStorage`, prepara o app para receber `musica-NNN` pré-computado sem aviso falso no pré-voo, e entrega um validador determinístico reutilizado por `H2`, `H3`, `H4` e `H5`.
- **Arquivo novo:** `www/js/formats/harpa-score-schema.js`
- **Esquema v2 (`HarpaScoreV2`):**
  ```js
  {
    v: 2,
    numero: 15,
    andamento: 84,                // BPM (semínima por minuto, 36..200)
    compasso: '4/4',              // '2/4' | '3/4' | '4/4' | '6/8' | '9/8' | '3/2' | '2/2'
    tonalidade: 'G',              // 'C','G','D','A','E','B','F','Bb','Eb','Ab','Db','Am','Em',...
    armadura: 'Sol maior (1#)',
    anacruseBatidas: 1,           // 0 se começar no tempo 1 cheio
    sistemas: [                   // Opcional: preenchido pelo fatiador H3 para destaque visual
      { imgIndex: 0, y0: 0.08, y1: 0.28, compassoInicio: 0, compassoFim: 4 }
    ],
    compassos: [
      {
        n: 0,                     // 0 = anacruse (se houver); 1..M = compassos cheios
        secao: 'estrofe',         // 'estrofe' | 'coro'
        acorde: 'G',              // Opcional (da cifra ou leitura)
        s: [{ midi: 62, dur: 1 }],// Soprano / Melodia (dur em batidas da semínima; pausa = midi: 0)
        a: [],                    // Contralto (opcional)
        t: [],                    // Tenor (opcional)
        b: [{ midi: 43, dur: 1 }] // Baixo (opcional)
      }
    ],
    origem: 'ia_sistema' | 'modulo_musica' | 'usuario' | 'cifra' | 'ia_v1',
    fonte: 'texto curto pt-BR',
    criadoEm: 'ISO-8601',
    validacao: {
      status: 'ok' | 'avisos',
      compassosTotal: 16,
      compassosComAviso: [7],
      avisos: ['...']
    }
  }
  ```
- **Funções exportadas obrigatórias em `harpa-score-schema.js`:**
  1. `parseNoteToken(tok)` e `midiToPtName(midi)`: converte tanto `"G4"`/`"Bb3"`/`"F#4"`/`"R"` (pausa) quanto número MIDI (`21..108`, `0` = pausa); `midiToPtName(67)` → `"Sol4"`, `midiToPtName(66)` → `"Fá♯4"`.
  2. `beatsPerMeasure(compasso)`: devolve `{ beats, beatUnit, numerator, denominator }` (ex.: `'4/4'` → `4` semínimas; `'3/4'` → `3`; `'6/8'` → `3` semínimas [ou 6 colcheias de `0.5`]; `'3/2'` → `6`; `'2/2'` → `4`).
  3. `normalizeHarpaScoreV2(raw, numero)`:
     - Aceita tanto formato v2 compacto (`s: [["G4", 1], ...]`) quanto formato v1 legado (`{ notas: [{ midi, inicio, duracao, voz }] }`), convertendo v1 para v2 automaticamente (fatiando pelos limites de compasso).
     - Descarta notas fora de `21..108` (exceto pausa `0`) ou durações `<= 0 || > 16`; limita a `256` compassos.
  4. `flattenScoreToEvents(scoreV2)`:
     - Expande os compassos em timeline exata `[{ midi, inicio, duracao, voz: 's'|'a'|'t'|'b', compassoN, secao, sistemaIndex }]` **reiniciando o relógio no início teórico de cada compasso** (`barStartBeat`), impedindo que erro num compasso desalinhe os próximos!
     - Também devolve `{ totalBeats, barOffsets: Map<n, { start, end, secao }>, coroStartBar }`.
  5. `validateHarpaScore(scoreV2, { letraBlocos = null, cifraAcordes = null } = {})`:
     - **Checagem 1 (Ritmo por compasso):** soma `dur` de `s` e `b` em cada compasso cheio (`n >= 1`, exceto último compasso quando complementar à anacruse). Tolerância `0.05` batida. Divergência → adiciona `n` em `compassosComAviso` e mensagem pt-BR clara.
     - **Checagem 2 (Armadura/Escala e saltos):** calcula a escala diatônica de `tonalidade`; se `> 30%` das notas da melodia estiverem fora da escala ou houver salto melódico `> 14` semitons num compasso, marca aviso (nunca altera a nota sem pedir).
     - **Checagem 3 (Sílabas da 1.ª estrofe, se `letraBlocos` fornecido):** estima sílabas da 1.ª estrofe da letra em português (contagem heurística de grupos vocálicos por palavra) e compara com o total de notas da melodia na seção `estrofe`; diferença `> 35%` gera aviso informativo (*"A melodia lida tem poucas/muitas notas frente às sílabas da 1.ª estrofe — confira se faltou um sistema"*).
     - **Checagem 4 (Conferência harmônica com cifra, se `cifraAcordes` fornecido):** compara a fundamental do acorde da cifra com a primeira nota do baixo no tempo forte do compasso; divergência gera aviso leve.
     - Sempre rotulado como verificação automática (`Modelo` / `Inferência`, nunca verdade absoluta).
  6. **Cache IndexedDB (`gobible_harpa_scores_v2`, store `scores`, chave `numero`):**
     - `getStoredHarpaScore(numero)`, `saveStoredHarpaScore(numero, scoreV2)`, `deleteStoredHarpaScore(numero)`, `listStoredHarpaNumbers()`.
     - **Migração silenciosa única:** se não houver entrada no IndexedDB para `numero`, verifica o legado `gobible_harpa_notas_v1` no `localStorage`, converte via `normalizeHarpaScoreV2` com `origem: 'ia_v1'` e salva no IndexedDB (sem apagar o legado enquanto não confirmar gravação).
- **Atualização em `www/js/formats/harpa-service.js`:**
  - Adicionar `loadPrecomputedHarpaMusica(numero)`:
    1. Tenta `loadEbAppJson(HARPA_EBAPP_ID, 'musica-' + pad3(numero))` (caso o Fabio instale futuramente um `HarpaCrista.ebapp` v2 com músicas dentro); se a chave não existir, captura silenciosamente sem erro.
    2. Senão, procura opcionalmente por arquivo `HarpaMusica.ebapp` nos módulos registrados (`listModules`) e consulta `EbDados WHERE chave = 'musica-NNN'` — **NÃO** registrar `HarpaMusica` como obrigatório no `preflight.js` enquanto o arquivo não existir para não gerar aviso falso de módulo ausente!
  - Exportar `resolveHarpaScore(numero)` seguindo a cascata da Seção 2 (`usuario` → `modulo_musica` → cache IndexedDB → `null`).
- **O que NÃO alterar:** `loadHarpaIndice`, `loadHarpaLetra`, `loadHarpaPartitura`, `searchHarpaHinos`, `findHarpaCifrada`, `loadHarpaCifra`.
- **Critério de aceite:** `node --check` limpo; teste unitário em Node verificando conversão v1→v2, `flattenScoreToEvents` mantendo compasso 2 alinhado mesmo quando compasso 1 tem 3.5 batidas em 4/4, `validateHarpaScore` detectando compasso incompleto e salto > oitava, e ausência de `musica-NNN` retornando `null` sem quebrar nada.

---

### Item `H2` — Motor de Áudio Profissional em WebAudio + Player Redesenhado

- **Objetivo:** substituir a síntese seca atual por um player musical de verdade (órgão de igreja, piano de estudo e coral suave), com pausa/retomada, salto para qualquer compasso ou direto para o Coro, repetição de estrofes e ajuste ao vivo de andamento, tom, timbre e vozes — 100% WebAudio nativo, 0 KB de samples externos.
- **Arquivo novo:** `www/js/formats/harpa-audio-engine.js`
- **Arquitetura do Motor (`createHarpaAudioPlayer(scoreV2, options)`):**
  1. **Lookahead Scheduler (sem travar e com controle ao vivo):**
     - Estado interno: `currentBeat`, `isPlaying`, `isPaused`, `bpm`, `transpose` (`-6..+6`), `timbre` (`'organ' | 'piano' | 'choir'`), `voiceMix` (`'satb' | 'melody' | 'melody_bass' | 'accompaniment'`), `metronome` (`boolean`), `repeatCount` (`1` ou `N` estrofes, com `1` compasso de respiração entre estrofes), `loopRange` (`null` ou `{ startBeat, endBeat }` para o editor H4).
     - Timer leve de `40ms` agendas notas cujo `startBeat` cai nos próximos `180ms` (`scheduleAheadSec = 0.18`).
     - Mudar `setBpm()`, `setTranspose()`, `setTimbre()`, `setVoiceMix()`, `setMetronome()` atualiza em tempo real as próximas notas sem interromper a reprodução!
     - `seekToBar(barNumber)` e `seekToCoro()` reposicionam instantaneamente (cortando graciosamente notas ativas em `30ms` sem estalo/clique!).
     - Callback `onProgress({ beat, totalBeats, barNumber, totalBars, secao, sistemaIndex, currentVerse, totalVerses, elapsedSec, totalSec })` chamado a cada mudança de compasso ou a cada `150ms`.
  2. **Reverberação sintética de capela (0 arquivo externo):**
     - Função `createChapelReverb(ctx)`: gera 1 vez por `AudioContext` um `AudioBuffer` estéreo de `0.9s` com ruído filtrado de decaimento exponencial suave, ligado em envio paralelo (`wet = 0.20` para órgão/coral, `0.10` para piano) + compressor suave (`DynamicsCompressorNode`) no barramento master para **nunca distorcer/clipar** com 4 vozes simultâneas!
  3. **3 Timbres Sintetizados (todos usando notas limpas sem clique):**
     - **`organ` (Órgão de Igreja — padrão):** *drawbars* de órgão de tubos (`[0.5, 1, 2, 3, 4]` múltiplos de frequência com pesos `[0.25 (só no baixo), 1.0, 0.55, 0.22, 0.12]`), filtro passa-baixas morno (`2600 Hz`, `Q=0.7`), ataque `25ms`, sustentação firme, soltura `90ms`.
     - **`piano` (Piano de Estudo):** fundamental `triangle` + 2.º harmônico `sine` (`0.38`) + 3.º harmônico `sine` (`0.14`) com filtro passa-baixas dinâmico que abre no ataque (`3800 Hz`) e fecha em `0.5s` (`900 Hz`), ataque `8ms`, decaimento exponencial natural proporcional à altura da nota (graves ~`2.2s`, agudos ~`0.9s`), soltura `120ms`.
     - **`choir` (Coral Suave):** 2 osciladores `sawtooth` com leve *detune* (`±4 cents`) passando por 2 filtros passa-banda formantes suaves (`700 Hz` e `1250 Hz`), ataque suave `70ms`, vibrato discreto (`5.2 Hz`, `±3 Hz`) após `220ms`, soltura `140ms`.
  4. **Mixagem de vozes (`voiceMix`):**
     - `'satb'`: `s: 1.0, a: 0.65, t: 0.65, b: 0.85` (se só houver melodia+baixo, toca ambos equilibrados);
     - `'melody'`: `s: 1.0`, demais `0`;
     - `'melody_bass'`: `s: 1.0, b: 0.85`, demais `0`;
     - `'accompaniment'`: `s: 0.15` (guia baixinha) ou `0`, `a: 0.85, t: 0.85, b: 0.95` — ótimo para cantar por cima!
  5. **Metrônomo respeitando a fórmula de compasso real:** tempo 1 do compasso agudo (`1568 Hz`), tempos fortes secundários médio (`1175 Hz`), demais tempos suave (`988 Hz`), usando `beatsPerMeasure(scoreV2.compasso)` (não mais `b % 4` fixo!).
  6. **Preview instantâneo de 1 nota:** exportar `previewHarpaNote(midi, timbre = 'piano')` (duração `0.45s`) para o editor H4 dar retorno sonoro imediato ao ajustar a altura de uma nota.
- **UI redesenhada em `www/js/ui/harpa-crista-view.js`:**
  - Usar estritamente tokens de `www/css/tokens.css` (`--fs-1..5`, `--radius-card`, `--radius-pill`, `--ev-fato/inferencia/modelo`, `--bg-surface`, `--accent`, `--accent-soft`).
  - Cartão compacto de player com cara de player musical limpo:
    - Linha principal: botões grandes (`>= 44px`) **Tocar/Pausar**, **Parar**, botão rápido **Ir ao Coro** (quando `coroStartBar != null`), tempo (`0:14 / 0:52`) e rótulo **`Compasso 5/16 · Estrofe 1/4`**;
    - Barra de progresso tocável/arrastável (`<input type="range">` estilizado) mostrando o avanço por compasso;
    - Pílulas `.is-active` de **Timbre:** `Órgão` | `Piano` | `Coral`;
    - Pílulas `.is-active` de **Vozes:** `4 Vozes` (ou `Completo`) | `Só Melodia` | `Melodia + Baixo` | `Acompanhamento`;
    - Grupo recolhível fechado **"Ajustes (andamento, tom, estrofes, metrônomo)"** contendo: Andamento (slider + `−`/`+`), Tom (`−`/`+` com nome da tonalidade transposta, ex.: `Sol → Lá (+2)`), Repetição (`1 vez` | `Todas as estrofes (N×)`), Metrônomo;
    - Selo discreto da origem (`Fato` só para metadado técnico/conferência do usuário; `Modelo` para leitura IA/OMR) + aviso de validação resumido em 1 linha (`16 compassos · 1 aviso` com link para abrir a conferência no H4).
    - **Preferências de reprodução** (timbre, mix, metrônomo) salvas em `gobible_harpa_player_prefs_v1`.
- **O que NÃO alterar:** comportamento do zoom/pinça da imagem, barra superior, aba Letra, aba Cifras.
- **Critério de aceite:** tocar hino em Órgão/Piano/Coral sem estalos; pausar e retomar no mesmo compasso; mudar BPM, Tom e Timbre **enquanto toca** sem precisar parar; pular para o Coro; tocar 2 estrofes seguidas com respiração; `node --check` e render 800×1280 nos temas claro e escuro.

---

### Item `H3` — Fatiador Local de Sistemas (`<canvas>`) + Leitura por IA por Sistema com Auto-Reparo + Destaque Visual na Partitura

- **Objetivo:** acabar com a lentidão (60–120s) e com os erros de leitura de página inteira espremida, usando o processador do tablet para fatiar a imagem em sistemas nítidos antes de chamar o Gemini — e ganhar destaque visual acompanhando o sistema atual na imagem!
- **Arquivo novo:** `www/js/formats/harpa-score-slicer.js` (100% JS + Canvas2D local, zero dependência externa)
- **Algoritmo determinístico de fatiamento local (`sliceScoreImagesIntoSystems(imagens)`):**
  1. Para cada imagem do hino (`imgIndex = 0..K-1`):
     - Carrega em `<canvas>` na resolução original (ou limitada a `2000px` de largura para manter memória baixa);
     - Converte para luminância e calcula um **limiar adaptativo local simples** (descarta o tom amarelado/cinza claro de vazamento do verso, mantendo tinta escura da pauta e das notas);
     - Calcula dois perfis horizontais por linha `y`:
       - `darkRunRatio[y]`: fração da largura coberta por pixels escuros (pautas musicais têm picos muito finos e altos de densidade horizontal contínua!);
       - `inkDensity[y]`: densidade geral de tinta (inclui notas, hastes e letras).
     - Identifica grupos de **5 linhas horizontais equidistantes** (uma pauta, com espaçamento típico `d` entre `6px` e `26px`) e agrupa pares consecutivos próximos (Clave de Sol + Clave de Fá) em **1 sistema**;
     - Expande cada sistema com margem segura acima (`+2.5 * d`, para linhas suplementares agudas e números de compasso/cifra) e abaixo (`+2.5 * d`, para linhas suplementares graves e 1.ª linha de letra), sem invadir o sistema vizinho;
     - **Aplica limpeza suave de contraste na faixa recortada** (clareia fundo > 205 para branco puro 255, escurece tinta < 130) e exporta como JPEG qualidade `0.88` (largura máx. `1800px` — cada faixa fica minúscula em KB: apenas **45 a 90 KB**, mas com **2× a 3× mais pixels por linha de pauta**!).
     - Guarda as coordenadas normalizadas `{ imgIndex, y0, y1, systemIndex, mimeType, base64, kb }`.
     - **Fallback seguro:** se o detector não achar ao menos 2 sistemas claros (ex.: recorte de 1 sistema único ou imagem muito inclinada), divide em faixas com sobreposição suave de 12% ou envia a imagem inteira limpa — **nunca falha nem devolve lista vazia**.
- **Leitura por IA em Etapas (`readHarpaScoreBySystems` em `www/js/formats/harpa-service.js`):**
  1. **Etapa 1 — Fatiamento local (< 200ms):** chama `sliceScoreImagesIntoSystems(imagens)`. Reporta: `Preparando N sistemas da partitura…`.
  2. **Etapa 2 — Leitura do Sistema 1 primeiro (define o cabeçalho musical):**
     - Envia o Sistema 1 + título/número do hino pedindo JSON estrito (`responseMimeType: 'application/json'`, `thinkingLevel: 'LOW'`, `maxOutputTokens: 4096`):
       - `{ andamento, compasso, tonalidade, armadura, anacruseBatidas, compassos: [{ n, secao, s: [["G4",1],...], a: [...], t: [...], b: [...] }] }`;
       - Pede **Soprano (`s`) e Baixo (`b`) obrigatórios**, e **Contralto (`a`) / Tenor (`t`) quando legíveis** (ou modo escolha: `Rápido (Melodia + Baixo)` vs `Completo (4 Vozes SATB)`, padrão `Melodia + Baixo` para ser ainda mais rápido e confiável, com opção `4 Vozes` no seletor).
  3. **Etapa 3 — Sistemas `2..N` com paralelismo controlado (máx. 2 simultâneos):**
     - Passa no prompt curto o contexto fixo descoberto no Sistema 1 (`compasso`, `tonalidade`, `armadura`, último número de compasso anterior e nota final anterior) para manter continuidade perfeita da armadura e numeração!
     - Progresso transparente em tempo real: **`Lendo sistema 3 de 5 (11s)…`** + botão **Cancelar leitura** (aborta todas as requisições em voo via `AbortController`).
     - Timeout individual de `45s` por sistema (em vez de ficar mudo por 2 minutos!).
  4. **Etapa 4 — Montagem + Validação + Auto-Reparo Cirúrgico (máx. 2 sistemas):**
     - Monta o `HarpaScoreV2` (com `sistemas` contendo `{ imgIndex, y0, y1, compassoInicio, compassoFim }`) e roda `validateHarpaScore(score, { letraBlocos })`.
     - Se até 2 sistemas tiverem compassos com soma de batidas errada, reporta **`Conferindo sistema X…`** e relê **só aquele sistema** com `thinkingLevel: 'MEDIUM'` informando o diagnóstico exato (*"Na leitura anterior o compasso 7 somou 3,5 tempos em 4/4; releia atentamente este sistema"*). Substitui o sistema **somente se a nova leitura tiver menos avisos** que a anterior (regra: nunca pior!).
     - Salva no IndexedDB (`saveStoredHarpaScore`) com `origem: 'ia_sistema'`.
- **Destaque Visual Sincronizado na Imagem (`harpa-crista-view.js`):**
  - Quando `scoreV2.sistemas` tiver coordenadas e o hino estiver tocando, desenha uma faixa translúcida discreta (`background: var(--accent-soft); border-top: 2px solid var(--accent); border-bottom: 2px solid var(--accent)`) posicionada sobre `(y0, y1)` da imagem correspondente (`imgIndex`) dentro de `#harpa-score-inner`, movendo-se automaticamente conforme `onProgress` muda de sistema (e sem atrapalhar o zoom/pinça!).
- **Critério de aceite:** `sliceScoreImagesIntoSystems` testado em imagem sintética de pautas em Node/Canvas ou headless identificando sistemas distintos; leitura no tablet exibindo progresso por sistema, cancelamento imediato, fallback se um sistema falhar sem jogar fora o resto, e faixa de destaque seguindo o sistema durante a reprodução.

---

### Item `H4` — Conferência & Correção Manual Simples Nota a Nota + Exportar MIDI (`.mid`)

- **Objetivo:** dar ao Fabio autonomia total para corrigir rapidamente 1 ou 2 notas erradas no compasso usando o próprio ouvido — sem transformar a tela num editor de partitura complexo — e poder exportar o hino afinado em arquivo `.mid` padrão.
- **Arquivo novo:** `www/js/ui/harpa-score-editor.js`
- **Comportamento e UI (recolhível, nasce fechado!):**
  1. Na aba Partitura (abaixo do player, acima da imagem da partitura): `<details class="ev-group">` fechado por padrão com título **`Conferir e corrigir compassos`** e resumo à direita (ex.: `16 compassos · 2 avisos` ou `Conferido por você`).
  2. Ao abrir:
     - **Faixa de pílulas por compasso:** `C0` (anacruse), `C1`, `C2`, ..., `C16`. Compassos com aviso do validador exibem um ponto/marcação âmbar (`--ev-inferencia`) e o texto do aviso logo abaixo ao serem selecionados.
     - **Botões do compasso selecionado (`>= 44px`):**
       - **`Tocar este compasso`** (toca só aquele compasso) · **`Repetir compasso`** (loop curto enquanto o Fabio olha a imagem e ajusta!) · **Seletor de voz** (`Melodia` | `Baixo` | `Contralto` | `Tenor` — só mostra vozes presentes) · **`Seção: Estrofe / Coro`**.
     - **Lista compacta das notas daquele compasso:** cada linha exibe índice, nome da nota em português (`Sol4`, `Fá♯4` ou `Pausa`), duração (`1 t`) e 4 controles táteis diretos:
       - `↓` (`−1` semitom — chama `previewHarpaNote` na hora!)
       - `↑` (`+1` semitom — chama `previewHarpaNote` na hora!)
       - Seletor rápido de duração (`¼`, `½`, `¾`, `1`, `1½`, `2`, `3`, `4` batidas)
       - `×` (apagar nota ou transformar em pausa)
     - Botão **`+ Adicionar nota`** no fim do compasso + barra de soma ao vivo (`Soma: 4,0 / 4,0 batidas ✓` em `--ev-fato` ou `3,5 / 4,0 ⚠` em `--ev-inferencia`).
     - Rodapé da gaveta:
       - **`Salvar correção`** (revalida, salva no IndexedDB com `origem: 'usuario'`, `fonte: 'conferido por você'`, fecha ou confirma com toast curto);
       - **`Desfazer alterações`** (restaura antes da edição atual);
       - **`Exportar MIDI (.mid)`**: gerador SMF Type 1 puro em JS (~90 linhas em `harpa-score-editor.js` ou helper interno, ticks = `480` por semínima, tempo meta event + 1 trilha por voz SATB com programa GM `19` Church Organ ou `0` Acoustic Grand Piano conforme o timbre selecionado). Baixa/salva o arquivo `Harpa_NNN_Titulo.mid` via download/Capacitor Filesystem em `EstudoBiblico/Exportacoes/` (com aviso do caminho salvo).
- **Critério de aceite:** alterar uma nota toca o novo som na hora; `Repetir compasso` toca em loop limpo; salvar grava no IndexedDB e sobrevive a fechar/reabrir a Harpa; `Exportar MIDI` gera bytes com cabeçalho válido `MThd` + `MTrk` (validável por script Node).

---

### Item `H5` — Acompanhamento Offline pelas Cifras (640 hinos) + Script Python de Pré-Computação (`build-harpa-musica.py`)

#### Parte 5A — Motor Local de Cifras → Acompanhamento (`www/js/formats/harpa-chord-engine.js`)
- **Objetivo:** permitir que o Fabio toque acompanhamento harmônico **100% offline e sem IA** mesmo nos **424 hinos que não têm partitura no PDF enviado** (além de usar as cifras como conferência harmônica das partituras!).
- **Lógica completa (`parseHarpaChordsFromHtml(html)`):**
  1. Verifica se o HTML do `.bok` é só imagem (`<img>` sem texto relevante de acordes): se for, devolve `{ available: false, reason: 'cifra_em_imagem' }` — **nunca inventa acordes**.
  2. Se houver texto, extrai tokens de cifras brasileiras/internacionais (`[A-G][#b]?(?:m|maj|dim|aug|sus|add)?(?:2|4|5|6|7M|7|9|11|13)?(?:\([^)]+\))?(?:\/[A-G][#b]?)?`) filtrando falsos positivos de palavras comuns em português (ex.: `"A"` isolado no meio de frase em português só conta como acorde se estiver em linha de cifras — maioria de tokens válidos ou tag/espaçamento típico de cifra!).
  3. Constrói `chordsToHarpaScoreV2(chords, { numero, compasso = '4/4', andamento = 78 })`:
     - Converte cada cifra em baixo (`b`, oitava 2–3, respeitando baixo invertido após `/`, ex.: `G/B` → baixo em `B2`) + tríade/tétrade nas vozes internas (`a`, `t`, `s` suave) usando **condução de vozes mínima** (*nearest-inversion voice leading*, mantendo notas comuns entre acordes adjacentes para soar como um organista/pianista de verdade!);
     - Infere a tonalidade principal (primeiro/último acorde mais frequente);
     - Devolve um `HarpaScoreV2` válido com `origem: 'cifra'` e `fonte: 'acompanhamento gerado das cifras do tablet (offline)'`, que toca direto no motor `harpa-audio-engine.js` com Órgão/Piano/Coral, transposição, andamento e metrônomo!
- **Integração na UI (`harpa-crista-view.js`):**
  - Na aba **Cifras** (quando `parseHarpaChordsFromHtml` retornar `available: true` com `>= 4` acordes): exibe botão compacto **"Tocar acompanhamento das cifras (offline)"** abrindo o mesmo player do H2 (com seletor de compasso `4/4` | `3/4` | `6/8`, tom e andamento)!
  - Na aba **Partitura** de um hino **sem partitura no PDF**: além do aviso honesto, se a cifra em texto estiver disponível no tablet, oferece o botão **"Tocar acompanhamento pelas cifras (offline)"** ali também!
  - Na leitura da partitura (H3): se houver cifras em texto para aquele hino, passa `cifraAcordes` para `validateHarpaScore` cruzar o baixo da partitura com os acordes da cifra.

#### Parte 5B — Script Python de Pré-Computação Offline (`scripts/build-harpa-musica.py`)
- **Objetivo:** concentrar o poder de processamento **fora do tablet** para gerar o módulo leve `HarpaMusica.ebapp` (~1–2 MB para todos os 216 hinos, entregue só na conversa — **nunca** com conteúdo no GitHub).
- **Entradas CLI:**
  - `--pdf` (PDF de partituras) + `--mapa` (mesmo JSON de `build-harpa-crista.py`) OU `--harpa-ebapp` (`HarpaCrista.ebapp` já pronto, lendo `partitura-NNN` e `letra-NNN` direto dele!);
  - `--saida` (`HarpaMusica.ebapp` ou `--injetar-em HarpaCrista.ebapp` para gerar v2 unificado);
  - `--engine` (`auto` | `homr` | `oemer` | `musicxml-dir` — também aceita uma pasta de arquivos `.musicxml`/`.mxl`/`.mid` já convertidos por qualquer OMR desktop ou domínio público verificado, empacotando em `musica-NNN` no esquema v2!);
  - `--dpi 300`, `--hinos 1-216` (suporte a retomada por checkpoint JSON para processar em lotes sem perder nada).
- **Pipeline interno do script:**
  1. Renderiza/extrai em alta resolução (300 DPI), aplica limpeza de fundo/bleed-through (Pillow/NumPy, limiar adaptativo) e detecta/recorta sistemas individuais;
  2. Executa o motor escolhido (`homr`/`oemer` se presente no ambiente, ou converte arquivos MusicXML/MIDI já prontos em `--musicxml-dir` com `music21` ou parser XML padrão da stdlib Python — **sem exigir biblioteca pesada para o modo `musicxml-dir`**!);
  3. Converte cada hino para o **esquema v2 exato** (`musica-NNN`), executa a mesma validação matemática do `H1` (soma de compasso, armadura, sílabas da letra) e grava no `manifesto` do módulo o relatório honesto de cobertura (`hinosOk`, `hinosComAvisos`, `hinosPendentes`, fonte e licença);
  4. Escreve `HarpaMusica.ebapp` (`Details` + `EbAppMeta` + `EbDados` com `manifesto`, `indice-musica`, `musica-NNN`), tamanho típico ~1–2 MB!

---

## 5. O Que NÃO Alterar (Guardrails Obrigatórios)

1. **Zero conteúdo da Harpa no repositório GitHub** (nenhum JSON com letra, imagem, cifra ou notas de hinos; nenhum `.ebapp` com conteúdo da Harpa commitado).
2. **Arquivos do Fabio sempre somente leitura** (`HarpaCrista.ebapp`, `HARPACRISTA-cifrada.bok.mybible`).
3. **Zero biblioteca pesada ou SoundFont no APK** (nenhum `.sf2`, `.mp3`, `.wasm` de OMR ou pacote npm gigante adicionado ao `www/`).
4. **Não quebrar `findHarpaCifrada` nem o diagnóstico de cifras** recém-corrigido em `701930c`.
5. **Não mexer na aba Letra, na lista/busca 1–640 nem no pré-voo atual da Harpa** (e não adicionar `HarpaMusica` como módulo obrigatório no `preflight.js`, evitando aviso falso enquanto o Fabio não instalar esse módulo opcional).
6. **Chaves de API nunca em código, cache ou erro copiável.**
7. **Manter todos os padrões da Auditoria de Frontend (1–8):** tokens `--fs-1..5`, `--radius-card/pill`, `--ev-fato/inferencia/modelo`, grupos recolhíveis nascendo fechados, pílulas `.is-active`, botões táteis `>= 40–44px`, erro em pt-BR copiável, `node --check` em todos os arquivos tocados e captura headless 800×1280 nos temas claro e escuro.
