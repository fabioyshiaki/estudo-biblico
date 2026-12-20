# Plano Mestre — Fase 3: 9 Novas Ferramentas Escolhidas pelo Fabio (Itens 8, 9, 11, 12, 14, 16, 19, 20 e 22)

**Autor (arquitetura, lógica, layout e organização):** Antigravity  
**Executor:** Zé (Muse)  
**Data:** 19/12/2026  
**Base verificada na `main`:** `58dc29b`  
**Posição na fila:** **APÓS concluir integralmente a fila `EE-1` → `EE-9`** (`docs/plano-melhorias-estudo-estudio.md`).  
**Regra obrigatória:** `.agent/skills/arquitetura-modular/SKILL.md` — **1 lote = 1 commit funcional na `main`**, **3 a 5 arquivos por lote**, separação rigorosa das 5 camadas (`domain/`, `contracts/`, `adapters/`, `state/`, `ui/`), validação completa antes de passar ao próximo lote.

---

## 1. Regras Globais de Layout, Montagem e Não-Quebra

Todos os 9 recursos abaixo seguem rigorosamente os contratos visuais e arquiteturais aprovados pelo Fabio no **Go Bible**:

1. **Padrão visual de referência — Festas (`vs-card`):**
   - Cartões limpos `.vs-card` com borda esquerda colorida com significado (`4px solid <cor>`), categoria em maiúsculas pequenas (`12px`, `font-weight: 700`), pílulas totalmente arredondadas com `is-active` (nunca `on`), controles proporcionais, **sem caixas dentro de caixas**, **sem ícones coloridos ao lado de texto sóbrio**, **sem botão "Mostrar mais"** (sempre rolagem infinita por sentinela + marcador `"Fim da lista"`).
   - Grupos recolhíveis (`<details class="ev-group">`) **nascem fechados**, com resumo/contagem no título.
   - **Piso tipográfico ≥ 12px** (`var(--fs-1, 12px)`), foco acessível `:focus-visible` (`var(--focus-ring)`), suporte integral aos **5 temas** (`paper`, `sepia`, `dark`, `midnight`, `oled` via tokens de `tokens.css` e `[data-theme-mode="dark"]`).
   - **Nunca alterar `visual-studio-feasts.js`** nem o layout **D4 aprovado da `Lousa Caneta`** (`exegesis-stylus-canvas.js`).
2. **Barra superior unificada de 2 caixas:**
   - Ferramentas do **Estúdio Visual** (`#8`, `#9`, `#11`, `#12`) usam obrigatoriamente o contrato `docked / registerTopControls / syncTopControls` (2.ª caixa guarda filtros principais/resumo; corpo nunca repete barra de topo).
   - Ferramenta do **Estudo** (`#19 Mural Visual`) usa a 1.ª caixa (*Escrita → Mural Visual*) e 2.ª caixa (passagem vinculada + menu de pranchas/cartões).
   - Ferramentas da **Biblioteca** (`#14`, `#16`), **Mapas** (`#22`) e **Tela/Abas** (`#20`) entram exatamente nos pontos naturais já existentes, sem barra extra nem botão perdido.
3. **Sem popup e 100% Read-Only:**
   - Clique em referência bíblica abre na Bíblia pela regra do painel (`onNavigateVerse` / `app:open-bible`), nunca popup.
   - Versão bíblica de exibição é sempre escolhível (`comparison-version-picker.js`), **nunca** ARC fixa.
   - Nenhum arquivo original do usuário (`.mybible`, `.ebapp`, PDF, EPUB) é modificado. Tudo criado pelo usuário (`#14` cache de índice, `#16` estantes, `#19` murais, `#20` mesas salvas) fica em IndexedDB/`localStorage` próprios e entra no backup consolidado (`google-drive-backup-service.js`).
4. **Selo de evidência e terminologia:**
   - Sempre exibir **"Texto Original"** na interface (nunca "MACULA").
   - Dados históricos/geográficos debatidos trazem selo honesto `Fato` / `Inferência` / `Modelo` (`evidence-ui.js`).
   - Erros sempre em pt-BR amigável (`sanitizeUserMessage`); detalhe técnico só no log/bloco copiável.
5. **Pré-voo (`www/js/core/preflight.js`):**
   - Toda nova aba do Estúdio Visual (`harmonia-at`, `linha-teologica`, `oracoes-canticos`, `aliancas-promessas`) e toda nova aplicação do Estudo (`mural-visual`) deve ser registrada no `preflight.js` e validada em abertura sem erro.

---

## 2. Fila Oficial da Fase 3 (`F3-1` → `F3-12`)

| Status | Lote | Item do Fabio | Escopo | Arq. | Commit |
| :---: | :---: | :---: | :--- | :---: | :---: |
| [x] | **F3-1** | **#8** | Harmonia do AT — domínio + catálogo completo de relatos paralelos do AT + motor de comparação textual | 4 | `3e788b2` |
| [x] | **F3-2** | **#8** | Harmonia do AT — tela visual lado a lado + registro no Estúdio Visual + `preflight.js` | 4 | `b1bf2db` |
| [x] | **F3-3** | **#9** | Linha do Tempo Teológica de um Tema — motor de cruzamento canônico + tela horizontal + registro | 5 | `0186cf4 + 191d3b4` |
| [x] | **F3-4** | **#11** | Catálogo de Orações, Discursos e Cânticos — domínio/catálogo + tela padrão Festas + pontes Mapa/Retórica | 5 | `64d62fa` |
| [x] | **F3-5** | **#12** | Painel de Alianças e Promessas — domínio/catálogo (6 grandes alianças + 6 outras/renovações) + tela + elo Genealogia/Profecias/Linha Teológica | 5 | `117f625` |
| [x] | **F3-6** | **#14** | Índice Automático de Versículos do Livro (PDF/EPUB) — extrator incremental + cache IndexedDB + gaveta no leitor | 5 | `149901a` |
| [x] | **F3-7** | **#16** | Estantes e Coleções Temáticas da Biblioteca — store IndexedDB + backup consolidado + ação no cartão do livro | 4 | `8badb5f` |
| [x] | **F3-8** | **#16** | Estantes da Biblioteca — interface no menu 1.ª caixa, cartão de progresso, fila de leitura e filtro | 4 | `6c4db20` |
| [x] | **F3-9** | **#19** | Mural Visual de Estudo (Quadro Amplo com Cartões + Caneta) — store + tela + registro no Estudo (*Escrita*) | 5 | `48386a9` |
| [x] | **F3-10** | **#20** | "Mesas de Estudo" Salvas — snapshot/restauração de abas, tela dividida, passagem, livro e estudo + UI no `⋮`/Abas | 6 | `43b5218` |
| [x] | **F3-11** | **#22** | Viagens e Rotas Bíblicas Guiadas — catálogo completo das **42 viagens/rotas** + motor de etapas/terreno | 5 | `f25ab7f` |
| [x] | **F3-12** | **#22** | Viagens e Rotas Bíblicas Guiadas — tela passo a passo sobre o Mapa + desenho animado/focado + menu `⋮` Mapas | 4 | `d0421c3` |

*(12 lotes curtos, 4–5 arquivos por lote, 100% aderente à skill `arquitetura-modular`.)*

---

## 3. Projeto Completo: Lógica, Layout, Organização e Montagem por Item

---

### ITEM #8 — Harmonia do Antigo Testamento (Relatos Paralelos) — Lotes `F3-1` e `F3-2`

#### Onde mora e como abre
- **Estúdio Visual** → categoria **Referências, Catálogos e Fontes** → **`Harmonia do AT`** (`id: 'harmonia-at'`).
- Atalho contextual discreto dentro de `Harmonia` (Evangelhos): botão `"Ver Harmonia do AT"` (via `onOpenTab('harmonia-at')`).

