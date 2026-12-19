# Go Bible — Plano Mestre e Fila em Lotes das 24 Ferramentas

> **Elaborado por:** Antigravity (IA de Planejamento, Arquitetura e Revisão) em **19/12/2026**
> **Executor:** Zé (Muse) — **1 item por vez, seguindo rigorosamente a fila de lotes abaixo.**
> **Referências obrigatórias:** [`AGENTS.md`](../AGENTS.md) (§2, §4.1–§4.30) e [`docs/estado-atual.md`](estado-atual.md).

---

## 1. Como trabalhar esta fila (regra anti-desperdício de créditos)

1. **Sempre 1 item por vez, na ordem exata da fila abaixo.** Não iniciar o item seguinte antes de concluir, validar e publicar o atual na `main`.
2. **Cada item concluído precisa sair utilizável e completo:**
   - Tela alcançável funcionando no aplicativo (regra: *módulo sem tela é trabalho incompleto*);
   - Verificação de sintaxe (`node --check` em todos os arquivos JS criados/editados);
   - Registrado no pré-voo (`www/js/core/preflight.js`) para ser testado automaticamente na abertura;
   - Se criar módulo `.ebapp`, registrar em `EBAPP_SPECS` (`www/js/formats/ebapp.js`) e `EBAPP_KEYS` (`www/js/core/preflight.js`), com aviso honesto nomeando arquivo e pasta `EstudoBiblico/Modulos/Aplicacoes/` (e entrada via `EstudoBiblico/Download`);
   - Marcar `[x]` na fila abaixo com o hash do commit e registrar o resumo em `docs/estado-atual.md` (seção *Registro da conversa* + lista *Aguardando teste no tablet* + tabela de módulos se houver novo `.ebapp`).
3. **Se travar ou surgir dúvida:** pare no item atual, não improvise nem quebre contrato do `AGENTS.md`, marque `[bloqueado]` na fila e deixe recado em `docs/estado-atual.md` para a Antigravity revisar.
4. **Itens com pré-requisito do Fabio (Lote 7 e Lote 8):** não implementar antes da aprovação/definição dele.

---

## 2. Padrão visual e de integração obrigatório para TODAS as 23 telas

Todas as novas aplicações devem parecer **parte nativa do Go Bible**, replicando o que já foi aprovado pelo Fabio:

- **Padrão visual de referência:** tela de **Festas** (`www/js/ui/visual-studio-feasts.js`) + cartões/selos de **Fundação** (`www/js/ui/visual-studio-fundacao.js`).
- **Cores exclusivamente dos tokens (`www/css/tokens.css`):** `--bg-app`, `--bg-surface`, `--bg-elevated`, `--text-main`, `--text-muted`, `--accent`, `--accent-soft`, `--border`. Nenhuma cor fixa de interface; funciona nos 3 temas (Claro, Sépia, Escuro).
- **Cartões:** classe `.vs-card` ou `.fd-card` com borda esquerda de `4px` na cor semântica da categoria, categoria em maiúsculas (`11px`, `letter-spacing: .04em`), título limpo, texto legível e pílula de referência clicável.
- **Selos de evidência obrigatórios:**
  - `Fato` (verde `#047857`) — dado textual, ocorrência, manuscrito, medida ou citação documentada;
  - `Inferência` (âmbar `#b45309`) — interpretação, dependência provável, reconstrução ou agente oculto;
  - `Modelo` (roxo `#6d28d9`) — pontuação, escore, faixa estimada, agrupamento ou simulação.
  - Sempre acompanhados de **prova visível** e **escore/faixa** quando aplicável. Candidato computacional **nunca** é rotulado como `Fato`.
- **Controles e hierarquia:**
  - Barra superior unificada de **2 caixas** (`workspace-topbar-bridge.js`) — sem barra de ferramentas redundante abaixo dela;
  - Pílula/chip selecionado usa **sempre** `.is-active` (nunca `.on`);
  - Grupos recolhíveis (`<details class="fd-group">`) **nascem fechados**, um aberto por vez após toque, com resumo/contagem no cabeçalho;
  - Sem caixas dentro de caixas, sem ícones coloridos ao lado de texto sóbrio, sem emojis como ícone (usar `renderUiIcon` de `www/js/ui/ui-icons.js`);
  - **Rolagem infinita** via `www/js/core/auto-load-more.js` (`buildAutoLoadSentinelHtml` + `bindAutoLoadSentinel`) com marcador honesto `"Fim da lista"` — **nunca** botão "Mostrar mais" nem spinner eterno;
  - Estados **carregando**, **vazio** (dizendo o que fazer) e **erro** (em pt-BR, copiável, via `user-facing-error.js`) sempre distintos;
  - **Fonte e licença declaradas** discretamente no rodapé da tela;
  - **Sem popup** das 4 áreas (Bíblia, Comentário, Dicionário, Biblioteca): clicar em qualquer referência usa `onNavigateVerse` / eventos `app:open-bible`, `app:open-commentary`, `app:open-dictionary` respeitando a **regra do painel na tela dividida** (`app-tabs-bridge.js` + `global-split-screen.js`).
- **Regra da versão de comparação (obrigatória em todas):**
  - **Nunca** impor a ARC como versão fixa de exibição/comparação.
  - Usar sempre o componente compartilhado do **Lote 0** (`comparison-version-picker.js`), que lista todas as Bíblias instaladas no aparelho, começa na **versão ativa de leitura do usuário** e salva a última escolha.
  - A regra *"ARC só para tradução"* continua valendo apenas para citações dentro de conteúdo traduzido previamente; na tela, a comparação é com a versão escolhida pelo Fabio.
- **Unicidade de telas (regra do Fabio, 19/12/2026):**
  - **Apenas 34+35 se fundem** (*Viagem e Alcance*, com 2 modos em pílulas preservando estado).
  - **As outras 22 ferramentas são aplicações individuais**, cada uma com sua própria tela e seu próprio nome. Podem compartilhar motor/serviço interno, mas nunca se fundir em abas dentro de outra ferramenta.
- **O que NÃO alterar em nenhum lote:**
  - Não alterar `appId`, pastas legadas `EstudoBiblico/...`, arquivos originais dos módulos (sempre somente leitura), nem reintroduzir nada da lista de *Remoções definitivas* de `docs/estado-atual.md`;
  - Não mexer em **Falantes**, **NuBerea** nem propor o **ponto 7**;
  - Não reintroduzir cópias de Bíblia/Comentário/Dicionário/Biblioteca dentro da Exegese nem a faixa de atalhos do rodapé da Exegese.

---

## 3. Fila Geral de Execução (Checklist por Lotes)

