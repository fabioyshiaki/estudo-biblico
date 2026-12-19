# Plano de Melhorias — Estudo (22 aplicações) e Estúdio Visual (50 abas)

**Autor (planejamento e arquitetura):** Antigravity  
**Executor:** Zé (Muse)  
**Data:** 19/12/2026  
**Base verificada na `main`:** `fc1c9c4` (pós-`A1`–`A27`, pós-`UX-1`–`UX-6` e hotfixes da Harpa, menu ⋮ do Estudo e Drive)  
**Regra de execução:** `.agent/skills/arquitetura-modular/SKILL.md` — **1 lote por commit na `main`**, máximo de **3 a 5 arquivos por lote**, zero alteração fora de escopo, validação completa antes de avançar ao lote seguinte.

---

## 1. Resumo Executivo e Garantias de Não-Quebra

Este plano corrige defeitos reais verificados diretamente no código em `544a00e` e eleva organização, lógica, velocidade, preservação de estado e consistência visual das **22 aplicações do Estudo** e das **50 abas do Estúdio Visual**, sem alterar nenhum contrato já aprovado pelo Fabio.

### Guardrails obrigatórios (NÃO QUEBRAR EM NENHUM LOTE)
1. **Zero fusão e zero remoção de ferramentas:** todas as **22 aplicações do Estudo** e todas as **50 abas do Estúdio Visual** permanecem vivas com os mesmos IDs exatos (exigidos por `www/js/core/preflight.js` e memória salva do usuário).
2. **Terminologia obrigatória:** na interface visível ao usuário, use sempre **"Texto Original"** (nunca exiba a palavra "MACULA"). Nomes internos de arquivos/funções/IDs (`macula`, `macula-verse-panel.js`) ficam intactos.
3. **Leitura 100% Read-Only:** nenhum módulo original (`.mybible`, `.ebapp`, PDF, EPUB, `macula_bible.db`) é alterado.
4. **Telas e decisões aprovadas ficam 100% intocadas:**
   - `www/js/ui/visual-studio-feasts.js` (**Festas** — referência visual aprovada): **NÃO editar**!
   - Menu principal monocromático (E1), etiquetas D3, Configurações (letras escolhidas), Harpa Cristã (1.ª caixa com hinos, 2.ª caixa Letra/Cifras/Partitura, sem criar música), Explorador Capa grande, Rodadas 1–5.
   - Itens pausados: Falantes, NuBerea, Ponto 7, subitem parado do A2 no pré-voo.
   - Itens removidos (nunca reintroduzir): cópias dentro da Exegese, atalhos de rodapé, popups das 4 áreas, OCR por IA no Organizador.
5. **Regra do painel (sem popup):** qualquer atalho entre telas ou clique em referência bíblica usa `onNavigateVerse`, `onOpenResource`, `onOpenTab` ou os eventos já existentes (`app:open-bible`, `app:open-visual-studio`, `app:open-exegesis`), nunca popup.
6. **Erros sempre em pt-BR amigável:** exceção técnica/stack/SQL nunca aparece crua na tela (`sanitizeUserMessage` / `userErrorMessage`); detalhe técnico só no log ou bloco copiável.

---

## 2. Fila Oficial de Execução (`EE-1` → `EE-9`)

| Status | Lote | Escopo | Arq. | Commit |
| :---: | :---: | :--- | :---: | :---: |
| [x] | **EE-1** | Bugs reais no Estudo: fim do JSON cru em `conectivos`/`biografia-palavra`, `set v(val)` + limpeza em `macula-verse-panel.js` | 5 | `5b96e47` |
| [x] | **EE-2** | Preservação real de estado/rascunhos + limpeza de `ev-intro` duplicado no Estudo (Parte 1) | 5 | `e4ce9e5` |
| [x] | **EE-3** | Preservação (Parte 2), paralelismo/fólio inicial em Manuscritos, performance em História/Variantes e `ev-intro` | 5 | `d6860aa` |
| [x] | **EE-4** | Orquestrador `exegesis-modal.js` (metadado único + passagem de token), `perfil-traducao`, `renderizacoes`/`frase-discurso`/`fontes-originais` | 3 | `1f1d566` |
| [x] | **EE-5** | Menu da 1.ª caixa do Estúdio Visual agrupado (5 categorias) + busca sem acento + 2 Recentes + `onOpenTab`/`onOpenExegesis` | 3 | `17af91a` |
| [x] | **EE-6** | `Consulta e Alinhamentos` na 2.ª caixa + degradação independente (`Promise.allSettled`) + fim de rolagem dupla interna no Estúdio Visual | 5 | `92c3a81` |
| [x] | **EE-7a** | Preservação de filtros/seleção com `preservedViewState` no Estúdio Visual — Texto e Discurso | 5 | `710f2a3` |
| [x] | **EE-7b** | Preservação de filtros/seleção com `preservedViewState` no Estúdio Visual — Redes, História e Geografia | 5 | `647fff7` |
| [x] | **EE-8** | Atalhos cruzados contextuais entre ferramentas irmãs (ZERO fusão, mantendo passagem/livro) | 5 | `3300404` |
| [x] | **EE-9** | Polimento de tokens de tema (`paper`/`sepia`/`dark`/`midnight`/`oled`) e rolagem única nas 3 abas legadas mais divergentes | 3 | `c8f6b8c` |

*(Total: 10 lotes curtos; todos entre 3 e 5 arquivos; zero conflito com `preflight.js`.)*

---

## 3. Especificação Exaustiva por Lote

---

### Lote `EE-1` — Bugs Reais de Dados e Controles no Estudo (5 arquivos)

- **Camadas afetadas:** `ui/` (extração de formatador puro + correção em 3 telas e 1 seção existente).
- **Arquivos (5):**
  1. **Novo:** `www/js/ui/ubs-lexicon-format.js`
  2. `www/js/ui/fontes-novas-sections.js`
  3. `www/js/ui/exegesis-connectives-view.js`
  4. `www/js/ui/exegesis-word-biography-view.js`
  5. `www/js/ui/macula-verse-panel.js`