#### Layout e Organização Visual (Legion Y700 — `800×1280` e `1280×800`)
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ [ 1ª Caixa: Harmonia do AT ▾ ]   [ 2ª Caixa: Todos · Versão: ARC ▾ ]    │
├─────────────────────────────────────────────────────────────────────────┤
│ Chips de grupo (1 linha com rolagem horizontal se preciso):             │
│ (Todos · 48) (Reis × Crônicas) (Lei: Êx × Dt) (Salmos × Históricos)    │
│ (Profetas × Reis) [ 🔍 Buscar relato ou livro… ]                        │
├─────────────────────────────────────────────────────────────────────────┤
│ ┌─ Cartão .vs-card (borda esquerda por grupo) ────────────────────────┐ │
│ │ REIS × CRÔNICAS · [Fato]                    [Modo: Lado a lado ▾]   │ │
│ │ Transferência da Arca para Jerusalém                                │ │
│ │ [ 2Sm 6:1–23 ]   ×   [ 1Cr 13:1–14; 15:1–16:3 ]                     │ │
│ │ ▸ 12 diferenças lexicais · Exclusivo em Crônicas: lista de levitas  │ │
│ │                                                                     │ │
│ │ (Ao tocar no cartão, expande comparação real na versão escolhida:)  │ │
│ │ ┌──────────────────────────┐  ┌──────────────────────────┐          │ │
│ │ │ 2 Samuel 6 (versão X)    │  │ 1 Crônicas 13 e 15       │          │ │
│ │ │ Texto real do módulo...  │  │ Texto real do módulo...  │          │ │
│ │ │ [trecho exclusivo: suave]│  │ [acréscimo destaque]     │          │ │
│ │ └──────────────────────────┘  └──────────────────────────┘          │ │
│ │ [Abrir 2Sm 6 na Bíblia]  [Abrir 1Cr 13 na Bíblia]                   │ │
│ └─────────────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────────────┘
```
- **Paisagem (`1280×800`):** as duas colunas de texto bíblico ficam lado a lado (`grid-template-columns: 1fr 1fr`).
- **Retrato (`800×1280`):** empilha as colunas verticalmente (ou alterna por pílula `Lado a lado` / `Empilhado` se o usuário preferir) com zero overflow horizontal.
- **2.ª caixa (quando acoplado):** seletor de versão de comparação (`comparison-version-picker.js`), filtro de grupo e opção `"Destacar diferenças"` (liga/desliga destaque por palavras exclusivas de cada coluna).

#### Arquitetura e Lógica (5 camadas)
- **`F3-1` (4 arquivos):**
  1. `www/js/domain/ot-harmony-catalog.js` — catálogo estruturado puro com ~48–55 grandes relatos paralelos do AT organizados em 5 grupos:
     - `reis-cronicas`: criação/genealogias, Saul em Gilboa (`1Sm 31 × 1Cr 10`), Davi rei (`2Sm 5 × 1Cr 11`), Arca (`2Sm 6 × 1Cr 13/15–16`), Aliança Davídica (`2Sm 7 × 1Cr 17`), guerras de Davi, censo (`2Sm 24 × 1Cr 21`), sabedoria/Templo/dedicação de Salomão (`1Rs 3–10 × 2Cr 1–9`), divisão do reino (`1Rs 12 × 2Cr 10`), Asa, Josafá, Joás, Uzias, Acaz, Ezequias, Manassés, Josias, queda de Jerusalém (`2Rs 24–25 × 2Cr 36`).
     - `lei`: Dez Mandamentos (`Êx 20:1–17 × Dt 5:6–21`), festas (`Êx 23 × Lv 23 × Nm 28–29 × Dt 16`), leis de escravos/cidades de refúgio/dízimos, cântico e bênçãos.
     - `salmos-historicos`: `2Sm 22 × Sl 18`, `1Cr 16:8–36 × Sl 105/96/106`, `Sl 14 × Sl 53`, `Sl 40:13–17 × Sl 70`, `Sl 57:7–11 + 60:5–12 × Sl 108`.
     - `profetas-reis`: Senaqueribe e doença de Ezequias (`2Rs 18–20 × Is 36–39 × 2Cr 32`), queda de Jerusalém (`2Rs 25 × Jr 52 × Jr 39`), visão das nações (`Is 2:2–4 × Mq 4:1–3`), oráculo contra Edom (`Ob 1–9 × Jr 49:7–22`).
     - `esdras-neemias`: lista dos repatriados (`Ed 2 × Ne 7`).
     Cada entrada traz `{ id, group, title, note, columns: [{ refLabel, book, chapter, startVerse, endVerse }] }`.
  2. `www/js/domain/ot-harmony-diff.js` — algoritmo puro de comparação lexical entre duas listas de versículos (tokenização normalizada sem acento/pontuação, stopwords pt-BR filtradas, identificação de termos compartilhados vs exclusivos de cada relato e cálculo honesto de % de sobreposição lexical — rotulado com selo `Modelo`).
  3. `www/js/formats/ot-harmony-service.js` — adaptador que lê os versículos reais das colunas na Bíblia escolhida pelo usuário (`readChapterPlainVerses` / `comparison-version-picker.js`), nunca embutindo texto bíblico no código.
  4. `www/js/ui/visual-studio-ot-harmony.js` (esqueleto inicial ou criação completa no `F3-2` — manter `F3-1` puro de domínio/serviço + testes self-test, e `F3-2` para UI + registro!).
- **`F3-2` (4 arquivos):**
  1. `www/js/ui/visual-studio-ot-harmony.js` — UI completa com `preservedViewState('ot-harmony')`, `createVerseTextLoader`, `createSentinelTracker`, rolagem infinita, 2.ª caixa e destaque opcional de diferenças.
  2. `www/js/ui/visual-studio-registry.js` — adicionar `{ id: 'harmonia-at', label: 'Harmonia do AT', hint: 'Reis × Crônicas e paralelos do AT', category: 'referencias', plugin: true, staticCurated: true }`.
  3. `www/js/ui/visual-studio-modal.js` — registrar `harmonia-at` em `TAB_MOUNTS`.
  4. `www/js/core/preflight.js` — adicionar `['harmonia-at', 'Estúdio Visual · Harmonia do AT']` nos `navSteps`.

---

### ITEM #9 — Linha do Tempo Teológica de um Tema — Lote `F3-3` (5 arquivos)

#### Onde mora e como abre
- **Estúdio Visual** → categoria **Texto, Língua e Discurso** → **`Linha Teológica`** (`id: 'linha-teologica'`).

#### Layout e Organização Visual
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ [ 1ª Caixa: Linha Teológica ▾ ]   [ 2ª Caixa: Tema: Aliança · ARC ▾ ]   │
├─────────────────────────────────────────────────────────────────────────┤
│ Temas prontos (pílulas) + Campo livre (qualquer palavra ou Strong):     │
│ (Aliança) (Sacrifício) (Espírito) (Reino) (Messias) (Graça) (Templo)   │
│ (Justiça) (Ressurreição) (Pastoreio)  [ 🔍 Digitar tema ou H1285/G1242 ]│
├─────────────────────────────────────────────────────────────────────────┤
│ FAIXA HORIZONTAL CANÔNICA (7 blocos com barra proporcional + contagem): │
│ ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐ ┌───┐ │
│ │Pentat. │→│Histór. │→│Poétic. │→│Profet. │→│Evang.  │→│Epíst.  │→│Ap.│ │
│ │ 84 occ │ │ 62 occ │ │ 31 occ │ │ 95 occ │ │ 12 occ │ │ 44 occ │ │ 3 │ │
│ │ █████  │ │ ████   │ │ ██     │ │ ██████ │ │ █      │ │ ███    │ │ ▏ │ │
│ └────────┘ └────────┘ └────────┘ └────────┘ └────────┘ └────────┘ └───┘ │
│ (Tocar num bloco filtra a lista abaixo para aquela época canônica!)     │
├─────────────────────────────────────────────────────────────────────────┤
│ Grupos recolhíveis (nascem fechados com contagem):                      │
│ ▸ Texto Original — ocorrências por época (331 · Fato)                   │
│ ▸ Tópicos de Nave correspondentes (14 · Modelo)                         │
│ ▸ Profecias e cumprimentos ligados (9 · Modelo)                         │
│ ▸ 613 Mandamentos relacionados (11 · Fato)                              │
└─────────────────────────────────────────────────────────────────────────┘
```
- **Interatividade:** tocar em qualquer um dos 7 blocos canônicos (*Pentateuco*, *Históricos*, *Poéticos/Sabedoria*, *Profetas*, *Evangelhos/Atos*, *Epístolas*, *Apocalipse*) destaca aquele bloco (`is-active`) e filtra as passagens abaixo com pílulas clicáveis (abrindo na Bíblia sem popup) e prévia do texto na versão escolhida.