| Ordem | Lote | Item | Aplicação / Entrega | Casa (Onde abre) | Módulo `.ebapp` novo? | Status | Commit |
|---:|---|---|---|---|---|---|---|
| 1 | **Lote 0** | `0` | Kit Comum: Seletor de Versão + Kit Visual de Evidência | Infraestrutura (`www/js/ui/`) | Não | `[x]` | `8e7b044` |
| 2 | **Lote 1** | `16` | **Busca por Construção** (padrão sintático-semântico) | Estúdio Visual | Não | `[x]` | `a84a3ab` |
| 3 | **Lote 1** | `17` | **Construções Gramaticais** (concordância por construção) | Exegese (+ Texto Original → palavra) | Não | `[x]` | `c19c834` |
| 4 | **Lote 1** | `18` | **Laboratório de Conectivos** | Exegese (+ Frase e Discurso → trecho) | Não | `[ ]` | — |
| 5 | **Lote 2** | `12` | **Sintaxe e Pontuação** (sensível a variante/pontuação) | Exegese (+ Frase e Discurso) | Não | `[ ]` | — |
| 6 | **Lote 2** | `20` | **Estrutura Retórica** (quiasmo/paralelismo/inclusio) | Estúdio Visual (+ Frase e Discurso) | Não | `[ ]` | — |
| 7 | **Lote 2** | `22` | **Mapa de Argumento** (progressão do livro + roteiro) | Estúdio Visual | Não | `[ ]` | — |
| 8 | **Lote 3** | `6` | **Variantes e Impacto** (ranking exegético) | Exegese (+ ⋮ do versículo) | Não | `[ ]` | — |
| 9 | **Lote 3** | `9` | **Biografia da Palavra** (controlada por ocorrências) | Exegese (+ Texto Original → palavra) | Não | `[ ]` | — |
| 10 | **Lote 3** | `23` | **Perguntas de Tradução** (evidência primeiro + Estudo) | Exegese (+ ⋮ do versículo) | Não | `[ ]` | — |
| 11 | **Lote 4** | `24` | **Rede da Catena** (patrística × versículo × século) | Estúdio Visual (+ ⋮ do versículo) | Não | `[ ]` | — |
| 12 | **Lote 4** | `32` | **Rede de Pessoas** (pessoas, eventos e caminhos) | Pessoas e Genealogia (+ Estúdio Visual) | Não | `[ ]` | — |
| 13 | **Lote 4** | `27` | **Genealogia dos Comentários** (reutilização/linhagens) | Estúdio Visual (+ ⋮ do versículo) | Opcional (`GenealogiaComentarios`) | `[ ]` | — |
| 14 | **Lote 5** | `45` | **Agricultura e Calendário** (roda do ano produtivo) | Estúdio Visual | Sim (`ClimaAgricola`) | `[ ]` | — |
| 15 | **Lote 5** | `43` | **Demografia Estimada** (faixas por período) | Estúdio Visual (+ ficha do lugar em Mapas) | Não (reusa `OcupacaoArqueologica`) | `[ ]` | — |
| 16 | **Lote 5** | `46` | **Dinheiro e Poder de Compra** (moedas e salários) | Estúdio Visual (+ toque em valor) | Opcional (`EconomiaBiblica` ou `MoedasFotosMuseus`) | `[ ]` | — |
| 17 | **Lote 5** | `44` | **Casa e Cotidiano** (planta clicável + museu CC0) | Estúdio Visual | Sim (`CasaCotidiano`) | `[ ]` | — |
| 18 | **Lote 5** | `48` | **Templo em Camadas** (Salomão/pós-exílio/Herodes/atual) | Estúdio Visual (+ Mapas) | Sim (`TemploCamadas`) | `[ ]` | — |
| 19 | **Lote 6** | `34+35` | **Viagem e Alcance** (única fusão: dia a dia + isócronas) | Mapas e Atlas | Sim (`ElevacaoBiblica`) | `[ ]` | — |
| 20 | **Lote 6** | `38` | **Água e Sobrevivência** (estruturas + cerco) | Mapas e Atlas | Sim (`HidrologiaBiblica`) | `[ ]` | — |
| 21 | **Lote 6** | `41` | **Campo de Visão** (topografia e linha de visão) | Mapas e Atlas | Reusa `ElevacaoBiblica` | `[ ]` | — |
| 22 | **Lote 7** | `62` | **Modo Púlpito** (apresentação no tablet + cronômetro) | Estudo / Notas → "Modo púlpito" | Não | `[aguarda aprovação visual]` | — |
| 23 | **Lote 8** | `11` | **História Física da Leitura** (suporte/tempo/espaço) | Exegese (+ Variantes e Versões) | Sim (`MetadadosManuscritos`) | `[ ]` (desbloqueado 19/12/2026: download automático + cache offline, nada embutido) | — |
| 24 | **Lote 8** | `10` | **Leitor de Manuscrito** (fólio + camadas + treino) | Exegese (+ Variantes e Versões) | Depende de imagens licenciadas | `[ ]` (desbloqueado 19/12/2026: download automático + cache offline, nada embutido; fonte licenciada exigida) | — |

---

## 4. Especificações Detalhadas por Lote e Aplicação

---

### LOTE 0 — Fundação Comum (Infraestrutura Reutilizável)

#### Item 0 — Seletor de Versão Escolhível + Kit Visual de Evidência
- **Objetivo:** Evitar que cada uma das 23 telas reinvente seletor de Bíblia, leitura de texto de versículo, selos `Fato/Inferência/Modelo`, grupos recolhíveis fechados ou rodapé de fonte/licença.
- **Arquivos a criar:**
  1. `www/js/ui/comparison-version-picker.js`:
     - Exporta `getComparisonBibleList()` (lê Bíblias instaladas de `store.getState().modules` / `bibles`), `getSelectedComparisonBiblePath(scopeKey)` (lê de `localStorage` sob `gobible_cmp_bible_v1`; padrão = `store.getState().activeBiblePath` ou primeira Bíblia instalada — **nunca** força ARC), `setSelectedComparisonBiblePath(scopeKey, path)`, `renderComparisonBibleSelectHtml(scopeKey, { id, label })`, `bindComparisonBibleSelect(root, scopeKey, onChange)` e `readVersePlainText(modulePath, book, chapter, verse)` (lê via `getAdapterForModule`, limpando tags Strong/notas como em `visual-studio-feasts.js`, com cache LRU leve em memória por sessão).
  2. `www/js/ui/evidence-ui.js`:
     - Exporta `ensureEvidenceUiStyles()` (injeta estilos base usando **só tokens de `tokens.css`**, compatível com `.vs-card` e `.fd-card`), `renderEvidenceBadge(selo)` (`Fato`/`Inferência`/`Modelo`), `renderCollapsibleGroup({ id, title, summary, bodyHtml, open = false })` (nasce sempre fechado por padrão; garante que ao abrir um grupo dentro de um container com `[data-accordion-group]`, os irmãos recolhem), `renderStatusBox({ kind: 'loading'|'empty'|'error', title, message, copyableDetail })`, `renderSourceLicenseFooter(items)` e `renderPassagePill(book, chapter, verse, label)`.
- **Arquivos a NÃO alterar:** `store.js`, `tokens.css`, telas existentes (migração gradual apenas nas novas telas).
- **Critério de aceite:** Importável sem erros (`node --check`), funciona com 0, 1 ou dezenas de Bíblias instaladas, lembra última escolha após recarregar, respeita os 3 temas.

---

### LOTE 1 — Sintaxe e Construções (100% Dados Locais Existentes)

#### Item 16 — Busca por Construção (Busca por Padrão Sintático-Semântico)
- **Onde abre:** Nova aba individual no **Estúdio Visual** → `"Busca por Construção"` (registrar em `visual-studio-modal.js`, `visual-studio-topbar.js` e `preflight.js`).
- **Motor a criar:** `www/js/formats/syntax-pattern-service.js`
  - Consulta diretamente o banco `macula_bible.db` (via `macula-service.js` / SQLite read-only do `nativeBridge`) e opcionalmente `LXXMorfologia` (`fontes-novas-service.js`) para estender à Septuaginta.
  - Permite combinar filtros estruturais em português:
    - **Ação / Verbo** (lema, Strong ou busca em pt-BR mapeada por glosa);
    - **Voz** (ativa, média, passiva, passiva sem agente expresso — *passivo divino*);
    - **Objeto / Complemento** (lema, Strong, caso grego ou campo semântico Louw-Nida/domínio do `macula_bible.db`);
    - **Agente** (expresso / oculto / qualquer);
    - **Escopo** (AT, NT, Septuaginta, Evangelhos, Paulo, livro específico).
  - Agrupa resultados pela **construção encontrada** (ex.: `Verbo + Acusativo (Passiva, agente oculto)`), retornando contagem, distribuição por livro e lista paginada para rolagem infinita.