#### Causa real verificada no código (`544a00e`)
1. `exegesis-connectives-view.js:414-420` renderiza `JSON.stringify(data)` diretamente dentro de `<div class="ev-muted">` no grupo `lexicos` — o Fabio vê código JSON cru com chaves e colchetes em vez do verbete em português! Além disso, o rótulo da seção fala em `"LSJ e léxicos"` quando a consulta real lê exclusivamente o dicionário semântico UBS (`UBSOpenLicense.ebapp`).
2. `exegesis-word-biography-view.js:213-220` renderiza `JSON.stringify(JSON.parse(row.dados_json || '{}'))` diretamente em `lexicosBody` — o mesmo vazamento de JSON cru.
3. `fontes-novas-sections.js:79-91` e `235-297` já possuem o formatador validado em produção (`limparMarcacaoUbs`, `ubsVerbeteHtml`, `ubsSentidoHtml`) que entende exatamente o esquema real de `UBSOpenLicense.ebapp` (`dados.Lemma`, `dados.BaseForms[].PartsOfSpeech`, `RelatedLemmas`, `LEXMeanings[].LEXDomains/LEXSubDomains/LEXEntryCode/LEXSenses[]` com `LanguageCode === 'pt'`, `Glosses`, `DefinitionLong`/`DefinitionShort`, `Comments`, `LEXCollocations`, `LEXReferencesPt` e `dados.Notes[]`).
4. `macula-verse-panel.js:411` tem `get v() { return v; }, set v(v) { v = v; }` — sombreamento de parâmetro faz o setter atribuir o parâmetro a si mesmo, virando um no-op silencioso.
5. `macula-verse-panel.js:1248` ainda cita o módulo antigo excluído `biblical_sacrifices.db` numa mensagem visível.

#### O que fazer (contrato exato)
1. **Criar `www/js/ui/ubs-lexicon-format.js`** (módulo puro de formatação, sem estado nem side effects):
   - Exportar `parseUbsJsonSafe(text)`: devolve objeto/array parseado ou `null` sem nunca lançar exceção.
   - Exportar `limparMarcacaoUbs(text)`: move a lógica exata de `fontes-novas-sections.js:82-91` (`{L:palavra<...>}` → `palavra`, `{D:93.405}` → `(domínio 93.405)`, remove `{S:...}`/`{N:...}`, limpa `|` e espaços duplicados).
   - Exportar `formatUbsVerbeteHtml(row, escapeHtml, { compact = false, maxSenses = 0 } = {})`:
     - Entrada: linha retornada por `ubsDicionarioPorStrong` (`{ lema, lingua, strongs, dados_json }`) + função `escapeHtml`.
     - Saída: HTML editorial limpo com lema, idioma, códigos Strong, classe gramatical em pt-BR, domínios semânticos, glosas em negrito, definição limpa (via `limparMarcacaoUbs`), comentários, expressões/colocações, referências e notas em português.
     - Se `dados_json` estiver vazio/inválido ou sem sentidos em pt-BR, mostra texto honesto em pt-BR (`"Sentido sem definição em português neste módulo."`), **nunca** `JSON.stringify` nem código cru.
     - Se `compact: true` (usado nos grupos colapsáveis de `conectivos` e `biografia-palavra`), usa classes/tipografia compatíveis com `.ev-card` / `.ev-muted` e respeita `maxSenses` se fornecido (por padrão mostra todos os sentidos, respeitando a regra de não truncar com "Mostrar mais" desnecessário).
2. **`www/js/ui/fontes-novas-sections.js`:**
   - Importar `limparMarcacaoUbs` e `formatUbsVerbeteHtml` de `./ubs-lexicon-format.js` e reutilizar dentro de `ubsVerbeteHtml(row)` (mantendo aparência e rodapé de licença UBS/ARC idênticos).
3. **`www/js/ui/exegesis-connectives-view.js`:**
   - Substituir o trecho de `JSON.stringify(data)` (L414–420) por `formatUbsVerbeteHtml(row, esc, { compact: true })`.
   - Atualizar o rótulo da seção de `"LSJ e léxicos"` (ou menção a LSJ quando a fonte é UBS) para `"Dicionário semântico UBS"`, mantendo claro no rodapé que o português é o oficial da UBS (não necessariamente ARC).
4. **`www/js/ui/exegesis-word-biography-view.js`:**
   - Substituir o trecho de `JSON.stringify(JSON.parse(row.dados_json || '{}'))` (L213–220) por `formatUbsVerbeteHtml(row, esc, { compact: true })`.
5. **`www/js/ui/macula-verse-panel.js`:**
   - Linha 411: corrigir `set v(val) { v = val; }` (ou `set v(next) { v = next; }`).
   - Linha 1248: remover menção obsoleta a `biblical_sacrifices.db`, mantendo texto claro em pt-BR alinhado aos módulos atuais.

#### Invariantes
- `ubs-dicionario` dentro do Texto Original (aba Palavra) continua exibindo os mesmos verbetes, licença CC BY-SA 4.0 e aviso de português UBS.
- Nenhum caractere `{` ou `"BaseForms"` ou `"LEXMeanings"` cru aparece na tela em `conectivos` ou `biografia-palavra`.
- Nenhuma assinatura exportada de `fontes-novas-sections.js` muda.

---

### Lote `EE-2` — Preservação Real de Estado/Rascunhos + Fim de `ev-intro` Duplicado no Estudo — Parte 1 (5 arquivos)

- **Camadas afetadas:** `ui/` (ciclo de vida e preservação de estado).
- **Arquivos (5):**
  1. `www/js/ui/exegesis-translation-questions-view.js`
  2. `www/js/ui/exegesis-constructions-view.js`
  3. `www/js/ui/exegesis-syntax-punctuation-view.js`
  4. `www/js/ui/exegesis-word-biography-view.js`
  5. `www/js/ui/exegesis-wordplay-view.js`

#### Causa real verificada no código (`544a00e`)
- Todas essas 5 telas usam `preservedViewState(...)`, porém ao montar chamam `run()`/`runSearch()` incondicionalmente no final da função `mount...`, e dentro de `run()` sobrescrevem `state.index = 0`, `state.decision = ''`, `state.justification = ''`, `state.openGroups`, `state.compareKeys`, `state.selectedId`, `state.bookFilter`. Resultado prático: o Fabio começa a redigir uma decisão em **Perguntas de Tradução**, clica em *"Palavra no Texto Original"* para conferir um verbo e, ao voltar, **perde todo o rascunho digitado**!
- Em `exegesis-translation-questions-view.js`, o botão diz `"Salvar decisão no Editor de Texto"` enquanto o serviço grava em Notas/Estudo e o toast diz `"Decisão salva em Notas/Estudo"`.
- Em 4 dessas 5 telas (`perguntas-traducao`, `construcoes-gramaticais`, `sintaxe-pontuacao`, `biografia-palavra`), a frase de `ev-intro` repete praticamente o mesmo conteúdo já explicado em `<details class="ev-about">`.