#### Arquitetura e Lógica (`F3-3` — 5 arquivos)
1. `www/js/domain/theological-timeline-domain.js` — 7 faixas canônicas exatas (`CANON_ERAS` mapeando livros 1–66) + 12 temas curados com seus códigos Strong reais de AT e NT (ex.: Aliança `H1285` + `G1242`; Espírito `H7307` + `G4151`; Reino `H4438/H4467` + `G932`; Sacrifício `H2077/H5930` + `G2378`; Graça `H2580/H2617` + `G5485`; Templo `H1964/H4720` + `G3485/G2411`; Messias/Ungido `H4899` + `G5547`; Justiça `H6664/H6666` + `G1343`; Pastor `H7462` + `G4166`; Ressurreição `H2421/H6965` + `G386`; Santidade `H6944` + `G40`; Redenção `H1350/H6299` + `G629/G3085`) + algoritmo puro de agrupamento canônico.
2. `www/js/formats/theological-timeline-service.js` — consulta **100% offline** os módulos já instalados no tablet via `Promise.allSettled` (degradação independente: se um módulo faltar, os outros funcionam!):
   - `macula-service.js` (ocorrências por código Strong ou busca lexical);
   - `ebapp.js` → `nave-topicos`, `profecias`, `mandamentos613`.
3. `www/js/ui/visual-studio-theological-timeline.js` — tela completa com faixa horizontal navegável (com rolagem horizontal segura), 2.ª caixa, `preservedViewState`, `createVerseTextLoader` e `createSentinelTracker`.
4. `www/js/ui/visual-studio-registry.js` + `www/js/ui/visual-studio-modal.js` (nota: se somar `preflight.js` daria 6 — então **colocar `theological-timeline-domain.js` + `theological-timeline-service.js` em um único módulo de serviço limpo OU incluir `preflight.js` junto no `F3-5`! Melhor ainda:** `theological-timeline-service.js` (regras + serviço enxuto), `visual-studio-theological-timeline.js`, `visual-studio-registry.js`, `visual-studio-modal.js`, `preflight.js` = **exatamente 5 arquivos**!).

---

### ITEM #11 — Catálogo de Orações, Discursos e Cânticos da Bíblia — Lote `F3-4` (5 arquivos)

#### Onde mora e como abre
- **Estúdio Visual** → categoria **Referências, Catálogos e Fontes** → **`Orações e Cânticos`** (`id: 'oracoes-canticos'`).

#### Layout e Organização Visual (100% padrão Festas `.vs-card`)
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ [ 1ª Caixa: Orações e Cânticos ▾ ]   [ 2ª Caixa: Todos · AT/NT · ARC ▾ ]│
├─────────────────────────────────────────────────────────────────────────┤
│ Pílulas de tipo (cores semânticas distintas):                           │
│ (Todos) (Orações) (Discursos e Sermões) (Cânticos e Hinos)              │
│ [ 🔍 Buscar por personagem, tema, livro ou ocasião… ]                   │
├─────────────────────────────────────────────────────────────────────────┤
│ ┌─ .vs-card (borda esquerda: azul Oração / âmbar Discurso / verde Hino)┐│
│ │ CÂNTICO · AT · [Fato]                                  [ Êx 15:1–18 ] ││
│ │ Cântico de Moisés e Miriã junto ao Mar Vermelho                       ││
│ │ Quem fala: Moisés e os filhos de Israel · Para: Deus                  ││
│ │ Local: Mar Vermelho · Contexto: Celebração logo após a travessia      ││
│ │ ▸ Ler passagem (versão escolhida)   ▸ Estrutura / Pontos principais   ││
│ │ [Abrir na Bíblia]  [Ver local no Mapa]  [Estrutura Retórica]          ││
│ └─────────────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────────────┘
```
- **Paisagem (`1280×800`):** grade de 2 colunas de cartões `.vs-card`; **Retrato (`800×1280`):** 1 coluna limpa.
- **2.ª caixa:** filtro de tipo (*Todos / Orações / Discursos / Cânticos*), testamento (*Todos / AT / NT*) e versão de comparação (`comparison-version-picker.js`).

#### Arquitetura e Lógica (`F3-4` — 5 arquivos)
1. `www/js/domain/prayers-speeches-songs-catalog.js` — catálogo curado completo (~75–90 registros reais com selo `Fato`, cobrindo AT e NT):
   - **Orações (~30):** intercessão de Abraão por Sodoma (Gn 18), Jacó em Peniel (Gn 32), Moisés no Sinai (Êx 32–33), Ana (1Sm 1–2), Davi após a aliança (2Sm 7), dedicação do Templo por Salomão (1Rs 8), Elias no Carmelo (1Rs 18), Ezequias (2Rs 19), Esdras (Ed 9), Neemias (Ne 1 e 9), Daniel (Dn 9), Jonas (Jn 2), Habacuque (Hc 3), Pai-Nosso (Mt 6), Oração Sacerdotal de Jesus (Jo 17), Getsêmani (Mt 26), Igreja perseguida (At 4), Estêvão (At 7), orações de Paulo (Ef 1, Ef 3, Fp 1, Cl 1).
   - **Discursos e Sermões (~25):** discursos finais de Moisés (Dt 1–30), despedida de Josué (Js 24), Samuel (1Sm 12), sermão do Templo de Jeremias (Jr 7), Sermão do Monte (Mt 5–7), Parábolas do Reino (Mt 13), Discurso do Pão da Vida (Jo 6), Discurso do Cenáculo (Jo 13–16), Sermão Profético (Mt 24–25), Pedro no Pentecostes (At 2) e no Pórtico de Salomão (At 3), defesa de Estêvão (At 7), Paulo em Antioquia da Pisídia (At 13), Areópago em Atenas (At 17), despedida aos presbíteros em Mileto (At 20), defesa perante Agripa (At 26).
   - **Cânticos e Hinos (~25):** Cântico do Mar (Êx 15), Cântico de Moisés (Dt 32), Cântico de Débora (Jz 5), Cântico de Ana (1Sm 2), Lamento de Davi por Saul e Jônatas (2Sm 1), Cântico de Davi (2Sm 22), Cântico da Vinha (Is 5), Cântico de Ezequias (Is 38), Magnificat de Maria (Lc 1:46–55), Benedictus de Zacarias (Lc 1:68–79), Nunc Dimittis de Simeão (Lc 2:29–32), Hino Cristológico de Filipenses (Fp 2:6–11), Hino de Colossenses (Cl 1:15–20), Hino de 1 Timóteo (1Tm 3:16), Cânticos do Trono e do Cordeiro em Apocalipse (Ap 4, 5, 11, 15, 19).
   - Cada item traz `{ id, kind: 'oracao'|'discurso'|'cantico', testament, title, speaker, audience, placeName, occasion, outline: [...], book, chapter, startVerse, endVerse }`.
2. `www/js/ui/visual-studio-prayers-songs.js` — tela padrão Festas com busca sem acento, rolagem infinita, leitura sob demanda do trecho na Bíblia escolhida (`createVerseTextLoader`), botão `"Abrir na Bíblia"`, `"Ver local no Mapa"` (dispara `app:open-maps` com `placeName` quando há lugar) e `"Estrutura Retórica"` (`onOpenTab('estrutura-retorica', { book, chapter, verse })`).
3. `www/js/ui/visual-studio-registry.js` — registrar `oracoes-canticos`.
4. `www/js/ui/visual-studio-modal.js` — montar `oracoes-canticos`.
5. `www/js/core/preflight.js` — adicionar `['oracoes-canticos', 'Estúdio Visual · Orações e Cânticos']`.

---

### ITEM #12 — Painel de Alianças e Promessas Bíblicas — Lote `F3-5` (5 arquivos)

#### Onde mora e como abre
- **Estúdio Visual** → categoria **Referências, Catálogos e Fontes** → **`Alianças e Promessas`** (`id: 'aliancas-promessas'`).

#### Layout e Organização Visual
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ [ 1ª Caixa: Alianças e Promessas ▾ ]   [ 2ª Caixa: Todas · ARC ▾ ]      │
├─────────────────────────────────────────────────────────────────────────┤
│ Linha visual de progressão das Grandes Alianças (pílulas clicáveis):    │
│ (Todas) (1. Adâmica) (2. Noética) (3. Abraâmica) (4. Mosaica)           │
│ (5. Davídica) (6. Nova Aliança) (Outras alianças)                       │
├─────────────────────────────────────────────────────────────────────────┤
│ ┌─ .vs-card (borda esquerda colorida por aliança) ────────────────────┐ │
│ │ GRANDE ALIANÇA · INCONDICIONAL / PROMESSA · [Fato]    [ Gn 12:1–3 ] │ │
│ │ Aliança Abraâmica                                                   │ │
│ │ Mediador/Beneficiário: Abraão e descendência · Sinal: Circuncisão   │ │
│ │ Passagens-chave: [Gn 12:1–3] [Gn 15:1–21] [Gn 17:1–14] [Gl 3:16]   │ │
│ │                                                                     │ │
│ │ ▸ Promessas e termos centrais (4 itens)                             │ │
│ │ ▸ Cumprimento e ecos no NT (6 referências)                          │ │
│ │ ▸ Profecias ligadas no módulo Profecias (carregado sob demanda)     │ │
│ │ [Abrir texto na Bíblia]  [Ver na Genealogia]  [Linha Teológica]     │ │
│ └─────────────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────────────┘
```
- Cada cartão diferencia claramente o que é texto bíblico direto (`Fato`) de classificação teológica tradicional como "condicional/incondicional" (`Modelo`).