- **Tela a criar:** `www/js/ui/visual-studio-syntax-search.js`
  - Padrão Festas/Fundação: cabeçalho discreto + seletor de versão de comparação (`comparison-version-picker.js`) + formulário limpo com seletores em pt-BR + **receitas prontas clicáveis** (ex.: *"Perdoar + pecado (passiva sem agente × ativa)"*, *"Crer + em/a"*, *"Verbo de envio + finalidade"*).
  - Resultados em grupos recolhíveis (`<details>` nascendo fechados) por construção; abrir mostra cartões com: referência clicável (`onNavigateVerse`), texto na versão escolhida com termos correspondentes destacados, original + morfologia + participantes e selos `Fato` (forma/construção), `Inferência` (agente oculto), `Modelo` (campo semântico).
  - Rolagem infinita (`auto-load-more.js`) com `"Fim da lista"`.
- **Critério de aceite:** Exemplo *"perdoar + pecado"* separa claramente passiva sem agente (`Mt 9:2; Mc 2:5; Lc 5:20; Lc 7:48`) da ativa (`Jo 20:23`); troca de versão atualiza o texto sem perder a busca.

#### Item 17 — Construções Gramaticais (Concordância de Construções)
- **Onde abre:** Nova aplicação individual na **Exegese** → `"Construções Gramaticais"` (menu da 1.ª caixa em `exegesis-modal.js`, compartilhando versículo/palavra ativos) + botão contextual `"Ver construções"` no inspetor de palavra do **Texto Original** (`macula-verse-panel.js`).
- **Motor:** Reaproveita e estende `www/js/formats/syntax-pattern-service.js` com `getConstructionsForLemma({ lemma, strong, scope })`:
  - Agrupa todas as ocorrências do lema/Strong pela sua **construção sintática real** (ex.: verbo + preposição + caso; substantivo + genitivo; absoluto), calculando quantidade, objetos mais frequentes e distribuição por livro/autor.
- **Tela a criar:** `www/js/ui/exegesis-constructions-view.js`
  - Cabeçalho com palavra ativa (original, transliteração, Strong, glosa) + seletor de versão de comparação (`comparison-version-picker.js`) + receitas guiadas em pt-BR.
  - Cartões no padrão Festas por construção (borda esquerda colorida por tipo de regência, contagem, objetos frequentes, barras de distribuição por autor/livro).
  - Tocar num cartão expande a lista de versículos com rolagem infinita; botão **"Comparar duas construções"** coloca duas construções escolhidas lado a lado (em paisagem) ou empilhadas (em retrato).
  - Nota explícita na tela (sempre visível em tom sóbrio): diferenças de regência registram padrões de uso, não provam sozinhas distinção doutrinária.
  - Selos: `Fato` (construção/ocorrências), `Inferência` (nuance), `Modelo` (agrupamento por objeto/contexto).
- **Critério de aceite:** Em *pisteuō* (G4100), separa claramente *pisteuō eis* + acusativo (`Jo 3:16; At 16:31`) de *pisteuō* + dativo (`Rm 4:3; Jo 5:24`); trocar palavra no Texto Original atualiza a tela.