#### O que fazer (contrato exato)
1. **Regra uniforme de preservação (mesmo padrão seguro de `exegesis-passage-dossier-view.js`):**
   - Guardar em `preserved` a **chave do alvo** do resultado salvo:
     - Telas por versículo (`perguntas-traducao`, `sintaxe-pontuacao`): `targetKey = "${book}:${chapter}:${verse}"`.
     - Tela por trecho (`raizes-jogos`): `targetKey = "${book}:${chapter}:${startVerse}:${endVerse}"` (também preservar `startVerse`/`endVerse`).
     - Telas por palavra (`construcoes-gramaticais`, `biografia-palavra`): `targetKey = "${strong}|${lemma}"`.
   - No `mount...`:
     - Calcular `incomingKey` a partir dos argumentos recebidos (`book/chapter/verse` ou `strong/lemma`).
     - Se `preserved.result && preserved.targetKey === incomingKey`: restaurar `state.result`, `openGroups`, `index`, `decision`, `justification`, `extraPaths`, `compareKeys`, `selectedId`, `bookFilter` e `scrollTop`, chamar `render()` e **NÃO** chamar `run()`/`runSearch()`!
     - Caso contrário (primeira abertura ou passagem/palavra realmente mudou): chamar `run()`/`runSearch()` normalmente.
   - Salvar em `preserved` tanto no `destroy()` quanto ao digitar/trocar estado importante (especialmente `decision` e `justification` em `perguntas-traducao`, garantindo que nem troca abrupta de aba perca rascunho).
   - Quando `navigateTo(nextBook, nextChapter, nextVerse)` for chamado pelo seletor da 2.ª caixa (passagem realmente mudou): atualizar alvo e rodar `run()`/`runSearch()`.
2. **Alinhamento de rótulo em `exegesis-translation-questions-view.js`:**
   - Alinhar rótulo do botão de salvar decisão para `"Salvar decisão em Notas/Estudo"` (coerente com o toast e destino real).
   - Preservar também `extraPaths` (Bíblias extras marcadas pelo usuário) em `preserved`.
3. **Fim de textos duplicados (`ev-intro` × `<details class="ev-about">`):**
   - Nas 4 telas deste lote que possuem `ev-intro` + `ev-about` redundantes (`perguntas-traducao`, `construcoes-gramaticais`, `sintaxe-pontuacao`, `biografia-palavra`), manter **1 frase curta e direta** em `ev-intro` (o que a tela mostra) e deixar dentro de `<details class="ev-about">` apenas **como usar / fontes / critérios** — sem repetir a mesma frase nos dois lugares.

#### Invariantes
- Trocar livro/capítulo/versículo na 2.ª caixa ou clicar no botão principal de busca da tela SEMPRE executa nova consulta normalmente.
- Nenhuma decisão/nota é salva automaticamente sem o clique explícito do usuário.
- Voltar para a tela no mesmo versículo/palavra restaura exatamente o rascunho, grupos abertos e rolagem.

---

### Lote `EE-3` — Preservação (Parte 2), Velocidade em Manuscritos/Variantes e `ev-intro` (5 arquivos)

- **Camadas afetadas:** `ui/` (performance de carregamento, preservação de estado e limpeza editorial).
- **Arquivos (5):**
  1. `www/js/ui/exegesis-verbal-aspect-view.js`
  2. `www/js/ui/exegesis-ot-lxx-nt-view.js`
  3. `www/js/ui/exegesis-manuscript-reader-view.js`
  4. `www/js/ui/exegesis-reading-history-view.js`
  5. `www/js/ui/exegesis-variants-impact-view.js`

#### Causa real verificada no código (`544a00e`)
1. `exegesis-verbal-aspect-view.js:349-353` restaura `preserved` mas chama `runSearch()` imediatamente, zerando `selectedVerb` e recarregando tudo; além disso, o botão `"Ver no Texto Original"` (`[data-va-open-original]`, L328–330) chama `onOpenResource('macula')` sem passar o verbo clicado (`book/chapter/verse/strong/lemma/surface`).
2. `exegesis-ot-lxx-nt-view.js` tem o mesmo padrão de chamar `run()` incondicionalmente no mount apesar de usar `preservedViewState`.
3. `exegesis-manuscript-reader-view.js:61-62` executa `await downloadFolios(); loadCntr();` em sequência (a transcrição local CNTR fica travada esperando a rede baixar imagens dos fólios!) e linha 44 crava `folioId: 'p52-recto'` mesmo quando o Fabio abre a tela a partir de outra passagem.
4. `exegesis-reading-history-view.js` chama `render()` completo a cada callback de progresso de download de fólio (provocando flicker e reconstrução pesada do DOM no tablet).
5. `exegesis-variants-impact-view.js` chama `loadDetail(focus)` dentro de `run()` antes do `finally` desligar `state.busy`, gerando duplo render com flash visual.
6. As 3 últimas telas (`leitor-manuscrito`, `historia-leitura`, `variantes-impacto`) também duplicam frase entre `ev-intro` e `ev-about`.

#### O que fazer (contrato exato)
1. **`exegesis-verbal-aspect-view.js`:**
   - Aplicar a mesma guarda de `preserved.targetKey` (`"${book}:${chapter}:${startVerse}:${endVerse}"`) para não rodar `runSearch()` quando o resultado preservado já corresponde ao trecho atual (mantendo `hiddenCategories`, `selectedVerb` e rolagem).
   - No clique de `[data-va-open-original]`: se houver `state.selectedVerb`, chamar:
     ```js
     onOpenResource('macula', {
       book: state.selectedVerb.book,
       chapter: state.selectedVerb.chapter,
       verse: state.selectedVerb.verse,
       token: {
         strong: state.selectedVerb.strong || '',
         lemma: state.selectedVerb.lemma || '',
         surface: state.selectedVerb.surface || ''
       }
     });
     ```
     (compatível mesmo antes do `EE-4`, pois `onOpenResource` atual simplesmente ignora o 2.º argumento se ainda não atualizado, e no `EE-4` passa a aplicá-lo!).