#### Arquitetura e Lógica (`F3-5` — 5 arquivos)
1. `www/js/domain/covenants-catalog.js` — catálogo estruturado das **6 grandes alianças bíblicas** (Adâmica/Protoevangelho Gn 3:15, Noética Gn 9, Abraâmica Gn 12/15/17, Mosaica/Sinaítica Êx 19–24 + renovação em Moabe Dt 29, Davídica 2Sm 7/Sl 89, Nova Aliança Jr 31:31–34 / Ez 36 / Lc 22:20 / Hb 8–10) + **seção de alianças secundárias/pessoais** (Fineias Nm 25, Jônatas e Davi 1Sm 18, aliança do sal Nm 18:19, renovações de Josias e Neemias), com mediador, sinal físico, termos, passagens-chave, pessoa ligada (`personQuery` para abrir em Pessoas e Genealogia) e termos de cruzamento com `Profecias_PT_ARC` (`loadEbAppJson('profecias', 'dados')`).
2. `www/js/ui/visual-studio-covenants.js` — tela visual limpa com faixa de progressão, cartões `.vs-card`, grupos recolhíveis nascendo fechados, leitura real na Bíblia escolhida (`comparison-version-picker.js`), atalho para `Linha Teológica` (`onOpenTab('linha-teologica')`) e `Pessoas e Genealogia` (`app:open-people`).
3. `www/js/ui/visual-studio-registry.js` — registrar `aliancas-promessas`.
4. `www/js/ui/visual-studio-modal.js` — montar `aliancas-promessas`.
5. `www/js/core/preflight.js` — adicionar `['aliancas-promessas', 'Estúdio Visual · Alianças e Promessas']`.

---

### ITEM #14 — Índice Automático de Versículos de cada Livro (PDF/EPUB) — Lote `F3-6` (5 arquivos)

#### Onde mora e como abre
- Dentro do **leitor da Biblioteca** (`library-reader-view.js`): botão discreto **`Versículos`** na barra do leitor (ao lado de *Sumário* e *Marcações*, abrindo uma gaveta lateral idêntica às gavetas de `library-reader-panels.js`, sem criar popup novo!).

#### Layout e Organização Visual (Gaveta lateral no leitor PDF/EPUB)
```text
┌─────────────────────────────────────────────┐
│ Índice de Versículos do Livro        [ ✕ ]  │
│ [ 🔍 Filtrar livro ou passagem (ex.: Rm 8) ]│
├─────────────────────────────────────────────┤
│ Status (1ª vez):                            │
│ ▓▓▓▓▓▓▓▓░░░░░  Analisando pág. 142 de 310…  │
│ [Pausar]  (fica salvo em cache neste livro) │
├─────────────────────────────────────────────┤
│ Resumo: 184 referências em 26 livros        │
│ [Ordenar: Ordem bíblica ▾] [Reindexar]      │
├─────────────────────────────────────────────┤
│ ▸ Romanos (34 citações)                     │  ← nasce fechado!
│ ▾ Romanos (34 citações)                     │  ← ao abrir:
│   Rm 8:1   → [p. 18] [p. 74] [p. 211]       │  ← toque pula para a pág.!
│   Rm 8:28  → [p. 42] [p. 118] [p. 205]      │
│   [Abrir Rm 8:28 na Bíblia]                 │  ← abre pela regra do painel!
│ ▸ Hebreus (21 citações)                     │
│ ▸ Salmos (19 citações)                      │
└─────────────────────────────────────────────┘
```
- **Regra de performance (Legion Y700, PDFs grandes de 500+ páginas):**
  - Nunca travar a leitura! A varredura roda em **lotes assíncronos pequenos** (ex.: 5 páginas/capítulos por ciclo com `setTimeout(0)` entre lotes), com botão **Pausar/Cancelar**, e exibe os versículos encontrados **em tempo real** conforme varre.
  - Assim que conclui (ou pausa com progresso parcial), salva o índice em IndexedDB próprio (`gobible_book_verse_index_v1`, chaveado por `book.path` + `size/mtime`) — na próxima abertura do livro, o índice abre **instantaneamente em 0 ms**!
  - Para PDFs escaneados sem camada de texto, exibe estado vazio honesto: *"Este PDF ainda não tem camada de texto pesquisável. Passe pelo Organizador (OCR local) para indexar as referências."*

#### Arquitetura e Lógica (`F3-6` — 5 arquivos)
1. `www/js/domain/book-verse-index-parser.js` — extrator puro de referências bíblicas (reaproveitando o catálogo `CANON_BOOKS` e padrões PT/EN/ES já testados em `bible-refs.js`), agregando ocorrências em `{ byBook: [{ bookId, bookName, totalHits, refs: [{ refKey, label, chapter, verse, locations: [{ pageOrChapter, label }] }] }] }`.
2. `www/js/formats/book-verse-index-service.js` — banco IndexedDB `gobible_book_verse_index_v1` (get/save/clear + invalidação automática se o arquivo mudar) + runner incremental cancelável (`scanBookVerseIndex({ book, readPdfPageText, readEpubChapterText, onProgress, isCancelled })`) usando estritamente leitura Read-Only já existente em `library-service.js`.
3. `www/js/ui/library-reader-verse-index-drawer.js` — gaveta lateral seguindo exatamente o estilo de `library-reader-panels.js` (grupos recolhíveis por livro bíblico nascendo fechados, pílulas de página/capítulo saltando direto no leitor + atalho `"Abrir na Bíblia"` sem popup).
4. `www/js/ui/library-reader-view.js` — adicionar botão/ação `"Versículos"` na barra/menu do leitor e conectar o salto `goToPage(n)` / `goToChapter(idx)` e `onNavigateVerse`.
5. `www/js/ui/library-reader-panels.js` (ou `www/css/library.css`) — garantir estilos responsivos da gaveta nos 5 temas (`paper`, `sepia`, `dark`, `midnight`, `oled`) sem overflow horizontal.

---

### ITEM #16 — Estantes e Coleções Temáticas da Biblioteca (sem mexer nos arquivos) — Lotes `F3-7` e `F3-8`