#### Item 18 — Laboratório de Conectivos
- **Onde abre:** Nova aplicação individual na **Exegese** → `"Conectivos"` (menu da 1.ª caixa em `exegesis-modal.js`) + botão contextual `"Analisar conectivos"` em **Frase e Discurso** (`macula-verse-panel.js`).
- **Motor a criar:** `www/js/formats/connectives-service.js`
  - Analisa o trecho/perícope (padrão = perícope atual via `pericopes-pt-service.js` ou intervalo de versículos ajustável) no `macula_bible.db`.
  - Detecta conectivos gregos (*gar, oun, de, alla, hina, hoti, dia touto, epei, ei, kai* discursivo) e hebraicos (*ki, laken, pen, lema'an, we* discursivo), classifica função provável (fundamento/razão, conclusão, contraste, finalidade, condição, explicação) e verifica na **versão de comparação escolhida** se o conectivo foi traduzido, fundido ou omitido (com alinhamento quando houver em `AlinhamentosJFA11` ou heurística textual declarada como `Modelo`).
- **Tela a criar:** `www/js/ui/exegesis-connectives-view.js`
  - Topo: intervalo de versículos + seletor de versão de comparação.
  - Bloco 1: Texto do trecho com conectivos destacados (e aviso discreto onde a versão escolhida omitiu/fundiu o conectivo).
  - Bloco 2: Cadeia de proposições em cartões conectados por setas verticais com a relação escrita (`FUNDAMENTO (gar)`, `CONCLUSÃO (oun)`, `CONTRASTE (alla)`).
  - Interação "Testar leitura": tocar na seta abre seletor de função alternativa (ex.: *fundamento* vs *explicação* vs *evidência*) e redesenha o fluxo lógico em modo **simulação temporária** (botão `"Restaurar análise original"`, nunca altera dados salvos).
  - Grupos recolhíveis fechados abaixo: *O que dizem os comentários*, *Catena* e *LSJ*.
  - Selos: `Fato` (presença/posição do conectivo), `Modelo` (função provável e detecção de omissão), `Inferência` (intenção argumentativa).
- **Critério de aceite:** Em `Rm 1:16-18`, exibe os três *gar* em cadeia com setas claras, permite testar alternativa em cada um e restaurar o original.

---

### LOTE 2 — Pontuação, Retórica e Argumento (100% Dados Locais Existentes)

#### Item 12 — Sintaxe e Pontuação (Sensível à Variante e à Pontuação)
- **Onde abre:** Nova aplicação individual na **Exegese** → `"Sintaxe e Pontuação"` (menu da 1.ª caixa em `exegesis-modal.js`) + atalho `"Pontuação e variantes"` em **Frase e Discurso**.
- **Motor a criar:** `www/js/formats/syntax-punctuation-service.js`
  - Carrega a árvore sintática atual (`macula-service.js`), variantes (`bibcrit-service.js` + `cntrDoVersiculo`) e um catálogo curado de casos clássicos de pontuação/segmentação editorial com origem declarada (manuscrito, edição moderna UBS/NA28/SBLGNT, proposta de comentarista — incluindo `Rm 9:5`, `Jo 1:3-4`, `Ef 1:4-5`, `Tt 2:13`, `Fp 1:1`, `1Co 7:1`, `Is 40:3`, `Gn 1:1-3`).
  - Para qualquer versículo com variantes em `BibCrit`/`CNTR`, gera também os nós alternativos destacando o trecho afetado na árvore.
- **Tela a criar:** `www/js/ui/exegesis-syntax-punctuation-view.js`
  - Seletor de versão de comparação (`comparison-version-picker.js`) + pílulas `.is-active` para escolher entre as pontuações/variantes alternativas disponíveis.
  - Em paisagem (≥ 840px): botão **"Comparar lado a lado"** exibe duas árvores simultaneamente; em retrato: alternância limpa em pílulas.
  - Cada opção exibe: origem declarada da pontuação (`Fato`), árvore sintática redesenhada (`Modelo`) e tradução resultante abaixo, com aviso claro quando a pontuação é decisão editorial moderna.
  - Quando o versículo não tiver pontuação disputada nem variante sintática, exibe a árvore padrão + aviso honesto (sem inventar disputa).
- **Critério de aceite:** Em `Rm 9:5`, alterna entre *"Deus bendito"* (referido a Cristo) e doxologia separada ao Pai, com duas árvores lado a lado e origem declarada de cada pontuação.

#### Item 20 — Estrutura Retórica (Detector de Quiasmo, Paralelismo e Inclusio)
- **Onde abre:** Nova aplicação individual no **Estúdio Visual** → `"Estrutura Retórica"` + atalho contextual a partir de **Exegese → Frase e Discurso**.
- **Motor a criar:** `www/js/formats/rhetoric-detector-service.js`
  - Generaliza `retorica-apocalipse-service.js`: quando o livro for Apocalipse e houver unidade em `RetoricaApocalipse`, exibe a análise documentada como referência; para **qualquer outra perícope da Bíblia**, executa detector determinístico sobre lemas/raízes (`macula_bible.db`), fórmulas repetidas e vocabulário da perícope (`pericopes-pt-service.js`, com seletor de fontes de períopes como no Sankey).
  - Detecta: **Inclusio** (abertura ↔ fechamento), **Paralelismo** (A-B / A'-B'), **Quiasmo / Espelho** (A-B-C-B'-A') e **Fórmulas refrão**, sempre calculando **escore de confiança** (0–100%) e listando os lemas/palavras exatas que sustentam cada par.
- **Tela a criar:** `www/js/ui/visual-studio-rhetoric.js`
  - 2.ª caixa / controles: livro, perícope (ou intervalo de versículos), fonte de períopes, versão de exibição (`comparison-version-picker.js`).
  - Diagrama SVG com blocos empilhados e arcos/linhas coloridas ligando os pares correspondentes (zoom e arrastar suaves como no Sankey).
  - Tocar num bloco destaca seu par correspondente e mostra os dois versículos lado a lado abaixo + painel com as repetições exatas (`Fato`) e o escore do modelo (`Modelo`).
  - Pílulas `.is-active` para alternar entre estruturas defensáveis encontradas (ex.: *Paralelismo*, *Quiasmo*, *Inclusio*).
  - Selos: `Fato` (repetições/fórmulas), `Modelo` (estrutura/escore), `Inferência` (intenção do autor).
- **Critério de aceite:** Em `Gn 1`, detecta o pareamento Dias 1–3 × 4–6 com o 7.º dia fora do pareamento e destaca as fórmulas repetidas (*"E disse Deus"*, *"Houve tarde e manhã"*).

#### Item 22 — Mapa de Argumento do Livro
- **Onde abre:** Nova aplicação individual no **Estúdio Visual** → `"Mapa de Argumento"` (livro escolhido na 2.ª caixa).
- **Motor a criar:** `www/js/formats/argument-map-service.js`
  - Combina perícopes (`pericopes-pt-service.js`), conectivos de transição (`connectives-service.js` do Item 18), perguntas retóricas (`macula_bible.db` / `visual-studio-numq.js`), citações do AT (`xref-service.js`) e notas/perguntas (`UnfoldingWordNotas`) para gerar um esboço estrutural do livro em blocos (Tese, Fundamento, Objeção, Resposta, Conclusão, Aplicação).
  - **Edição do Fabio preservada:** salva edições personalizadas de divisão, títulos e notas por bloco em `localStorage` (`gobible_arg_map_user_v1`), prevalecendo sempre sobre o cálculo automático (com botão `"Restaurar divisão automática"`).
  - Função `exportArgumentMapToStudy(book, blocks)` que cria um novo Estudo em `exegesis-study-editor.js` / `verse-user-data.js` pronto como roteiro de ensino.
- **Tela a criar:** `www/js/ui/visual-studio-argument-map.js`
  - Fluxograma vertical interativo (nós no padrão Festas com borda colorida por papel argumentativo: Tese, Fundamento, Objeção, Resposta, Conclusão, Aplicação — máximo de cores nomeadas distintas, sem arco-íris) ligados por setas com a relação escrita.
  - Controle de nível de zoom estrutural: **Visão do Livro** ↔ **Seções** ↔ **Parágrafos**.
  - Tocar num nó abre detalhe: versículos-chave (versão escolhível), conectivos principais, perguntas retóricas, citações do AT, campo de nota pessoal do bloco e botão **"Exportar roteiro para Estudo"**.
  - Selos: `Fato` (conectivos/perguntas/citações), `Modelo` (divisão automática), `Inferência` (estratégia argumentativa).
- **Critério de aceite:** Em `Romanos 1–8`, exibe a progressão com as objeções de `Rm 3:1` e `Rm 6:1` como nós destacados de *Objeção*, permite editar um bloco (e mantém após reabrir) e exportar roteiro para Estudo.

---

### LOTE 3 — Variantes, Palavra e Tradução

#### Item 6 — Variantes e Impacto (Explorador com Impacto Exegético)
- **Onde abre:** Nova aplicação individual na **Exegese** → `"Variantes e Impacto"` (menu da 1.ª caixa em `exegesis-modal.js`) + atalho no menu `⋮` do versículo (`verse-actions-menu.js`).
- **Motor a criar:** `www/js/formats/variants-impact-service.js`
  - Reúne todas as variantes do capítulo a partir de `bibcrit-service.js`, `cntrDoVersiculo`, `ubsHottpDoVersiculo` (quando disponível) e `macula-service.js` (`getEditionDiffsInScope`).
  - Calcula 4 marcadores objetivos (e transparência da fórmula) para ranquear as variantes do capítulo:
    1. **Gramática** (altera tempo/modo/caso/pessoa/sujeito — ex.: indicativo vs subjuntivo em `Rm 5:1`);
    2. **Sentido** (altera substantivo/verbo central, adição/omissão de cláusula);
    3. **Tradução** (altera a leitura na **versão de comparação escolhida** ou diverge entre versões instaladas);
    4. **Peso doutrinário aparente** (presença de termos-chave teológicos / atenção elevada em comentários instalados).
  - Aviso obrigatório na tela: *"A pontuação é uma régua de organização para estudo — nunca uma medida de importância teológica."*
- **Tela a criar:** `www/js/ui/exegesis-variants-impact-view.js`
  - Topo: capítulo atual, seletor de versão de comparação (`comparison-version-picker.js`), filtros em pílulas `.is-active` (`Todas`, `Afeta a tradução`, `Afeta o argumento`, `Gramática`).
  - Lista ordenada por impacto (padrão Festas + rolagem infinita): cada cartão mostra referência, as 4 marcações e resumo das leituras.
  - Tocar no cartão abre as leituras lado a lado (com tradução na versão escolhida quando houver alinhamento; sem alinhamento, declarar honestamente), testemunhas (`Fato`), nota HOTTP se existir e grupo recolhível fechado com o que dizem os comentários instalados.
  - Selos: `Fato` (leituras/testemunhas), `Modelo` (pontuação de impacto).
- **Critério de aceite:** `1Jo 5:7` aparece com alta fama mas apoio grego tardio claramente sinalizado; `Rm 5:1` (*échomen/échōmen*) aparece com impacto gramatical/argumentativo alto (uma letra muda afirmação vs exortação).

#### Item 9 — Biografia da Palavra (Controlada por Ocorrências)
- **Onde abre:** Nova aplicação individual na **Exegese** → `"Biografia da Palavra"` (menu da 1.ª caixa) + botão `"Biografia da palavra"` no inspetor do **Texto Original** (`macula-verse-panel.js`).
- **Motor a criar:** `www/js/formats/word-biography-service.js`
  - Consulta todas as ocorrências do lema/Strong em `macula_bible.db` (`searchMaculaOccurrences`), extrai **colocações frequentes** (palavras vizinhas no mesmo versículo), **distribuição canônica por livro** e **mapa de traduções na versão escolhida** (e em outras Bíblias instaladas que o Fabio marcar).
  - Integra, quando disponíveis: `LXXMorfologia` (como a Septuaginta traduziu a raiz hebraica ou onde o termo grego ocorre na LXX), `VersoesOrientais` (Peshitta), `RenderizacoesPT`, `AlinhamentosJFA11`, verbetes de dicionários instalados (LSJ, Lewis & Short, Aquifer, ACAI) e citações na `CatenaPatristica`.
  - **Trava anti-falácia etimológica:** nenhum sentido pode aparecer sem a lista clicável de ocorrências que o sustenta.
- **Tela a criar:** `www/js/ui/exegesis-word-biography-view.js`
  - Cabeçalho: lema, transliteração, Strong, total de ocorrências + seletor de versão de comparação (+ opção de comparar com 2.ª versão instalada).
  - 1. Linha de distribuição canônica (gráfico compacto de barras de uma cor por livro; tocar filtra).
  - 2. Mapa de traduções na versão escolhida (pílulas com contagem; tocar filtra as ocorrências daquela tradução).
  - 3. Colocações frequentes (`Fato`).
  - 4. Grupos recolhíveis nascendo fechados: *Septuaginta (LXX)*, *Peshitta*, *Verbetes e Léxicos (fonte identificada)*, *Catena Patrística* e *Ocorrências na Biblioteca*.
  - Lista de ocorrências com rolagem infinita; tocar abre o versículo pela regra do painel.
  - Selos: `Fato` (ocorrências/colocações/traduções), `Inferência` (divisão em sentidos e deslocamento).
- **Critério de aceite:** Em *ḥesed* (H2617), mostra percurso de Gênesis aos Salmos (`Sl 136`, `Rt 1:8`, `Os 6:6`), renderização na LXX por *éleos* e traduções da versão escolhida com ocorrências clicáveis.

#### Item 23 — Perguntas de Tradução (Evidência Primeiro)
- **Onde abre:** Nova aplicação individual na **Exegese** → `"Perguntas de Tradução"` (menu da 1.ª caixa) + atalho no menu `⋮` do versículo (`verse-actions-menu.js`).
- **Motor a criar:** `www/js/formats/translation-questions-service.js`
  - Carrega perguntas reais do versículo a partir de `UnfoldingWordNotas` (`uwNotasDoVersiculo`), `ConsultaULTUST` e `ubsHottpDoVersiculo`. **Regra rígida:** se não houver fonte de perguntas para o versículo, retorna lista vazia e a tela declara isso honestamente — **nunca inventar pergunta**.
  - Cruza automaticamente com **como as Bíblias instaladas resolveram o versículo** (versão escolhida no topo + seleção de outras instaladas, sem ARC imposta), além de atalhos diretos para evidências (palavra no Texto Original, variantes e comentários).
  - Permite registrar a decisão pessoal do Fabio + justificativa diretamente como nota/estudo (`saveExegesisNote`).
- **Tela a criar:** `www/js/ui/exegesis-translation-questions-view.js`
  - Apresenta **uma pergunta por vez** (navegação `Anterior` / `Próxima` + indicador `1 de N`).
  - **Evidência abre primeiro:** antes das conclusões, mostra os dados gramaticais/textuais e como as versões instaladas traduziram o trecho.
  - Caixa limpa para registrar decisão + justificativa no Estudo/Notas (salvo no IndexedDB existente).
  - Selos: `Fato` (formas e traduções publicadas), `Inferência` (análise sintática), `Modelo` (agrupamento das decisões das versões).
- **Critério de aceite:** Em `Gn 1:1`, mostra a discussão oração independente × temporal dependente ligada a `Gn 1:3`, como cada versão instalada traduziu e salva a decisão no Estudo; em versículo sem fonte de pergunta, exibe estado vazio honesto.

---

### LOTE 4 — Redes e Recepção (Reaproveita Motor de Grafo da Família 1)

#### Item 24 — Rede da Catena (Patrística × Versículo × Autor × Século)
- **Onde abre:** Nova aplicação individual no **Estúdio Visual** → `"Rede da Catena"` + atalho no menu `⋮` do versículo (`verse-actions-menu.js`).
- **Motor a criar:** `www/js/formats/catena-network-service.js`
  - Consulta `CatenaPatristica` (`catena-service.js`, 104.745 citações) para construir:
    - Rede em torno de um versículo (autores e séculos que citaram + passagens que esses autores associam frequentemente);
    - Rede em torno de um autor (passagens mais citadas, co-citações e **autores-ponte**);
    - **Caminho mais curto** (BFS) entre dois autores via passagens compartilhadas.
  - Aviso obrigatório na tela: *"Citações patrísticas mostram história da recepção/interpretação, não funcionam como testemunha textual de manuscrito."*
- **Tela a criar:** `www/js/ui/visual-studio-catena-network.js`
  - Reaproveita o estilo de grafo SVG com zoom/arrastar da Família 1 (`visual-studio-fundacao.js`).
  - Filtros em pílulas `.is-active` por século/período e autor.
  - Tocar no autor mostra suas citações; tocar na ligação abre a citação completa com fonte/obra e **tradução sob demanda identificada** (usando `translateCatenaCitation` já existente em `catena-service.js`).
  - Selos: `Fato` (citações/fontes), `Inferência` (atenção histórica num período), `Modelo` (agrupamentos/centralidade).
- **Critério de aceite:** Em `Jo 1:1` (século IV), destaca Atanásio e capadócios, abre citação completa com fonte e permite traduzir sob demanda com identificação.

#### Item 32 — Rede de Pessoas (Pessoas, Eventos e Caminhos)
- **Onde abre:** Nova aplicação individual a partir de **Pessoas e Genealogia** → botão `"Rede de Pessoas"` (e também listada no **Estúdio Visual** → `"Rede de Pessoas"`).
- **Motor a criar:** `www/js/formats/people-network-service.js`
  - Constrói grafo sobre `PessoasTheographic` e `EventosTheographic` (`people-service.js`, `events-service.js`), cruzando co-participação em eventos, laços familiares, lugares compartilhados e referências bíblicas.
  - Implementa:
    - Visão de 1 pessoa (vizinhança + eventos + lugares);
    - **Caminho mais curto (BFS)** entre 2 pessoas (mostrando cada elo e os versículos que o sustentam);
    - **Desambiguação de homônimos** (ex.: Tiagos, Marias, Josés, Judas) listando cada pessoa distinta com critérios de distinção e grau de certeza.
- **Tela a criar:** `www/js/ui/visual-studio-people-network.js`
  - Busca rápida de 1 ou 2 pessoas + filtros por período, livro, lugar e tipo de relação (família, evento, viagem).
  - Grafo SVG interativo com zoom/arrastar; tocar na ligação abre os versículos (`onNavigateVerse`), tocar no evento mostra participantes, lugar, data aproximada e textos.
  - Selos: `Fato` (relações explícitas no texto), `Inferência` (mudança de relacionamento), `Modelo` (datas aproximadas e desambiguação de homônimos).
- **Critério de aceite:** Caminho `Paulo ↔ Marcos` exibe `Paulo — Barnabé — Marcos` com os versículos `At 9:27; 13–14; 13:13; 15:36-40; Cl 4:10; 2Tm 4:11`; buscar `"Tiago"` ou `"Maria"` mostra desambiguação clara.

#### Item 27 — Genealogia dos Comentários (Dependência e Reutilização Textual)
- **Onde abre:** Nova aplicação individual no **Estúdio Visual** → `"Genealogia dos Comentários"` + atalho no menu `⋮` do versículo (`verse-actions-menu.js`).
- **Motor a criar:** `www/js/formats/commentary-genealogy-service.js`
  - Compara o texto do versículo em todos os **comentários instalados** (e, sob demanda incremental com progresso contável como na Concordância da Biblioteca, nas obras indexadas da Biblioteca) + `CatenaPatristica`.
  - Se o módulo opcional `GenealogiaComentarios.ebapp` estiver instalado, carrega linhagens pré-computadas; caso contrário, calcula localmente em tempo real sobre os comentários instalados usando: referências cruzadas compartilhadas, n-gramas / frases reutilizadas (Jaccard/shingles) e ordem de argumentos.
  - **Aviso obrigatório na tela:** *"Semelhança textual indica possível reutilização ou fonte comum — não prova cópia direta."*
- **Tela a criar:** `www/js/ui/visual-studio-commentary-genealogy.js`
  - Árvore/ramos de linhagens agrupando comentários que compartilham mesma base (evitando contar 10 concordâncias quando 9 derivam da primeira).
  - Tocar numa ligação mostra os **trechos semelhantes lado a lado** com sobreposições destacadas; tocar na obra mostra autor, data estimada (quando conhecida), posição e fontes prováveis.
  - Filtros por período, idioma e conclusão; rolagem infinita.
  - Selos: `Fato` (semelhanças e citações compartilhadas), `Inferência` (dependência direta), `Modelo` (árvore/agrupamento).
- **Critério de aceite:** Em `Tg 2:24`, agrupa os comentários instalados em linhagens distintas e exibe trechos semelhantes lado a lado com aviso explícito de que semelhança não prova cópia.

---

### LOTE 5 — Mundo Material e Cotidiano (Padrão Festas + Módulos `.ebapp`)

#### Item 45 — Agricultura e Calendário (Roda do Ano Produtivo)
- **Onde abre:** Nova aplicação individual no **Estúdio Visual** → `"Agricultura e Calendário"`.
- **Dados / Módulo:** Criar script gerador + módulo `ClimaAgricola.ebapp` (registrar em `EBAPP_SPECS` e `preflight.js`) com ciclos agrícolas bíblicos por região (Galileia, Planície Costeira, Terras Altas de Judá/Samaria, Vale do Jordão, Negueve), chuvas iniciais/tardias, meses hebraicos/gregorianos, culturas (trigo, cevada, oliveira, videira, figueira, romã, tamareira, linho) e rebanhos, com fonte histórica/agronômica declarada. Cruza com `ConteudoVisual` (Festas), `GeografiaBiblica` e `Medidas`.
- **Tela a criar:** `www/js/ui/visual-studio-agriculture.js`
  - **Padrão Festas** (reaproveita o estilo de roda SVG de `visual-studio-feasts.js`!): seletor de região + roda de 12 meses clicável mostrando chuvas, plantio, colheita, armazenamento e festas próximas.
  - Tocar numa cultura abre ficha (solo, água, ferramentas, estação e passagens na **versão escolhida**).
  - Selos: `Fato` (ciclos gerais documentados), `Modelo` (aplicação de médias regionais a episódio específico).
- **Critério de aceite:** Exemplo do semeador (`Mc 4`) exibe solo fino sobre calcário e janela de chuvas iniciais/tardias; funciona em todos os temas e sem popup.

#### Item 43 — Demografia Estimada
- **Onde abre:** Nova aplicação individual no **Estúdio Visual** → `"Demografia Estimada"` + atalho na ficha do lugar em **Mapas** (`map-place-card.js`).
- **Motor a criar:** `www/js/formats/demography-service.js`
  - Usa `OcupacaoArqueologica` (`ponto6-bancos.js`), `GeografiaBiblica` e `Festas` (e depois integra com `HidrologiaBiblica` do Item 38 quando instalado).
  - Calcula sempre **faixa larga** (mínimo – médio – máximo) a partir de área construída (hectares) × densidade histórica (ex.: 150–400 hab/ha, ajustável), separando rigorosamente **residentes permanentes** de **multidões temporárias** (festas de peregrinação / refugiados em cerco).
- **Tela a criar:** `www/js/ui/visual-studio-demography.js`
  - Seletor de cidade/região + comparação por período histórico (ex.: Jerusalém séc. X a.C. × VIII a.C. × época de Herodes).
  - **Nunca exibir número único** — sempre barra/faixa larga com premissas editáveis (densidade, área, fator de festa) e explicação dos fatores que sobem ou descem a estimativa.
  - Selo: `Modelo` (com método, faixa e incerteza sempre visíveis).
- **Critério de aceite:** Em Jerusalém, compara séc. X a.C., VIII a.C. e Herodes em faixas distintas, separando residentes de multidões de festa.

#### Item 46 — Dinheiro e Poder de Compra
- **Onde abre:** Nova aplicação individual no **Estúdio Visual** → `"Dinheiro e Poder de Compra"` + atalho contextual ao tocar num valor monetário no leitor bíblico (integrado a `bible-measures.js` / `reader-view.js`).
- **Dados:** Usa `Medidas` (`bible-measures.js`), `MoedasFotosMuseus` (`fontes-novas-service.js`) e `Linha do Tempo` (se precisar de tabelas extras de salários/tributos por época, embalar em `EconomiaBiblica.ebapp` com fonte declarada).
- **Tela a criar:** `www/js/ui/visual-studio-money.js`
  - **Nunca converter para reais (R$) ou dólares modernos.** Sempre expressar em **poder de compra da época** em faixa (dias de trabalho de diarista, medidas de trigo/cevada, pão, ovelhas/pombas, tributos).
  - Mostra: unidade (denário, dracma, siclo, talento, leptão, estáter), período/emissor, peso aproximado, onde circulava, **foto real da moeda** de `MoedasFotosMuseus` (só se carregar dentro do app; se não houver foto, declarar sem foto) e comparador de moedas entre períodos.
  - Selos: `Fato` (pesos e relações documentadas), `Modelo` (poder de compra em faixa).
- **Critério de aceite:** Denário (`Mt 20`), 300 denários (`Jo 12:5` ≈ 1 ano de diarista) e talento (≈ 6.000 denários) exibidos em faixas de poder de compra, nunca em reais.

#### Item 44 — Casa e Cotidiano (Planta Clicável + Museu CC0)
- **Onde abre:** Nova aplicação individual no **Estúdio Visual** → `"Casa e Cotidiano"`.
- **Dados / Módulo:** Criar `CasaCotidiano.ebapp` ligando cômodos/objetos a artefatos reais CC0 já presentes em `MoedasFotosMuseus` (ou novos CC0 verificados que **carregam como imagem dentro do app** — regra rígida: *sem foto renderizando no app, o objeto não entra*).
- **Tela a criar:** `www/js/ui/visual-studio-daily-life.js`
  - Pílulas `.is-active` para alternar entre **Casa rural (4 cômodos / Israelita)**, **Casa urbana (pátio)** e **Residência rica (peristilo)**.
  - Planta/corte SVG limpo com zonas clicáveis; **partes reconstruídas marcadas visualmente** (tracejado + legenda).
  - Tocar num cômodo/objeto (telhado, lamparina, moinho, talha, tear, cisterna) abre ficha com explicação curta, foto real do artefato (licença CC0 declarada) e passagens na versão escolhida.
  - Selos: `Fato` (objetos/estruturas escavadas), `Inferência` (reconstrução da casa a partir de restos parciais).
- **Critério de aceite:** Telhado de `Mc 2:4` × telhas de `Lc 5:19` e lamparina/dracma de `Lc 15:8` clicáveis com foto real dentro do app e parte reconstruída sinalizada.

#### Item 48 — Templo em Camadas
- **Onde abre:** Nova aplicação individual no **Estúdio Visual** → `"Templo em Camadas"` (com botão para ver a posição no terreno em **Mapas**).
- **Dados / Módulo:** Criar `TemploCamadas.ebapp` com 4 camadas geométricas na mesma escala (metros e côvados, com incerteza do côvado `44,5–52,5 cm` ajustável): **Salomão** (`1Rs 6–7`), **Pós-Exílio / Zorobabel** (`Ed 6`), **Herodes** (fontes históricas + arqueologia) e **Plataforma atual**, mais camada separada e **nunca fundida** da visão de **Ezequiel (`Ez 40–48`)**.
- **Tela a criar:** `www/js/ui/visual-studio-temple-layers.js`
  - Planta SVG escalonada com zoom/arrastar, seletores de camada (marcar/desmarcar) e controle deslizante de **transparência** por camada.
  - Tocar em qualquer pátio, porta, altar ou muro mostra: passagem bíblica (versão escolhível), dimensões em côvados e metros (em faixa conforme o côvado escolhido) e grau de certeza.
  - Parte reconstruída marcada visualmente (tracejado); aviso explícito de que Ezequiel não é fundido com Salomão/Herodes.
  - Selos: `Fato` (medidas textuais/restos identificados), `Inferência` (reconstruções), `Modelo` (plantas completas sem vestígios suficientes).
- **Critério de aceite:** Sobrepõe Salomão, Herodes e plataforma atual na mesma escala com transparência; Ezequiel separado; mudar o tamanho do côvado recalcula metros na hora.

---

### LOTE 6 — Terreno, Viagem e Água (Mapas e Atlas)

#### Item 34+35 — Viagem e Alcance *(ÚNICA FUSÃO AUTORIZADA PELO FABIO)*
- **Onde abre:** Nova aplicação própria em **Mapas e Atlas** → `"Viagem e Alcance"` (botão/entrada dedicada no painel de ferramentas de `map-viewer-modal.js`, abrindo painel com 2 modos em pílulas `.is-active` preservando o estado ao trocar de modo, como *Sentido e Citação*).
- **Dados / Módulo:** Criar `ElevacaoBiblica.ebapp` (grade compacta de elevação SRTM da região bíblica + metadados de estações/navegação, com fonte e licença declaradas). Reaproveita `GeografiaBiblica`, `EstradasELugaresAntigos`, `geo-layers-service.js` e `Linha do Tempo`.
- **Motor a criar:** `www/js/formats/travel-isochrone-service.js`
  - **Modo 1 — Viagem dia a dia:** calcula rotas alternativas (estradas antigas + relevo/inclinação de Tobler) entre origem e destino, por meio de transporte (**A pé**, **Jumento/Animal**, **Caravana**, **Barco**), ajustando estação (verão/inverno — inclui *mare clausum* no inverno para navegação), horas de luz, carga e ritmo. Divide em etapas diárias com distância, ganho de elevação, paradas/água prováveis e duração em faixa.
  - **Modo 2 — Isócronas:** a partir de 1 ponto + transporte + tempo (`horas`, `1`, `3`, `7`, `30 dias`), calcula **faixas reais de alcance** (polígonos/células por custo de terreno, estradas e mar — **nunca círculos simples**), permitindo comparar dois perfis (ex.: mensageiro rápido vs grupo a pé vs mar).
- **Tela a criar:** `www/js/ui/map-travel-reach-view.js`
  - Premissas sempre visíveis e editáveis; resultados desenhados sobre o mapa atual (`google-maps-engine.js` / Leaflet offline); tocar num dia destaca o ponto de parada no mapa e passagens relacionadas na versão escolhida.
  - Selos: `Fato` (distâncias/referências), `Inferência` (rota/paradas — ex.: Lucas não descreve a rota Nazaré→Belém), `Modelo` (duração/alcance).
- **Critério de aceite:** `Nazaré → Belém` resulta em ~140–150 km = 4–5 dias a pé com rotas alternativas; `At 27` sinaliza mar fechado no inverno; `Jn 3:3` testa *"três dias de caminho"* sem obrigar diâmetro de muralha; isócronas desenham faixas irregulares, nunca círculos.

#### Item 38 — Água e Sobrevivência
- **Onde abre:** Nova aplicação própria em **Mapas e Atlas** → `"Água e Sobrevivência"` (cidade escolhida + camada sobre o mapa).
- **Dados / Módulo:** Criar `HidrologiaBiblica.ebapp` (fontes, poços, cisternas, aquedutos, túneis e reservatórios bíblicos documentados com coordenadas, posição dentro/fora das muralhas, datação, capacidade estimada e fonte arqueológica). Integra com `demography-service.js` (Item 43) para o cálculo de cerco.
- **Tela a criar:** `www/js/ui/map-water-survival-view.js`
  - Camada sobre o mapa diferenciando estruturas dentro × fora das muralhas e trajetos de túneis (ex.: Giom → Siloé).
  - Tocar numa estrutura mostra função, datação, capacidade estimada e passagens (versão escolhível).
  - **Calculadora de cerco** com premissas alteráveis (população vinda do Item 43 ou ajustada, litros/pessoa/dia, estação seca/chuvosa) retornando sempre **faixa de dias de resistência**, nunca número único.
  - Selos: `Fato` (estruturas escavadas), `Inferência` (autoria/finalidade/capacidade), `Modelo` (dias de resistência).
- **Critério de aceite:** Jerusalém mostra fonte de Giom → túnel de Ezequias → tanque de Siloé (`2Rs 20:20; 2Cr 32:30`) e calcula faixa de resistência sob cerco com premissas editáveis.

#### Item 41 — Campo de Visão (Topografia e Linha de Visão)
- **Onde abre:** Nova aplicação própria em **Mapas e Atlas** → `"Campo de Visão"`.
- **Dados:** Reaproveita integralmente `ElevacaoBiblica.ebapp` (criado no Item 34+35) + `GeografiaBiblica` (com nível de confiança de identificação do sítio).
- **Motor e Tela a criar:** `www/js/formats/viewshed-service.js` + `www/js/ui/map-viewshed-view.js`
  - **1 ponto:** calcula viewshed (áreas visíveis × ocultas coloridas sobre o mapa) com altura do observador ajustável.
  - **2 pontos:** calcula perfil altimétrico (SVG) + linha de visão direta, indicando exatamente qual elevação bloqueia quando não há visada.
  - Sítios com identificação debatida (ex.: Ai) exibem aviso visível de `"Sítio debatido"`.
  - Declaração explícita na tela: *"Vegetação, névoa e muralhas antigas ficam fora do cálculo topográfico."*
  - Selos: `Modelo` (visibilidade calculada), `Inferência` (posições/sítios disputados).
- **Critério de aceite:** Vale de Elá (`1Sm 17`) mostra visibilidade entre as encostas; emboscada de Ai (`Js 8`) testa área oculta atrás da colina e sinaliza identificação de Ai como debatida.

---

### LOTE 7 — Púlpito *(Aguarda Aprovação Visual do Fabio)*

#### Item 62 — Modo Púlpito no Tablet
- **ATENÇÃO (regra obrigatória):** Layout de apresentação em tela cheia é mudança visual grande. **Antes de implementar**, o Zé deve gerar **3–4 exemplos em imagem** e obter aprovação do Fabio.
- **Onde abre:** Botão `"Modo púlpito"` na tela de **Estudo** (`exegesis-study-editor.js`) e **Notas** (`exegesis-notes-app.js`). Não depende da ferramenta 51 (que não foi escolhida): converte automaticamente os títulos/parágrafos/citações do Estudo ou Nota aberta em blocos grandes de apresentação.
- **Tela a criar (após aprovação):** `www/js/ui/pulpit-mode-view.js`
  - Um bloco por vez em fonte grande legível à distância de braço (ajustável), prévia pequena do próximo bloco na base;
  - Avanço/recuo por toque nas laterais e suporte a caneta;
  - Seletor de versão de exibição (`comparison-version-picker.js`) para os textos bíblicos dos blocos;
  - **Áudio/TTS desligado por padrão** durante o modo púlpito;
  - **Cronômetro discreto no topo** + marcos editáveis (padrão `10 / 20 / 30 min`) com **vibração curta única** nos marcos (`navigator.vibrate(140)`) e **dupla** no tempo final (`navigator.vibrate([160, 120, 160])`);
  - **Tela não apaga** durante o uso (WakeLock via plugin nativo ou Screen Wake Lock API, liberado ao sair);
  - Selos: `Fato` (texto/tempo decorrido), `Modelo` (previsão de término).
- **Critério de aceite:** Abrir um Estudo com `Hb 11:1-6` em blocos, avançar/voltar com toque lateral, cronômetro marcando tempo sem apagar a tela e vibração nos marcos.

---

### LOTE 8 — Imagens de Manuscritos via Download Automático + Cache Offline *(DESBLOQUEADO em 19/12/2026)*

> **Decisão do Fabio (19/12/2026):** *"as fotos o aplicativo pode baixar, não deixa embutido, mas baixa automaticamente; a depender da quantidade pode baixar tudo"*.
> **Regras obrigatórias deste lote:**
> 1. **Zero imagens embutidas no APK ou no repositório** (nem dentro de `.ebapp` no repo).
> 2. **Fonte obrigatoriamente licenciada** para exibição dentro do app (domínio público / CC verificado, ex.: Wikimedia Commons PD para P52 John Rylands, P46, P66, fragmentos verificados; British Library / Codex Sinaiticus CC-BY-NC se permitir carregamento direto dentro do app com atribuição). Se uma testemunha não tiver URL de imagem real licenciada que carregue dentro do app, **não incluir foto falsa nem link externo** — exibir apenas os metadados físicos documentados no Item 11.
> 3. **Serviço compartilhado de cache offline (`www/js/formats/manuscript-image-cache.js`):**
>    - Armazena as imagens baixadas localmente no aparelho (IndexedDB `gobible_manuscript_images_v1` como `Blob` ou pasta de cache do aplicativo em `EstudoBiblico/Cache/Manuscritos/`), com índice de `id`, `url`, `mimeType`, `bytes`, `license`, `attribution`, `downloadedAt`.
>    - **Download automático:** ao abrir a tela pela primeira vez com internet disponível, baixa automaticamente o fólio aberto (e, se o catálogo licenciado tiver quantidade enxuta — ex.: ≤ 40 fólios ou ≤ 60 MB no total — oferece e pode disparar o download automático completo em segundo plano sem travar a UI, com barra discreta de progresso, botão **Pausar** e opção **Limpar cache**).
>    - **Uso offline garantido:** uma vez baixada, a imagem abre instantaneamente sem internet; se o usuário estiver offline e o fólio ainda não tiver sido baixado, exibe estado vazio honesto em pt-BR (*"Conecte-se à internet uma vez para baixar este fólio para o cache offline"*).
>    - Renderização sempre **dentro do aplicativo** (`<img>`/`<canvas>` com zoom/arrastar) + rodapé permanente de **fonte e licença**.

#### Item 11 — História Física da Leitura
- **Onde abre:** Nova aplicação individual na **Exegese** → `"História da Leitura"` (menu da 1.ª caixa + botão `"História desta leitura"` em **Variantes e Versões**).
- **Dados / Módulo:** Criar `MetadadosManuscritos.ebapp` (somente texto/JSON/SQLite leve, sem imagens embutidas) com metadados documentados das testemunhas principais (material: papiro/pergaminho, datação estimada, escribas/correções documentadas, local provável de produção/descoberta, sinais físicos como coluna em branco/margem/rasura e, quando houver, referência de imagem licenciada para o `manuscript-image-cache.js`). Integra com `CNTRManuscritos`, `BibCrit_PT_ARC`, `Mapas`, `Linha do Tempo` e `CatenaPatristica`.
- **Tela a criar:** `www/js/ui/exegesis-reading-history-view.js`
  - Linha do tempo das testemunhas + mapa dos lugares + ficha física por testemunha + comparação de duas leituras rivais na mesma linha do tempo + botão `"Salvar em Estudo"`.
  - **Parte de imagem:** usa `manuscript-image-cache.js` para baixar automaticamente e exibir o fólio licenciado dentro do app com cache offline; testemunhas sem imagem licenciada exibem a ficha física documentada sem link quebrado.
  - Selos: `Fato` (datas/suportes/sinais documentados — ex.: coluna em branco do Vaticano após `Mc 16:8`), `Inferência` (significado/interpretação e rotas de transmissão).
- **Critério de aceite:** Em `Mc 16:8–20`, mostra a coluna em branco do Vaticano como dado (`Fato`), baixa/exibe em cache offline os fólios licenciados disponíveis dentro do app e apresenta o debate sem impor conclusão.

#### Item 10 — Leitor de Manuscrito
- **Onde abre:** Nova aplicação individual na **Exegese** → `"Leitor de Manuscrito"` (acessível também via **Variantes e Versões → testemunha → "Ler o manuscrito"**).
- **Dados / Imagens:** Reusa `manuscript-image-cache.js` (download automático + cache offline local, zero imagem embutida no APK/repo; se o catálogo de fólios licenciados for compacto, baixa tudo automaticamente em segundo plano com progresso e indicação de espaço usado) + metadados de alinhamento linha-a-linha/transcrição em JSON/SQLite leve (`MetadadosManuscritos.ebapp`).
- **Tela a criar:** `www/js/ui/exegesis-manuscript-reader-view.js`
  - Fólio real renderizado dentro do app com zoom/arrastar (pinça e botões `+`/`-`/reset) ao lado da transcrição linha a linha (em retrato, imagem no topo e transcrição abaixo);
  - Toque sincronizado palavra↔linha na imagem;
  - 4 camadas em pílulas `.is-active`: `Imagem limpa`, `Transcrição diplomática`, `Texto expandido + nomina sacra`, `Tradução na versão escolhida` (`comparison-version-picker.js`);
  - **Modo treino:** esconde a transcrição linha a linha para o leitor decifrar no fólio e revelar ao tocar;
  - Letras danificadas/reconstruídas marcadas com selo `Inferência` separadas do visível no fragmento (`Fato`);
  - Selo discreto de status do cache (`Em cache offline` / `Baixando...`) e rodapé permanente de fonte e licença.
- **Critério de aceite:** `P52` (`Jo 18:31-33, 37-38`) baixa automaticamente e exibe a imagem real do papiro dentro do app (e continua abrindo offline depois), distinguindo claramente o que está visível no fragmento (`Fato`) do que é reconstrução (`Inferência`), com as 4 camadas e o modo treino funcionando.

---

## 5. Perguntas / Decisões Pendentes para o Fabio (Levar no Chat)

1. **Lote 7 — Modo Púlpito (Item 62):** Como o layout do Modo Púlpito é uma tela de apresentação nova, quando chegar a vez do Lote 7 o Zé deve gerar **3–4 exemplos em imagem** para você aprovar antes de codificar.
2. ~~**Lote 8 — Imagens de Manuscritos (Item 10 e fotos no Item 11):**~~ **DECIDIDO pelo Fabio em 19/12/2026** — download automático pelo aplicativo + cache offline (podendo baixar o conjunto completo quando a quantidade for pequena), nada embutido no APK/repositório, fonte licenciada com renderização dentro do app. Especificação completa acima.

---

## 6. Continuação Obrigatória após o Lote 8 — Fase 2 (Lotes 9 a 14)

Assim que a fila acima (Lotes 1 a 8) for concluída — pulando apenas o Lote 7 caso ainda aguarde aprovação visual do Fabio —, **siga automaticamente para a Fase 2** especificada em **[`docs/plano-19-ferramentas-fase2.md`](plano-19-ferramentas-fase2.md)** (**Lotes 9 a 14**, 19 novas aplicações e funcionalidades escolhidas pelo Fabio em 19/12/2026, todas 100% offline sem novo `.ebapp` obrigatório, executadas 1 item por vez na mesma disciplina de commits).