2. **`exegesis-ot-lxx-nt-view.js`:**
   - Aplicar guarda de `preserved.targetKey` no mount (preservando `result`, `openGroups` e rolagem quando alvo não mudou).
3. **`exegesis-manuscript-reader-view.js`:**
   - Após `state.data = await loadManuscriptData()`, **selecionar o fólio inicial combinando com a passagem atual** (`book/chapter/verse`): procurar primeiro fólio com mesmo `[book, chapter, verse]`, senão mesmo `[book, chapter]`, senão mesmo `book`, senão manter `preserved.folioId` ou fallback `'p52-recto'`.
   - Disparar `loadCntr()` **em paralelo** com `downloadFolios()` (`Promise.allSettled([downloadFolios(), loadCntr()])`) para a transcrição CNTR local aparecer imediatamente mesmo offline ou enquanto as imagens baixam!
   - Atualizar apenas um marcador `[data-mr-progress]` durante o progresso de download em vez de reconstruir o DOM inteiro a cada imagem, renderizando o fólio ao concluir.
   - Limpar repetição entre `ev-intro` e `ev-about`.
4. **`exegesis-reading-history-view.js`:**
   - Durante o progresso de `ensureFoliosDownloaded`, atualizar apenas o elemento `[data-rh-progress]` (texto + largura da barra), fazendo `render()` completo apenas quando o download termina (ou quando cada imagem realmente muda de estado se visível).
   - Limpar repetição entre `ev-intro` e `ev-about`.
5. **`exegesis-variants-impact-view.js`:**
   - Em `run()`, atualizar `state.busy = false` antes/junto do detalhe final (ou carregar o detalhe e renderizar uma única vez no fim), eliminando o double-render intermediário com `busy: true`.
   - Limpar repetição entre `ev-intro` e `ev-about`.

#### Invariantes
- `cntrSeq` (proteção contra corrida do lote A17b em `leitor-manuscrito`) continua intacto.
- Modo treino, camadas de transcrição, zoom e cache offline de fólios continuam idênticos.

---

### Lote `EE-4` — Orquestrador do Estudo, Passagem de Palavra/Token e Limpeza da 1.ª Caixa (3 arquivos)

- **Camadas afetadas:** `state/` + `ui/` (orquestração do Estudo e fluxo de palavra selecionada).
- **Arquivos (3):**
  1. `www/js/ui/exegesis-modal.js`
  2. `www/js/ui/exegesis-translator-profile-view.js`
  3. `www/js/ui/macula-verse-panel.js`

#### Causa real verificada no código (`544a00e`)
1. `exegesis-modal.js` repete 3 vezes a mesma cadeia manual de 14 IDs (`L560-561`, `L593-594`, `L741-742`), 14 vezes o mesmo callback `onNavigateVerse` (`L1222-1522`) e 5 vezes o mesmo callback `onOpenResource` (`L1307-1500`).
2. `exegesis-translator-profile-view.js:382-384` chama `onOpenResource('biografia-palavra')` sem atualizar `macSharedState.selectedToken` com a palavra (`state.strong`/`state.lemma`) que o usuário pesquisou — então a Biografia da Palavra abre com a palavra errada (`H2617` padrão ou palavra anterior)!
3. `macula-verse-panel.js`:
   - Na aplicação `renderizacoes`, se `sharedState.selectedToken` estiver vazio quando o Fabio entra direto nela, a tela fica esperando seleção manual em vez de já destacar a primeira palavra de conteúdo (com código Strong) do versículo ativo.
   - Em `frase-discurso`, não há atalho rápido para irmãs diretas de discurso (`Conectivos`, `Sintaxe e Pontuação`, `Tempos e Aspecto`) no mesmo versículo.
   - Em `fontes-originais`, clicar numa palavra com código Strong/lema nos painéis externos não atualiza `sharedState.selectedToken`.

#### O que fazer (contrato exato)
1. **`www/js/ui/exegesis-modal.js`:**
   - Enriquecer `RESOURCE_TABS` com metadados explícitos: `{ id, label, usesPassageBox: boolean, hintKind: 'ref' | 'custom', customHint?: string }`.
   - Criar helper `usesPassageBox(resId)` consultando `RESOURCE_TABS` — substitui as 3 cadeias repetidas de 14 IDs (`L560`, `L593`, `L741`), mantendo comportamento 100% idêntico para todas as 22 aplicações!
   - Extrair helper único `navigateFromExegesisApp(parsed)` (substitui as 14 cópias de `onNavigateVerse` nas sub-aplicações de evidência, preservando o comportamento especial de `macula` e `referencias`).
   - Extrair helper único `openExegesisResource(resource, payload = null)`:
     - Aceita tanto `openExegesisResource('study', studyIdString)` (retrocompatível com `dossie-passagem`!) quanto `openExegesisResource('biografia-palavra', { book, chapter, verse, token, studyId })`.
     - Se `payload` for objeto:
       - Atualiza `exgState.book/chapter/verse` se fornecidos;
       - Atualiza `macSharedState.selectedToken` se `payload.token` tiver `strong` ou `lemma`;
       - Atualiza `exgState.activeStudyId` se `payload.studyId` existir.
     - Passar `onOpenResource: openExegesisResource` para **todas** as sub-aplicações do Estudo (incluindo `mountMaculaVersePanel`, `variantes-impacto`, `perfil-traducao`, `tempos-aspecto`, `perguntas-traducao`, `historia-leitura`, `dossie-passagem`). Manter os callbacks específicos de `mountMaculaVersePanel` (`onOpenConstructions`, `onOpenConnectives`, `onOpenSyntaxPunctuation`, `onOpenWordBiography`, `onOpenRhetoric`) delegando para `openExegesisResource` (zero quebra de assinatura!).
   - Na 1.ª caixa (`GROUPS`, L672–676): manter os 3 grupos aprovados (`Texto e língua`, `Análise`, `Escrita`), busca sem acento e 2 Recentes, apenas refinando a ordem interna para aproximar irmãs diretas:
     - **Texto e língua (10):** `macula`, `fontes-originais`, `renderizacoes`, `biografia-palavra`, `construcoes-gramaticais`, `frase-discurso`, `conectivos`, `sintaxe-pontuacao`, `tempos-aspecto`, `raizes-jogos`.
     - **Análise (9):** `variantes-versoes`, `variantes-impacto`, `leitor-manuscrito`, `historia-leitura`, `at-lxx-nt`, `perguntas-traducao`, `perfil-traducao`, `dossie-passagem`, `referencias`.
     - **Escrita (3):** `notes`, `study`, `lousa-caneta`.
     *(Conferir: 10 + 9 + 3 = 22 aplicações exatas!)*