#### Onde mora e como abre
- **Biblioteca** → **1.ª caixa** (`library-nav-dropdown.js`): nova seção **`Estantes`** (ao lado de *Pessoal*, *Pastas*, *Títulos*, *Autores*).
- **No cartão de qualquer livro** (`library-book-actions-dialog.js`): nova ação **`Adicionar à estante…`** (permite marcar 1 ou mais estantes existentes ou criar uma nova na hora).

#### Layout e Organização Visual
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ [ 1ª Caixa: Estantes · Série Romanos ▾ ]   [ 2ª Caixa: Busca / Filtros ]│
├─────────────────────────────────────────────────────────────────────────┤
│ Cabeçalho da Estante aberta (compacto, padrão sóbrio):                  │
│ ┌─────────────────────────────────────────────────────────────────────┐ │
│ │ Série Romanos · 12 livros · 4 concluídos · 3 em leitura             │ │
│ │ ▓▓▓▓▓▓░░░░░░░░░  33% da estante                                     │ │
│ │ Nota da estante: "Pesquisa para série de pregações de domingo"      │ │
│ │ [Ordenar: Ordem manual ▾]  [Editar estante]  [Exportar lista]       │ │
│ └─────────────────────────────────────────────────────────────────────┘ │
├─────────────────────────────────────────────────────────────────────────┤
│ Grade de capas / lista padrão da Biblioteca (Capa grande preservada!)   │
│ Cada livro mostra selo discreto de status na estante:                   │
│ (Na fila) · (Lendo · 42%) · (Concluído) + mover ↑/↓ na fila de leitura  │
└─────────────────────────────────────────────────────────────────────────┘
```
- **Regra de ouro:** **ZERO arquivo movido, copiado ou renomeado no disco!** Uma estante guarda apenas `{ id, name, description, color, createdAt, updatedAt, items: [{ bookPath, addedAt, order, status: 'fila'|'lendo'|'concluido', note }] }`. O mesmo livro pode estar em várias estantes ao mesmo tempo!

#### Arquitetura e Lógica (`F3-7` + `F3-8`)
- **`F3-7` (4 arquivos — Dados, Persistência, Backup e Ação no Livro):**
  1. `www/js/formats/library-shelves-store.js` — banco IndexedDB `gobible_library_shelves_v1` (CRUD completo: `listShelves`, `createShelf`, `updateShelf`, `deleteShelf`, `addBookToShelf`, `removeBookFromShelf`, `reorderShelfItems`, `getShelvesForBook`, `exportShelvesSnapshot`, `importShelvesSnapshot`). Exclusão de estante exige confirmação com o nome e **nunca** apaga nenhum livro da Biblioteca.
  2. `www/js/formats/google-drive-backup-service.js` — registrar `exportShelvesSnapshot` / `importShelvesSnapshot` no backup consolidado (mesmo padrão usado para Lousa Caneta).
  3. `www/js/ui/library-book-actions-dialog.js` — adicionar ação `"Estantes / Coleções…"` no diálogo de ações do livro (lista de estantes com checkboxes + campo rápido `"+ Nova estante"`).
  4. `www/js/ui/library-shelf-renderer.js` — exibir selo discreto de estante/fila quando estiver visualizando dentro de uma estante (sem poluir o modo **Capa grande** aprovado!).
- **`F3-8` (4 arquivos — Interface na Navegação e Tela da Estante):**
  1. `www/js/ui/library-shelves-view.js` — componente de gerenciamento de estantes (criar/renomear/excluir com confirmação, barra de progresso da estante baseada no progresso real de leitura dos livros + status manual, reordenar fila de leitura ↑/↓).
  2. `www/js/ui/library-nav-dropdown.js` — adicionar seção **`Estantes`** no menu da 1.ª caixa listando todas as estantes com contagem de livros + botão `"+ Nova estante"`.
  3. `www/js/ui/library-modal.js` — conectar filtro por estante selecionada (`state.activeShelfId`), preservando rolagem, Capa grande, busca e filtros.
  4. `www/css/library.css` — estilos limpos para cabeçalho da estante e selos de fila nos 5 temas (`paper`, `sepia`, `dark`, `midnight`, `oled`).

---

### ITEM #19 — Mural Visual de Estudo (Quadro Amplo com Cartões + Caneta) — Lote `F3-9` (5 arquivos)

#### Onde mora e como abre (ZERO risco para a Lousa Caneta D4!)
- **Estudo** → 1.ª caixa → grupo **Escrita** → **`Mural Visual`** (`id: 'mural-visual'`, logo abaixo de `Lousa Caneta`).
- **Por que aplicação irmã e NÃO reescrever `exegesis-stylus-canvas.js`?** O Fabio aprovou especificamente o layout **D4** da Lousa Caneta (*prancha limpa com pílula escura embaixo, Caneta + Texto + Borracha por traço*). Mantendo a Lousa Caneta D4 **100% intocada** e criando o **Mural Visual** ao lado, ele tem tanto o caderno rápido minimalista quanto o quadro amplo com cartões reais e setas à caneta!

#### Layout e Organização Visual (Legion Y700 + Caneta Stylus)
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ [ 1ª Caixa: Mural Visual ▾ ]     [ 2ª Caixa: Rm 8:1–8 · Murais (3) ▾ ]  │
├─────────────────────────────────────────────────────────────────────────┤
│                                                                         │
│   ┌─ Cartão Versículo (arrastável) ─┐        ╭─── seta desenhada        │
│   │ Rm 8:1 · Nenhuma condenação...  │───────►│    com caneta stylus!    │
│   │ [Abrir na Bíblia]               │        ▼                          │
│   └─────────────────────────────────┘   ┌─ Cartão Texto Original ────┐  │
│                                         │ κατάκριμα (G2631)          │  │
│        ┌─ Cartão Nota Rápida ────┐      │ substantivo · condenação   │  │
│        │ Chave do argumento:     │      │ 3x no NT (todas em Rm!)    │  │
│        │ "em Cristo Jesus"       │      └────────────────────────────┘  │
│        └─────────────────────────┘                                      │
│                                                                         │
│   [ Quadro amplo 3200×2200 com zoom pinça 40%–200% e pan 2 dedos ]      │
│                                                                         │
│       ╭───────────────────────────────────────────────────────────╮     │
│       │ (Caneta) (Seta) (Borracha) (+ Cartão) (Desfazer) (Refazer)│     │
│       ╰───────────────────────────────────────────────────────────╯     │
└─────────────────────────────────────────────────────────────────────────┘
```
- **Cartões reais que o botão `(+ Cartão)` adiciona no mural:**
  1. **Cartão de Versículo:** busca na versão de comparação escolhida (`comparison-version-picker.js`) e cola o texto real + pílula clicável.
  2. **Cartão do Texto Original:** puxa a palavra selecionada (`macSharedState.selectedToken`, com forma, lema, Strong, morfologia e glosa).
  3. **Cartão de Nota:** bloco editável com título, cor de borda semântica (azul/verde/âmbar/roxo) e texto livre.
  4. **Cartão de Referência / Mapa:** lugar bíblico (nome + coordenadas + resumo de `GeografiaBiblica`) clicável para abrir no Mapa.
- **Caneta Lenovo:** mesma rejeição de palma de 600ms, `touch-action: none`, modo `"Só caneta"` no menu, ferramenta **Seta reta/curva** além da caneta livre e borracha por traço, **exportar PNG para o Editor de Texto** (`Inserir no Estudo`).