2. **`www/js/ui/exegesis-translator-profile-view.js`:**
   - No clique de `[data-pt-biografia]`: enviar `{ token: { strong: state.strong, lemma: state.lemma } }` para `onOpenResource('biografia-palavra', ...)`.
   - Adicionar `preservedViewState('translator-profile')` para preservar `strong/lemma/scope/sampleSize/result/openGroups` ao trocar de aba e voltar (mantendo `stale` coerente quando mudar Bíblia/escopo).
3. **`www/js/ui/macula-verse-panel.js`:**
   - Em `renderizacoes`: ao carregar os tokens do versículo, se `sharedState.selectedToken` estiver vazio ou não pertencer ao versículo e ainda não houver seleção manual, pré-selecionar o primeiro token de conteúdo com `strong` (substantivo/verbo/adjetivo se houver, senão o primeiro token com `strong`), evitando tela inicial vazia.
   - Em `frase-discurso`: incluir uma linha discreta de atalhos rápidos (`mac-btn` / `ev-chip` sóbrio) para **Conectivos**, **Sintaxe e Pontuação** e **Tempos e Aspecto** usando `onOpenConnectives` / `onOpenSyntaxPunctuation` / `onOpenResource('tempos-aspecto')`.
   - Em `fontes-originais`: quando o usuário tocar/selecionar uma palavra com código Strong ou lema nos painéis externos, atualizar `sharedState.selectedToken` para que ir a `Renderizações` ou `Biografia da Palavra` leve aquela palavra junto.

#### Invariantes
- Todas as 22 aplicações abrem no `preflight.js` sem erro.
- A busca e os 2 Recentes da 1.ª caixa do Estudo continuam funcionando exatamente como na Rodada 2 proposta 2.
- Notas, Editor de Texto e Lousa Caneta não têm alteração em seus fluxos de gravação/exclusão.

---

### Lote `EE-5` — Menu da 1.ª Caixa do Estúdio Visual Agrupado + Busca + Recentes + Ponte de Atalhos (3 arquivos)

- **Camadas afetadas:** `ui/` (navegação principal do Estúdio Visual).
- **Arquivos (3):**
  1. `www/js/ui/visual-studio-registry.js`
  2. `www/js/ui/visual-studio-topbar.js`
  3. `www/js/ui/visual-studio-modal.js`

#### Causa real verificada no código (`544a00e`)
- `visual-studio-topbar.js` exibe as **50 ferramentas em uma lista plana gigante** na 1.ª caixa, sem busca, sem Recentes e sem divisões de seção — apesar de a classe CSS `.vs-top-sec` já existir no próprio arquivo (`L85-92`)! Em um tablet de 8,8" (Legion Y700), localizar uma entre 50 ferramentas exige rolagem longa toda vez.
- O Estudo já tem busca + Recentes + grupos na 1.ª caixa (aprovado pelo Fabio na Rodada 2 proposta 2) e funciona muito bem.
- Além disso, as abas de plugin do Estúdio Visual hoje não recebem um callback padronizado `onOpenTab` / `onOpenExegesis` para navegar entre ferramentas irmãs sem popup.

#### O que fazer (contrato exato)
1. **`www/js/ui/visual-studio-registry.js`:**
   - Exportar `VS_CATEGORIES = Object.freeze([...])` com 5 categorias claras e equilibradas:
     1. `{ id: 'texto', label: 'Texto, Língua e Discurso' }` (15 abas): `words`, `macula`, `translations`, `compare`, `xray`, `cooc`, `numq`, `consulta`, `sankey`, `busca-construcao`, `estrutura-retorica`, `mapa-argumento`, `hapax-exclusivos`, `ecos-lexicais`, `radar-divergencia`.
     2. `{ id: 'referencias', label: 'Referências, Catálogos e Fontes' }` (12 abas): `arcs`, `harmony`, `parables`, `miracles`, `prophecies`, `semantic`, `mandamentos`, `marmorto`, `christian-pure`, `sentido-citacao`, `comentarios-paralelos`, `todos-dicionarios`.
     3. `{ id: 'mundo', label: 'Mundo Bíblico, Cultura e História' }` (15 abas): `atlas`, `feasts`, `converter`, `sacrifices`, `epigrafia`, `moedas-fotos`, `estradas`, `lexicos-ubs`, `agricultura-calendario`, `demografia-estimada`, `dinheiro-poder-compra`, `casa-cotidiano`, `templo-camadas`, `cronologia-paralela`, `realia-capitulo`.
     4. `{ id: 'redes', label: 'Redes, Pessoas e Patrística' }` (5 abas): `grafo`, `rede-catena`, `rede-pessoas`, `genealogia-comentarios`, `pessoas-lugares`.
     5. `{ id: 'estudo', label: 'Meu Acervo, Estudos e Hábitos' }` (3 abas): `concordancia-biblioteca`, `mapa-estudos`, `planos-leitura`.
   - *(Conferência matemática obrigatória: 15 + 12 + 15 + 5 + 3 = **50 abas exatas**, todas com os mesmos `id`, `label`, `hint`, `embedded`/`plugin`/`staticCurated` intactos!)*
   - Adicionar `category: '<id>'` em cada uma das 50 entradas de `VS_TABS`.
2. **`www/js/ui/visual-studio-topbar.js`:**
   - Atualizar `openVisualStudioToolsDropdown` (mantendo assinatura compatível!) para exibir:
     - Campo de busca no topo do menu (`type="search"`, placeholder `"Buscar ferramenta…"`, `aria-label="Buscar ferramenta no Estúdio Visual"`), filtrando por `label` e `hint` com normalização sem acento (`normalize('NFD').replace(/[\u0300-\u036f]/g, '')`), sem autofocus agressivo que suba teclado por acidente no tablet (igual ao Estudo!).
     - Seção `"Recentes"` (até 2 últimas ferramentas usadas, lidas de `gobible_vs_recentes_v1` — só aparece quando não há busca ativa ou quando casa com a busca; evita repetir se preferir, ou mostra como no Estudo).
     - As 5 seções `.vs-top-sec` seguindo `VS_CATEGORIES`, escondendo grupos sem correspondência durante a busca e exibindo estado vazio `"Nenhuma ferramenta com esse nome."` quando 0 resultados.
     - Anel `:focus-visible` acessível, fechamento com `Escape` e clique fora, rolagem suave dentro do popover em `800×1280` e `1280×800` sem estourar altura da tela.
3. **`www/js/ui/visual-studio-modal.js`:**
   - Ao selecionar uma ferramenta pelo menu da 1.ª caixa, registrar o `tabId` em `gobible_vs_recentes_v1` (máx. 2 itens únicos, com `try/catch` defensivo).
   - Em `createPluginTopControlsBridge(tabId)`, adicionar dois callbacks opcionais disponíveis automaticamente para TODAS as abas de plugin (sem mexer nas 50 entradas de `TAB_MOUNTS`!):
     - `onOpenTab(nextTabId, opts = {})`: valida se `nextTabId` existe em `VS_TAB_IDS`; se `opts.book`/`opts.chapter`/`opts.verse` forem informados, atualiza `selectedBook`/`selectedChapter` (e `initialBook/initialChapter/initialVerse` locais) antes de trocar `activeHubTab` e renderizar a nova aba + sincronizar a barra superior.
     - `onOpenExegesis(resourceId, opts = {})`: dispara `window.dispatchEvent(new CustomEvent('app:open-exegesis', { detail: { resource: resourceId, book: opts.book || selectedBook, chapter: opts.chapter || selectedChapter, verse: opts.verse || 1, ...opts } }))` (pela regra do painel, sem popup).

#### Invariantes
- `VS_TABS.length === 50`, `VS_TAB_IDS` preserva exatamente os mesmos 50 IDs; `preflight.js` abre todas as 50 abas sem erro.
- A barra superior de 2 caixas do Estúdio Visual não muda de altura, cor nem posição.

---

### Lote `EE-6` — `Consulta e Alinhamentos` na 2.ª Caixa + Degradação Independente + Rolagem Única no Estúdio Visual (5 arquivos)

- **Camadas afetadas:** `ui/` (contrato da 2.ª caixa, resiliência de dados e rolagem única no tablet).
- **Arquivos (5):**
  1. `www/js/ui/visual-studio-consulta.js`
  2. `www/js/ui/visual-studio-arcs.js`
  3. `www/js/ui/visual-studio-numq.js`
  4. `www/js/ui/visual-studio-atlas.js`
  5. `www/js/ui/visual-studio-macula.js`

#### Causa real verificada no código (`544a00e`)
1. `visual-studio-consulta.js:1-59` é a **única aba das 50** que ignora completamente `docked`, `registerTopControls` e `syncTopControls` (apesar de `visual-studio-modal.js:1566` já passar `...createPluginTopControlsBridge('consulta')`!). Além disso:
   - Usa `Promise.all([alinhamentosDoVersiculo(...), consultaDoVersiculo(...)])` na linha 48: se o módulo `AlinhamentosJFA11.ebapp` não estiver instalado (ou falhar), a exceção derruba a tela inteira e esconde `ConsultaULTUST.ebapp` mesmo estando instalado!
   - Exibe `err.message` cru na tela (linha 53) sem `sanitizeUserMessage`.
   - Não possui proteção contra corrida (`runSeq`), não possui estado de carregamento claro e repete texto rígido `"a ARC é o padrão"` em vez de usar `comparison-version-picker` opcional.
2. Nas 4 telas legadas `visual-studio-arcs.js` (`L120`, `L212`, `L245`), `visual-studio-numq.js` (`L146`), `visual-studio-atlas.js` (`L673`) e `visual-studio-macula.js`, containers internos com `max-height: 360px/440px; overflow-y: auto` disputam rolagem vertical com o container principal `#vs-body`, travando o dedo/caneta ao rolar a página no Legion Y700.

#### O que fazer (contrato exato)
1. **`www/js/ui/visual-studio-consulta.js`:**
   - Destruturar `{ initialBook, initialChapter, initialVerse, docked, registerTopControls, syncTopControls, onNavigateVerse }` das opções.
   - Registrar os controles de passagem (Livro, Capítulo, Versículo + versão de comparação opcional via `comparison-version-picker`) na **2.ª caixa** via `registerTopControls` / `syncTopControls` quando `docked === true` (resumo curto na 2.ª caixa: ex. `"Gn 1:1"`), mantendo controles inline somente quando `!docked`.
   - Trocar `Promise.all` por `Promise.allSettled`:
     - Cartão 1 (**Alinhamento JFA11**): mostra resultado, estado vazio honesto ou aviso claro de módulo ausente (sem derrubar o Cartão 2!).
     - Cartão 2 (**Consulta unfoldingWord — ULT/UST/ULB**): mostra resultado, estado vazio honesto ou aviso claro de módulo ausente (sem derrubar o Cartão 1!).
     - Cartão opcional acima ou ao lado: texto do versículo na **versão de comparação escolhida** pelo usuário (`comparison-version-picker`, sem impor ARC).
   - Adicionar `runSeq` (ignora resposta atrasada se o usuário trocar de versículo ou sair da aba), estado visual de carregamento (`renderStatusBox({ kind: 'loading', ... })`) e sanitização de erro via `sanitizeUserMessage` (nunca stack/SQL cru).
   - Retornar função `cleanup()` cancelando `destroyed = true`.
2. **`www/js/ui/visual-studio-arcs.js`, `visual-studio-numq.js`, `visual-studio-atlas.js`, `visual-studio-macula.js`:**
   - Remover `max-height` + `overflow-y: auto` dos painéis de lista/grade internos que competem verticalmente com `#vs-body`, deixando o conteúdo fluir naturalmente na rolagem única de `#vs-body`.
   - **CUIDADO obrigatório:** manter intacto qualquer `overflow-x: auto` necessário para gráficos largos / SVG de arcos / tabelas largas, e não quebrar nenhum botão de filtro, drill-down ou clique de versículo.