#### Arquitetura e Lógica (`F3-9` — 5 arquivos)
1. `www/js/formats/study-mural-store.js` — banco IndexedDB `gobible_study_murals_v1`: cada mural `{ id, title, refKey, refLabel, width: 3200, height: 2200, background: 'dots'|'grid'|'blank', cards: [{ id, kind, x, y, w, color, title, body, ref, meta }], strokes: [...], arrows: [{ id, fromX, fromY, toX, toY, color, width }], updatedAt }` + `exportMuralsSnapshot`/`importMuralsSnapshot` + `studyMuralSelfTest()`.
2. `www/js/ui/exegesis-mural-view.js` — canvas vetorial interativo + camada HTML de cartões arrastáveis sincronizados com `view { scale, tx, ty }` (pan com 2 dedos ou modo Mover, zoom pinça + botões `+`/`−`/`Ajustar tudo`), desfazer/refazer (40 passos), adicionar cartões reais, exportar imagem composta (cartões + traços) para o Estudo.
3. `www/js/ui/exegesis-modal.js` — registrar `mural-visual` em `RESOURCE_TABS`, `VALID_RESOURCES`, grupo `Escrita` da 1.ª caixa e montar `mountExegesisMuralView` (sem tocar em `lousa-caneta`!).
4. `www/js/formats/google-drive-backup-service.js` — incluir `exportMuralsSnapshot` / `importMuralsSnapshot` no backup consolidado.
5. `www/js/core/preflight.js` — adicionar `['mural-visual', 'Estudo · Mural Visual']` nos `navSteps`.

---

### ITEM #20 — "Mesas de Estudo" Salvas (Trocar de Projeto em 1 Toque) — Lote `F3-10` (5 arquivos)

#### Onde mora e como abre
- **Menu `⋮` (barra superior)** → seção **Tela** (logo abaixo de *"Dividir a tela"*): **`Mesas de Estudo…`**.
- **Gerenciador de Abas** (`app-tabs-manager.js`): botão discreto **`Mesas`** no cabeçalho para salvar a sessão atual ou carregar uma mesa salva com 1 toque.

#### Layout e Organização Visual (Folha limpa / gaveta no padrão do app)
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Mesas de Estudo                                              [ ✕ ]      │
│ Salve o conjunto aberto agora e troque de projeto em 1 toque.           │
├─────────────────────────────────────────────────────────────────────────┤
│ [+ Salvar mesa atual]  (abre campo de nome: ex. "Sermão Domingo Rm 8")  │
│ Preview automático do que será guardado:                                │
│ • Tela ativa: Estudo (Texto Original) · Rm 8:1 · Bíblia: ARC            │
│ • Tela dividida: Ativa (50% / 50%) · Outro lado: Comentário Matthew H.  │
│ • Livro na Biblioteca: "Comentário de Romanos" (pág. 142)               │
│ • Estudo no editor: "Sermão: Nenhuma Condenação"                        │
├─────────────────────────────────────────────────────────────────────────┤
│ ┌─ .vs-card (borda esquerda azul) ────────────────────────────────────┐ │
│ │ MESA SALVA · 19/12/2026                                             │ │
│ │ Sermão de Domingo — Romanos 8                                       │ │
│ │ Bíblia Rm 8:1 · Tela dividida ligada · 3 abas · Estudo + PDF p. 142 │ │
│ │ [Abrir esta mesa]   [Atualizar com estado atual]   [Renomear] [🗑]  │ │
│ └─────────────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────────────┘
```
- **Regra de segurança:** abrir uma mesa salva **nunca** fecha nem interrompe tarefas em segundo plano fixas (OCR, Tradutor, Criador MySword); apenas restaura áreas, passagem, módulos ativos, tela dividida (incluindo proporção e cadeado de sincronização!), estudo/nota aberta e livro/página da Biblioteca!

#### Arquitetura e Lógica (`F3-10` — 5 arquivos)
1. `www/js/formats/study-desks-store.js` — persistência em `localStorage` (`gobible_study_desks_v1`, com snapshot incluído no backup consolidado) + contratos claros `{ id, name, createdAt, updatedAt, snapshot: { activeWorkspace, bible: { path, book, chapter, verse }, commentary: { path }, dictionary: { path, term }, exegesis: { activeResource, activeNoteId, activeStudyId }, visualStudio: { activeTab }, library: { bookPath, pageOrChapter }, split: { active, swapped, ratio, syncLocked, secondaryHashOrState }, openTabIds } }`.
2. `www/js/ui/study-desks-panel.js` — interface limpa (criar mesa com nome obrigatório, atualizar mesa existente, abrir em 1 toque, renomear, excluir com confirmação mostrando o nome, resumo claro do conteúdo de cada mesa).
3. `www/js/core/app-tabs-bridge.js` — expor `captureStudyDeskSnapshot()` e `restoreStudyDeskSnapshot(snapshot)` coordenando com `store`, `workspace-state.js` e `global-split-screen.js` (sem tocar em tarefas fixas!).
4. `www/js/ui/shell-menus.js` — adicionar item `"Mesas de Estudo"` na seção *Tela* do menu `⋮` (mesmo padrão monocromático e discreto de *"Dividir a tela"*).
5. `www/js/ui/app-tabs-manager.js` — adicionar botão discreto `"Mesas"` no cabeçalho do gerenciador de abas abrindo `study-desks-panel.js`.

---

### ITEM #22 — Viagens e Rotas Bíblicas Guiadas Passo a Passo (TODAS as 42 Viagens e Rotas da Bíblia) — Lotes `F3-11` e `F3-12`

#### Onde mora e como abre
- **Mapas e Atlas** → **menu `⋮`** → **`Viagens Guiadas`** (ao lado de *Viagem e Alcance*, *Campo de Visão* e *Água e Sobrevivência*).
- Também acessível direto pelo botão **`Modo Guiado (Passo a Passo)`** dentro da aba **Rotas** do painel lateral de Mapas (`map-routes-panel.js`).

#### Layout e Organização Visual (Sobreposto ao Mapa real no Legion Y700)
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ [ 1ª Caixa: Mapas e Atlas ▾ ]   [ 2ª Caixa: 2ª Viagem de Paulo (6/14) ] │
├─────────────────────────────────────────────────────────────────────────┤
│                                                                         │
│                   [ MAPA INTERATIVO (Leaflet / Google) ]                │
│                                                                         │
│     (1)●────(2)●────(3)●═══► (6)◉ FILIPOS  ┄┄┄┄(7)○┄┄┄(8)○             │
│     • Trecho já percorrido: linha sólida forte                          │
│     • Trecho da etapa atual: linha destacada com seta direcional        │
│     • Trecho futuro: linha tracejada suave                              │
│     • Pinos numerados (1..N); tocar em qualquer pino pula para a etapa! │
│                                                                         │
├─────────────────────────────────────────────────────────────────────────┤
│ FOLHA INFERIOR ARRASTÁVEL (alça central — recolhe sem fechar a tela):   │
│ ┌─────────────────────────────────────────────────────────────────────┐ │
│ │ 2ª VIAGEM MISSIONÁRIA DE PAULO · ETAPA 6 DE 14  · [Fato]            │ │
│ │ Filipos (Macedônia)                         [ At 16:12–40 ]         │ │
│ │ • Distância da etapa anterior (Neápolis → Filipos): ~16 km (~0,5 d) │ │
│ │ • Acumulado da viagem: ~1.420 km · Via: Terrestre (Via Egnatia)     │ │
│ │ • O que aconteceu: Conversão de Lídia junto ao rio, prisão e        │ │
│ │   conversão do carcereiro; primeira igreja fundada na Europa.       │ │
│ │                                                                     │ │
│ │ [ ◀ Etapa anterior ]  [ ▶ Próxima etapa ]  [ Ver toda a rota ]      │ │
│ │ [Abrir At 16:12 na Bíblia]  [Ver relevo em Viagem e Alcance]        │ │
│ └─────────────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────────────┘
```
- **Tela de Seleção de Viagem (ao abrir ou tocar em `"Trocar viagem"`):**
  - Campo de busca sem acento (ex.: *"Paulo"*, *"Êxodo"*, *"Davi"*, *"Elias"*, *"Via Maris"*).
  - Chips das **8 Épocas Bíblicas** (*Patriarcas*, *Êxodo e Conquista*, *Juízes e Davi*, *Reis e Profetas*, *Exílio e Retorno*, *Jesus*, *Igreja Primitiva e Paulo*, *Grandes Estradas*).
  - Cartões `.vs-card` com borda esquerda na cor da época, total de paradas, distância estimada, selo `Fato` / `Inferência` (quando a rota exata no deserto/terreno tem localizações debatidas, isso é declarado com honestidade!) e botão **`Iniciar passo a passo`**.