#### Invariantes
- `consulta` exibe 2.ª caixa limpa com referência ativa quando acoplado, abre sem erro mesmo sem um dos dois `.ebapp` instalados e nunca expõe erro técnico cru.
- Zero overflow horizontal novo em `800×1280` e `1280×800` nas 5 abas; SVG dos arcos continua interativo e legível.

---

### Lote `EE-7a` — Preservação de Filtros e Seleção no Estúdio Visual — Texto e Discurso (5 arquivos)

- **Camadas afetadas:** `ui/` (memória de sessão por aba).
- **Arquivos (5):**
  1. `www/js/ui/visual-studio-hapax.js`
  2. `www/js/ui/visual-studio-echoes.js`
  3. `www/js/ui/visual-studio-syntax-search.js`
  4. `www/js/ui/visual-studio-rhetoric.js`
  5. `www/js/ui/visual-studio-argument-map.js`

#### Causa real verificada no código (`544a00e`)
- Ao trocar para outra aba do Estúdio Visual ou seguir um versículo na Bíblia e voltar, estas 5 telas remontam do zero perdendo o livro selecionado, filtro de busca, padrões escolhidos, grupos abertos e resultados já calculados.

#### O que fazer (contrato exato)
- Usar o utilitário já existente `preservedViewState('<chave>')` (`www/js/ui/preserved-view-state.js`) em cada uma das 5 telas:
  - Preservar estado relevante da UI e resultado atual:
    - `visual-studio-hapax.js`: `scope`, `book`, `kind`, `query`, `result`, `openGroups`.
    - `visual-studio-echoes.js`: `book`, `minShared`, `query`, `result`, `openGroups`.
    - `visual-studio-syntax-search.js`: `testament`, `book`, `role`/`pattern`/`voice`/filtros de construção, `result`, `openGroups` (e aproveitar para conferir que não há `overflow-y: auto` preso competindo com `#vs-body`).
    - `visual-studio-rhetoric.js`: `book`, `chapter`, `kindFilter`, `selectedId`, `result`, `openGroups`.
    - `visual-studio-argument-map.js`: `book`, `selectedSection`, `result`, `openGroups`.
  - **Regra de ouro:** se o usuário abrir a aba novamente no mesmo contexto (sem `opts` forçando outro livro diferente), reaproveita o estado/resultado preservado sem refazer consultas pesadas; se `opts` pedir explicitamente outro livro/passagem (ex.: vindo de atalho cruzado do `EE-8`), respeita o novo contexto e recarrega!
  - Preservar intactos os `createVerseTextLoader`, `createSentinelTracker`, `AbortSignal` (Hapax) e `cleanup()` adicionados no lote `UX-5`!

#### Invariantes
- `cleanup()` continua chamando `dispose()`/`clearAll()` nos loaders/sentinelas do `UX-5` (zero regressão de `UX-5`!).
- Botão Atualizar / trocar filtro sempre recalcula normalmente.

---

### Lote `EE-7b` — Preservação de Filtros e Seleção no Estúdio Visual — Redes, História e Geografia (5 arquivos)

- **Camadas afetadas:** `ui/` (memória de sessão por aba).
- **Arquivos (5):**
  1. `www/js/ui/visual-studio-catena-network.js`
  2. `www/js/ui/visual-studio-people-network.js`
  3. `www/js/ui/visual-studio-commentary-genealogy.js`
  4. `www/js/ui/people-places-map-view.js`
  5. `www/js/ui/visual-studio-parallel-chronology.js`

#### O que fazer (contrato exato)
- Aplicar o mesmo padrão limpo de `preservedViewState('<chave>')` preservando filtros, busca, nó/pessoa/lugar selecionado e resultado atual ao sair e voltar:
  - `visual-studio-catena-network.js`: `book`, `chapter`, `verse`, `century`/`fatherFilter`, `selectedNode`, `result`.
  - `visual-studio-people-network.js`: `personId`, `query`, `depth`/filtros, `result`.
  - `visual-studio-commentary-genealogy.js`: `book`, `chapter`, `verse`, `query`, `selectedId`, `result`.
  - `people-places-map-view.js`: `mode`, `personId`, `placeName`, `query` — **atenção:** se `opts.initialPeoplePlaces` vier preenchido (abertura direta de Personagens ou Mapas), ele SEMPRE tem prioridade sobre o estado preservado!
  - `visual-studio-parallel-chronology.js`: `periodFilter`, `laneFilters`, `query`, `selectedEventId`.
- Preservar 100% do `cleanup()` (incluindo timer de busca de `people-places-map-view.js` e sentinelas/loaders do `UX-5`).

#### Invariantes
- Abertura direta em `Pessoas e Lugares` vindo de Personagens/Mapas continua focando na pessoa/lugar clicado.
- Zero vazamento de timer ou sentinela ao trocar de aba rapidamente.

---

### Lote `EE-8` — Atalhos Cruzados Contextuais entre Ferramentas Irmãs — ZERO Fusão! (5 arquivos)

- **Camadas afetadas:** `ui/` (navegação cruzada entre ferramentas complementares).
- **Arquivos (5):**
  1. `www/js/ui/visual-studio-agriculture.js`
  2. `www/js/ui/visual-studio-money.js`
  3. `www/js/ui/visual-studio-realia.js`
  4. `www/js/ui/visual-studio-hapax.js`
  5. `www/js/ui/exegesis-variants-impact-view.js`

#### Por que este lote é tão útil (e 100% seguro)
- O Fabio pediu explicitamente para **não fundir** ferramentas sem autorização, mas várias ferramentas irmãs se completam na prática do estudo. Colocar **1 barra discreta de atalhos** (`ev-row` com `ev-btn ghost small`, sóbria, sem poluir) transforma ferramentas isoladas em um fluxo contínuo de estudo — **sem tocar em `visual-studio-feasts.js`** (que permanece 100% intocado como referência visual aprovada!).

#### O que fazer (contrato exato)
1. **`visual-studio-agriculture.js`:**
   - Barra discreta no rodapé/seção contextual:
     - `"Ver Festas Bíblicas"` → chama `opts.onOpenTab('feasts')` (só renderiza o botão se `typeof opts.onOpenTab === 'function'`).
     - `"Ver Realia do Capítulo"` → chama `opts.onOpenTab('realia-capitulo')`.
2. **`visual-studio-money.js`:**
   - Barra discreta:
     - `"Conversor de Medidas"` → `opts.onOpenTab('converter')`.
     - `"Moedas e Museus"` → `opts.onOpenTab('moedas-fotos')`.
3. **`visual-studio-realia.js`:**
   - Barra discreta:
     - `"Léxicos da Natureza (UBS)"` → `opts.onOpenTab('lexicos-ubs')`.
     - `"Casa e Cotidiano"` → `opts.onOpenTab('casa-cotidiano')`.
4. **`visual-studio-hapax.js`:**
   - Barra discreta quando um livro está selecionado:
     - `"Ver Ecos Lexicais deste livro"` → `opts.onOpenTab('ecos-lexicais', { book: state.book })`.
5. **`exegesis-variants-impact-view.js`:**
   - Barra discreta no cartão de evidência/detalhe da passagem:
     - `"Variantes e Versões"` → `onOpenResource('variantes-versoes', { book: state.book, chapter: state.chapter, verse: state.verse })`.
     - `"Leitor de Manuscrito"` → `onOpenResource('leitor-manuscrito', { book: state.book, chapter: state.chapter, verse: state.verse })`.
     *(Usando o `onOpenResource` já conectado no `EE-4`; só renderiza se `typeof onOpenResource === 'function'`.)*

#### Invariantes
- ZERO ferramenta fundida, renomeada ou escondida.
- `visual-studio-feasts.js` continua 100% intocado.
- Todos os botões de atalho têm `type="button"`, respeitam `:focus-visible`, não abrem popup e funcionam tanto em `800×1280` quanto em `1280×800`.

---

### Lote `EE-9` — Polimento de Tokens Visuais e Rolagem nas 3 Abas Legadas Mais Divergentes (3 arquivos)

- **Camadas afetadas:** `ui/` (consistência visual nos 5 temas: `paper`, `sepia`, `dark`, `midnight`, `oled`).
- **Arquivos (3):**
  1. `www/js/ui/sacrifices-panel-view.js`
  2. `www/js/ui/visual-studio-semantic.js`
  3. `www/js/ui/visual-studio-fundacao.js`

#### Causa real verificada no código (`544a00e`)
- `sacrifices-panel-view.js` tem ~78 cores hex hardcoded, não segue os cartões `.vs-card` e tem 4 blocos com `overflow-y: auto` internos (`L124`, `L249`, `L725`, `L746`).
- `visual-studio-semantic.js` tem ~51 cores hex hardcoded e regras legadas que não herdam `midnight`/`oled` consistentemente.
- `visual-studio-fundacao.js` (`grafo`, `concordancia-biblioteca`, `sentido-citacao`) tem ~31 cores hex hardcoded.

#### O que fazer (contrato exato)
1. **`www/js/ui/sacrifices-panel-view.js`:**
   - Migrar cores de fundo, superfície, borda, texto e destaque dos 78 hex hardcoded para tokens de `tokens.css` (`--bg-app`, `--bg-surface`, `--bg-card`, `--border`, `--border-strong`, `--text-main`, `--text-muted`, `--accent`, `--accent-soft`, `--ev-fato`, `--ev-inferencia`, `--ev-modelo`).
   - Garantir que todas as variantes escuras usem `[data-theme-mode="dark"]` (cobrindo `dark`, `midnight` e `oled`) com contraste legível (≥4,5:1 no texto).
   - Alinhar bordas/raios/espaçamentos dos cartões ao padrão `.vs-card` (mesma sobriedade do Estúdio Visual) e remover os `max-height` + `overflow-y: auto` presos (`L124`, `L249`, `L725`, `L746`) para rolagem única natural em `#vs-body`.
   - **Manter 100% intactas** todas as 6 seções (Tipos, Consultar, Calculadora, História, Contexto, Versículo), fórmulas da calculadora e botões de ação.
2. **`www/js/ui/visual-studio-semantic.js`:**
   - Migrar cores de superfície/texto/borda/chips dos 51 hex hardcoded para tokens de `tokens.css`, estendendo regras dark para `[data-theme-mode="dark"]` (`dark`/`midnight`/`oled`). Preservar integralmente busca, árvore de tópicos de Nave e clique em referências.
3. **`www/js/ui/visual-studio-fundacao.js`:**
   - Migrar os 31 hex hardcoded para tokens de `tokens.css` (mantendo paleta sóbria e contraste alto nos nós/arestas/cartões do Grafo, Concordância da Biblioteca e Sentido e Citação nos 5 temas `paper`/`sepia`/`dark`/`midnight`/`oled`).

#### Invariantes
- `visual-studio-feasts.js` NÃO é editado.
- Nenhum texto ou badge fica com contraste baixo ou ilegível em `paper`, `sepia`, `dark`, `midnight` ou `oled`.
- Piso tipográfico ≥ 12px (`var(--fs-1, 12px)`) respeitado em todos os rótulos ajustados.

---

## 4. Checklist Obrigatório de Validação por Lote (Zé)

Ao concluir **cada lote** (`EE-1` até `EE-9`):
1. `node --check` em todos os arquivos JS tocados (e conferência de 0 imports ESM quebrados e 0 ciclos estáticos).
2. Render headless em **`800×1280`** (retrato Legion Y700) e **`1280×800`** (paisagem) nos temas **`paper`, `sepia`, `dark`, `midnight` e `oled`**:
   - 0 erros de página ou console real;
   - 0 overflow horizontal;
   - abrir todas as telas tocadas no lote e exercitar os fluxos alterados (ex.: no `EE-1` conferir zero JSON cru em `conectivos`/`biografia-palavra`; no `EE-2` digitar rascunho em `perguntas-traducao`, trocar de tela e voltar verificando preservação; no `EE-5` abrir menu da 1.ª caixa do Estúdio Visual, buscar sem acento e conferir 50 abas em 5 grupos + Recentes; no `EE-6` abrir `consulta` na 2.ª caixa e conferir degradação com um módulo ausente; no `EE-9` conferir contraste nos 5 temas).
3. Marcar `[x]` e o hash do commit na tabela da Seção 2 deste documento.
4. Registrar um resumo objetivo em `docs/estado-atual.md` (seção *"Conversa entre as duas IAs"*), preservando todas as entradas anteriores.