- **Paisagem (`1280×800`):** o cartão da etapa atual ancora como painel lateral compacto à direita (`360px`) deixando 70% da tela livre para o mapa! **Retrato (`800×1280`):** folha inferior recolhível pela alça central (mesmo comportamento já aprovado nos Mapas).

#### Catálogo Completo — TODAS as 42 Viagens e Rotas da Bíblia (`www/js/domain/biblical-journeys-catalog.js`)

Cada viagem abaixo entra no catálogo com: `id`, `eraId`, `title`, `color`, `kind` (`terrestre` | `maritima` | `mista`), `refs`, `people`, `evidence` (`Fato` ou `Inferência` para rotas com estações debatidas), `summary` e array ordenado `stops: [{ name, nameEn, lat, lng, book, chapter, verse, refLabel, mode, event, debated }]`:

##### Época 1 — Patriarcas (6 viagens)
1. **Abraão: de Ur dos Caldeus a Canaã** (`Gn 11:31–12:9`) — Ur → Harã → Siquém → Betel → Neguebe.
2. **Abraão ao Egito e Retorno a Hebrom** (`Gn 12:10–13:18`) — Neguebe → Egito → Neguebe → Betel → Manre (Hebrom).
3. **Resgate de Ló por Abraão** (`Gn 14:13–24`) — Manre (Hebrom) → Dã → Hobá (norte de Damasco) → Vale de Savé (Salém) → Hebrom.
4. **Abraão ao Monte Moriá (Isaque)** (`Gn 22:1–19`) — Berseba → Moriá (Jerusalém) → Berseba.
5. **Fuga e Retorno de Jacó (Padã-Arã)** (`Gn 28–35`) — Berseba → Betel → Harã → Gileade (Mizpá) → Maanaim → Peniel (Jaboque) → Sucote → Siquém → Betel → Belém (Efrata) → Hebrom.
6. **José Vendido e Descida de Jacó ao Egito (+ Cortejo Fúnebre)** (`Gn 37, 46, 50`) — Hebrom → Siquém → Dotã → Egito (Ón) → Gósen → retorno fúnebre por Atade até Macpela (Hebrom).

##### Época 2 — Êxodo, Deserto e Conquista (5 viagens)
7. **Fuga de Moisés para Midiã e Retorno ao Egito** (`Êx 2–4`) — Egito → Midiã → Monte Horebe/Sinai → Egito.
8. **O Êxodo e as Estações no Deserto (40 anos — Nm 33)** (`Êx 12–Nm 33`, selo `Inferência` nas estações debatidas do Sinai) — Ramessés → Sucote → Etã → Pi-Hairote/Mar Vermelho → Mara → Elim → Deserto de Sim → Refidim → Monte Sinai → Quibrote-Hataavá → Hazerote → Cades-Barneia → Monte Hor → Eziom-Geber → Ribeiro de Zerede → Arnom → Monte Nebo → Campinas de Moabe.
9. **Exploração dos 12 Espias em Canaã** (`Nm 13`) — Cades-Barneia → Neguebe → Hebrom (Vale de Escol) → Lebo-Hamate (norte) → Cades-Barneia.
10. **Conquista de Canaã por Josué (Central, Sul e Norte)** (`Js 3–18`) — Sitim → Rio Jordão → Gilgal → Jericó → Ai → Siquém (Ebal/Gerizim) → Gibeom → Aijalom → Maquedá → Libna → Laquis → Hebrom → Debir → Águas de Merom → Hazor → Siló.
11. **Ida e Retorno de Noemi e Rute** (`Rt 1`) — Belém → Campos de Moabe → Belém.

##### Época 3 — Juízes e Início da Monarquia (4 viagens)
12. **Campanha de Gideão contra os Midianitas** (`Jz 6–8`) — Ofra → Fonte de Harode → Vale de Jezreel → Bete-Sita → Jordão → Sucote → Peniel → Carcor.
13. **Percurso da Arca da Aliança até Jerusalém** (`1Sm 4–7; 2Sm 6`) — Siló → Ebenézer/Afeque → Asdode → Gate → Ecrom → Bete-Semes → Quiriate-Jearim → Casa de Obede-Edom → Jerusalém.
14. **Fugas de Davi diante de Saul** (`1Sm 19–30; 2Sm 2`) — Gibeá → Ramá → Nobe → Gate → Caverna de Adulão → Mispa de Moabe → Floresta de Herete → Queila → Zife → Maom → En-Gedi → Ziclague → Hebrom.
15. **Fuga de Davi diante de Absalão e Retorno** (`2Sm 15–19`) — Jerusalém → Ribeiro de Cedrom → Monte das Oliveiras → Baurim → Jordão → Maanaim → Floresta de Efraim → Gilgal → Jerusalém.

##### Época 4 — Reino Unido, Reino Dividido e Profetas (7 viagens)
16. **Frota de Salomão (Ofir) e Rota da Rainha de Sabá** (`1Rs 9:26–10:13`) — Jerusalém → Eziom-Geber → Mar Vermelho → Ofir; e caravana de Sabá (Arábia do Sul) → Jerusalém.
17. **Ministério e Fugas de Elias** (`1Rs 17–2Rs 2`) — Tisbe (Gileade) → Samaria → Ribeiro de Querite → Sarepta (Sidom) → Monte Carmelo → Jezreel → Berseba → Monte Horebe/Sinai → Abel-Meolá → Betel → Jericó → Além do Jordão.
18. **Ministério Itinerante de Eliseu e Rota de Naamã** (`2Rs 2–8`) — Jordão → Jericó → Betel → Monte Carmelo → Samaria → Suném → Gilgal → Dotã → Damasco.
19. **Viagem de Jonas (Fuga para Társis e Missão a Nínive)** (`Jn 1–4`) — Gate-Hefer → Jope → Mar Mediterrâneo (rumo a Társis) → Costa → Nínive.
20. **Campanha de Senaqueribe contra Judá** (`2Rs 18–19; Is 36–37`) — Nínive → Sidom → Jope → Ecrom → Laquis → Libna → Jerusalém.
21. **Jornada de Jeremias até o Egito** (`Jr 1, 39–44`) — Anatote → Jerusalém → Ramá → Mispa → Belém (Gerute-Quimã) → Tafnes (Egito).
22. **Deportações Assírias do Reino do Norte (732/722 a.C.)** (`2Rs 15:29; 17:6`) — Galileia/Samaria → Damasco → Harã → Hala → Rio Habor (Gozã) → Cidades dos Medos.

##### Época 5 — Exílio Babilônico e Retorno Persa (4 viagens)
23. **Deportações Babilônicas (605, 597 e 586 a.C. — Daniel e Ezequiel)** (`2Rs 24–25; Dn 1; Ez 1–3`) — Jerusalém → Ribla → Carquemis → Eufrates → Babilônia → Tel-Abibe (Canal Quebar).
24. **1.º Retorno do Exílio — Zorobabel e Jesua (538 a.C.)** (`Ed 1–2`) — Babilônia → Eufrates → Carquemis/Alepo → Hamate → Damasco → Jerusalém.
25. **2.º Retorno do Exílio — Esdras (458 a.C.)** (`Ed 7–8`) — Babilônia → Rio Aava → Eufrates → Síria → Jerusalém.
26. **3.º Retorno do Exílio — Neemias (445 a.C.)** (`Ne 2`) — Susã → Babilônia → Eufrates → Além-do-Rio → Jerusalém.

##### Época 6 — Vida e Ministério de Jesus (6 viagens)
27. **Nascimento, Fuga ao Egito e Retorno à Galileia** (`Mt 2; Lc 1–2`) — Nazaré → Belém → Jerusalém → Egito → Nazaré.
28. **Batismo, Tentação e Início do Ministério** (`Mt 3–4; Jo 1–4`) — Nazaré → Betânia além do Jordão → Deserto da Judeia → Caná → Cafarnaum → Jerusalém → Sicar (Samaria) → Nazaré → Cafarnaum.
29. **Ministério na Galileia e ao Redor do Mar da Galileia** (`Mt 4–14; Mc 1–6; Lc 4–9`) — Cafarnaum → Corazim → Betsaida → Naim → Magdala → Gadara/Gerasa → Genesaré → Monte das Bem-Aventuranças.
30. **Retiro ao Norte (Tiro, Sidom, Decápolis e Cesareia de Filipe)** (`Mt 15–17; Mc 7–9`) — Cafarnaum → Tiro → Sidom → Decápolis → Dalmanuta → Betsaida → Cesareia de Filipe → Monte da Transfiguração → Cafarnaum.
31. **Última Subida a Jerusalém (Pereia e Judeia)** (`Lc 9:51–19:44; Jo 11–12`) — Galileia → Samaria → Pereia → Betânia → Efraim → Jericó → Betfagé → Monte das Oliveiras → Jerusalém.
32. **Semana da Paixão e Aparições do Ressuscitado** (`Mt 26–28; Lc 24; Jo 18–21`) — Betânia → Templo → Cenáculo → Getsêmani → Casa de Caifás → Pretório → Gólgota → Túmulo → Estrada de Emaús → Mar da Galileia → Monte das Oliveiras (Ascensão).

##### Época 7 — Igreja Primitiva, Atos e Apóstolo Paulo (7 viagens)
33. **Missão de Filipe e Pedro na Judeia, Samaria e Costa** (`At 8–10`) — Jerusalém → Samaria → Estrada de Gaza → Azoto → Lida → Jope → Cesareia Marítima.
34. **Conversão de Paulo e Primeiros Anos** (`At 9, 11; Gl 1`) — Jerusalém → Damasco → Arábia → Damasco → Jerusalém → Cesareia → Tarso → Antioquia da Síria.
35. **1.ª Viagem Missionária de Paulo** (`At 13–14`) — Antioquia da Síria → Selêucia → Salamina → Pafos → Perge → Antioquia da Pisídia → Icônio → Listra → Derbe → retorno (Listra → Icônio → Antioquia da Pisídia → Perge → Atália) → Antioquia da Síria.
36. **2.ª Viagem Missionária de Paulo** (`At 15:36–18:22`) — Antioquia da Síria → Tarso/Cilícia → Derbe → Listra → Icônio → Trôade → Samotrácia → Neápolis → Filipos → Anfípolis → Apolônia → Tessalônica → Bereia → Atenas → Corinto → Cencreia → Éfeso → Cesareia → Jerusalém → Antioquia.
37. **3.ª Viagem Missionária de Paulo** (`At 18:23–21:17`) — Antioquia → Galácia/Frígia → Éfeso → Trôade → Filipos → Tessalônica → Corinto → Filipos → Trôade → Assôs → Mitilene → Quios → Samos → Mileto → Cós → Rodes → Pátara → Tiro → Ptolemaida → Cesareia → Jerusalém.
38. **Viagem de Paulo Prisioneiro a Roma** (`At 23–28`) — Jerusalém → Antipátride → Cesareia → Sidom → Mirra → Cnido → Bons Portos (Creta) → Clauda → Malta (naufrágio) → Siracusa → Régio → Putéoli → Fórum de Ápio → Três Vendas → Roma.
39. **Patmos e Rota das Sete Igrejas da Ásia** (`Ap 1–3`) — Patmos → Éfeso → Esmirna → Pérgamo → Tiatira → Sardes → Filadélfia → Laodiceia.

##### Época 8 — Grandes Estradas e Rotas Antigas do Mundo Bíblico (3 rotas estruturais)
40. **Via Maris ("Caminho do Mar")** (`Is 9:1`) — Delta do Egito → Gaza → Asquelom → Asdode → Afeque → Megido → Hazor → Damasco → Mesopotâmia.
41. **Estrada Real ("Caminho do Rei")** (`Nm 20:17; 21:22`) — Eziom-Geber (Ácaba) → Edom (Petra) → Moabe → Hesbom → Rabá-Amom → Ramote-Gileade → Ashtarote → Damasco.
42. **Estrada dos Patriarcas (Cume Central) e Rota do Incenso** (`Gn 12–35; 1Rs 10`) — Berseba → Hebrom → Belém → Jerusalém → Betel → Siló → Siquém → Dotã → Jezreel (com derivação comercial do sul da Arábia por Petra e Gaza).

#### Arquitetura e Lógica (`F3-11` + `F3-12`)
- **`F3-11` (4 arquivos — Catálogo + Motor puro de etapas, distâncias e relevo):**
  1. `www/js/domain/biblical-journeys-catalog.js` — as **42 viagens e rotas** completas em 8 épocas com paradas ordenadas, coordenadas verificadas, referências bíblicas, modo (terrestre/marítima) e marcador honesto de localização debatida.
  2. `www/js/formats/guided-journeys-service.js` — cruza cada parada com `map-gazetteer.js` (para enriquecer com notas/confiança de `GeografiaBiblica.ebapp` se instalado), calcula distância de etapa e acumulada (`computeDistanceKm` + fator de terreno/estrada de `geo-layers-service.js`), estima dias de caminhada/navegação (reaproveitando `ElevacaoBiblica.ebapp` se instalado para gradiente de relevo, com fallback honesto de distância plana rotulado `Modelo`) e vincula às 18 rotas GeoJSON já existentes quando houver geometria detalhada.
  3. `www/js/ui/map-guided-journey-layer.js` — renderizador de camada no mapa (suportando tanto **Leaflet** quanto **Google Maps** via o controlador de motor existente!): desenha linha sólida no trecho já percorrido, linha em destaque + seta na etapa ativa, linha tracejada nas etapas futuras e pinos numerados clicáveis `1..N`, centralizando suavemente (`flyTo` / `panTo`) na etapa atual.
  4. `www/js/ui/map-guided-journey-view.js` — esqueleto/componente da tela seletora e do cartão de controle passo a passo (ou finalizado em `F3-12`).
- **`F3-12` (5 arquivos — UI Completa + Integração nos Mapas e Menu):**
  1. `www/js/ui/map-guided-journey-view.js` — seletor de 42 viagens por época + busca sem acento + folha inferior arrastável (retrato) / painel lateral (paisagem) com `◀ Anterior`, `▶ Próxima`, `Ver toda a rota`, `Abrir na Bíblia` (sem popup) e atalho `Ver relevo em Viagem e Alcance` para o par de cidades da etapa atual!
  2. `www/js/ui/map-photos-overflow.js` — adicionar item **`Viagens Guiadas`** no menu `⋮` de Mapas e Atlas (junto com *Viagem e Alcance*, *Campo de Visão*, *Água e Sobrevivência*).
  3. `www/js/ui/map-routes-panel.js` — adicionar botão discreto `"Abrir no modo guiado (42 viagens)"` na aba Rotas.
  4. `www/js/ui/map-viewer-modal.js` — conectar abertura/fechamento limpo da camada `map-guided-journey-layer` e `map-guided-journey-view` ao trocar de modo ou fechar Mapas (cleanup total de marcadores/polylines!).
  5. `www/css/maps.css` — estilos responsivos (retrato `800×1280` e paisagem `1280×800`) para a folha/painel de Viagens Guiadas nos 5 temas (`paper`, `sepia`, `dark`, `midnight`, `oled`).

---

## 4. Checklist de Validação Obrigatório por Lote (Zé)

Ao concluir **cada lote** (`F3-1` até `F3-12`):
1. `node --check` em todos os arquivos JS tocados + verificação de 0 imports ESM quebrados e 0 ciclos estáticos.
2. Render headless em **`800×1280`** (retrato Legion Y700) e **`1280×800`** (paisagem) nos **5 temas** (`paper`, `sepia`, `dark`, `midnight`, `oled`):
   - 0 erros de página ou console real;
   - 0 overflow horizontal;
   - testar o fluxo principal real de cada ferramenta entregue;
   - conferir que `preflight.js` passa sem erro e que telas aprovadas (`feasts`, `lousa-caneta` D4, menu E1, Capa grande da Biblioteca) não sofreram nenhuma alteração indesejada.
3. Marcar `[x]` e o hash do commit na tabela da Seção 2 deste documento e registrar resumo em `docs/estado-atual.md` (seção *"Conversa entre as duas IAs"*).
