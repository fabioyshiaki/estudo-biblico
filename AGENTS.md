# AGENTS.md — Guia Mestre do Projeto: Bíblia de Estudo Digital

Este arquivo define a arquitetura, as regras obrigatórias, as convenções de interface e o fluxo de trabalho que todo agente de IA (Google Antigravity / Remote Agents) deve seguir rigorosamente ao ler, corrigir ou evoluir este repositório.

---

## 1. Visão Geral do Projeto

* **Nome do aplicativo:** Bíblia de Estudo Digital.
* **Plataforma alvo:** Exclusivamente **Android**, otimizado para uso intenso em tablet (referência principal: **Lenovo Legion Y700 1.ª geração**, incluindo suporte a caneta stylus).
* **Stack técnica:** HTML5, CSS3, JavaScript (ES Modules puros, sem frameworks pesados de frontend), empacotado com **Capacitor 6** e plugins nativos Java/Android.
* **Filosofia:** *Offline-first*, alta performance para grandes acervos locais (mais de 500 módulos locais, superando 15 GB no armazenamento interno/cartão SD).
* **Compilação (Build):** 100% automatizada via **GitHub Actions** (geração de APK). Não há ambiente Android Studio local; o desenvolvedor opera exclusivamente pelo navegador do tablet.
* **Perfil do operador:** O dono do projeto **não programa**. Toda análise, edição de código, refatoração, verificação de sintaxe e preparação de commits é responsabilidade integral do agente. Ao explicar mudanças ou pedir confirmações, use português claro, direto e sem jargões técnicos desnecessários.

---

## 2. Regras Inegociáveis (Guardrails)

1. **Idioma 100% Português do Brasil (pt-BR):**
   * Todos os textos visíveis ao usuário (menus, botões, rótulos, títulos, toasts, mensagens de erro, instruções e logs amigáveis) devem estar em **português do Brasil**.
2. **Terminologia obrigatória — "Texto Original":**
   * Em **toda a interface visível ao usuário**, use sempre **"Texto Original"** (nunca exiba a palavra "MACULA" em botões, abas, subtítulos, badges ou mensagens).
   * **Atenção:** Mantenha intactos os nomes internos de arquivos, funções, variáveis e rotas de código que já usam `macula` (ex.: `macula-service.js`, `visual-studio-macula.js`, `openMaculaVersePanel`) para não quebrar importações nem o banco `macula_bible.db`.
3. **Leitura estritamente Read-Only nos módulos originais:**
   * O aplicativo lê módulos MySword (`.bbl.mybible`, `.cmt.mybible`, `.dct.mybible`, `.bok.mybible`), theWord, e-Sword, MyBible, EPUB, PDF e bancos SQLite auxiliares.
   * **NUNCA** modifique, sobrescreva ou corrompa os arquivos originais dos módulos do usuário. Todas as anotações, marcações, edições de réplica e preferências ficam em bancos/armazenamentos próprios do aplicativo (IndexedDB, `localStorage` ou pastas dedicadas em `EstudoBiblico/Backups/`).
4. **Arquitetura modular e arquivos curtos:**
   * Evite criar arquivos monolíticos gigantes. Ao adicionar novas funcionalidades complexas, extraia helpers ou sub-módulos dedicados.
5. **Proibido inventar assinaturas ou assumir código:**
   * Antes de editar qualquer arquivo, leia o arquivo real completo e confira os arquivos que o importam ou são importados por ele.
6. **Zero regressões na barra superior unificada:**
   * As áreas acopladas (*docked*) usam a barra superior unificada de **2 caixas** (`workspace-topbar-bridge.js`). Não crie barras de ferramentas redundantes abaixo da barra superior quando o controle pertencer à 1.ª ou 2.ª caixa.

---

## 3. Mapa da Arquitetura do Repositório

### 3.1. Núcleo (`www/js/core/`)
* `app.js`: Orquestrador principal do aplicativo, ciclo de vida dos workspaces, barra superior, eventos globais, gestos horizontais nos leitores principais e sincronização de notas na Bíblia principal.
* `store.js`: Estado global reativo (módulos carregados, livro/capítulo/versículo ativos, preferências visuais, tipografia, filtros de etiquetas).
* `events.js`: Barramento de eventos (`eventBus` e constantes `EVENTS`).
* `canon.js`: Catálogo de livros bíblicos (1–66 + deuterocanônicos 67–73) e formatação de referências.
* `workspace-state.js`: Persistência de memória por área de trabalho (rolagem, aba ativa, último livro/termo).
* `workspace-topbar-bridge.js`: Ponte da barra superior unificada de 2 caixas para todos os workspaces acoplados.
* `app-tabs-bridge.js`: Gerenciamento de abas abertas e popups rápidos (Bíblia, Comentário, Dicionário, Texto Original, IA).
* `swipe-gestures.js`: Motor compartilhado de gestos horizontais (`attachHorizontalSwipeNavigation`) para avançar/voltar páginas sem conflitar com caneta, seleção de texto ou rolagem horizontal interna.
* `bible-refs.js`: Detecção global de referências bíblicas clicáveis e botão flutuante de retorno de salto.
* `logger.js`: Coleta de logs e diagnóstico do sistema.

### 3.2. Ponte Nativa (`www/js/bridge/`)
* `native-bridge.js`: Comunicação com os plugins Java/Android do Capacitor 6 (pool de threads, pool LRU SQLite read-only, listagem de diretórios, criador MySword `msb*`, tradutor de documentos `dt*`, conversão EPUB→PDF).

### 3.3. Formatos, Dados e Persistência (`www/js/formats/`)
* `format-registry.js`: Roteamento de adaptadores por extensão de módulo.
* `mysword-commentary.js`, `mysword-dictionary.js`, `dictionary-lookup.js`: Leitura e busca em módulos MySword e dicionários internos.
* `exegesis-annotations-store.js`: Banco IndexedDB compartilhado (fonte única de verdade para notas multi-âncora, marcações de texto, traços de caneta e edições de réplica). Emite `onExegesisAnnotationsChanged`.
* `verse-user-data.js`: Dados do usuário por versículo, estudos estruturados e ponte de notas abertas (`getOpenNoteId`, `setOpenNoteId`, `listAllExegesisNotes`, `saveExegesisNote`).
* `library-service.js`: Indexação, facetas, capas e consulta da Biblioteca local (PDF e EPUB).
* `macula-service.js`, `original-sources-badges.js`: Consulta off-line ao banco de Texto Original (66 livros, domínios semânticos, gramática, condicionais, falantes, SBLGNT × Nestle 1904).
* `people-service.js`, `events-service.js`, `xref-service.js`, `map-service.js`, `map-gazetteer.js`, `geo-layers-service.js`, `aerial-photos-service.js`, `bible-measures.js`, `companion-dicts.js`, `analytics-service.js`: Serviços de dados bíblicos integrados.

### 3.4. Interface de Usuário (`www/js/ui/`)
* **Leitores Principais:** `reader-view.js` (Bíblia), `commentary-view.js` (Comentários), `dictionary-view.js` (Dicionário), `library-modal.js` e `library-reader-view.js` (Biblioteca PDF/EPUB).
* **Mesa Exegética (`Exegese`):**
  * `exegesis-modal.js`: Casca principal da Exegese (6 aplicações na 1.ª caixa: Bíblia, Comentário, Dicionário, Biblioteca, Notas e Estudo; controles/módulos na 2.ª caixa; gestos horizontais; modal unificado de ações de nota).
  * `exegesis-bible-replica.js`: Réplica da Bíblia na Exegese com paridade total de etiquetas e botão `⋮`.
  * `exegesis-replica-readers.js`: Réplicas de Comentário e Dicionário na Exegese.
  * `exegesis-replica-library.js`: Estante limpa + leitor nativo `mountLibraryReader` dentro da Exegese.
  * `exegesis-notes-app.js`: Aplicativo de Notas sincronizado com o IndexedDB compartilhado.
  * `exegesis-study-editor.js`: Editor de Estudo estilo Word (Ribbon de 6 abas, folha A4, régua, exportação PDF/Word/HTML/MD).
  * `exegesis-markup-engine.js`: Motor de marcações de texto e traço livre/reto da caneta Lenovo.
  * `exegesis-notes-panel.js`: Editor rápido de notas multi-âncora e painel lateral.
* **Estúdio Visual:** `visual-studio-modal.js`, `visual-studio-topbar.js`, `visual-studio-macula.js`, `visual-studio-arcs.js`, `visual-studio-compare.js`, `visual-studio-xray.js`, `visual-studio-cooccurrence.js`, `visual-studio-numq.js` e demais abas analíticas.
* **Ferramentas (`Tools`):** `tools-workspace-modal.js` (orquestrador com 2.ª caixa unificada), `tools-mysword-builder.js` (Criador de módulos `.bbl/.cmt/.dct/.bok`), `tools-doc-translator.js` (Tradutor de PDF/EPUB por IA com retomada).
* **IA, Áudio e Menus:** `gemini-studio-modal.js`, `ai-quick-assistant.js`, `tts-player-bar.js`, `shell-menus.js`, `nav-modal.js`, `sources-modal.js`, `resource-popups.js`.

### 3.5. Inteligência Artificial (`www/js/ai/`)
* `gemini-client.js`, `gemini-config.js`, `gemini-app-bridge.js`, `gemini-screen-translator.js`: Integração com API Gemini (suporte Dual-Instance Pro + Free Tier, cascata anti-429, proteção de termos em línguas originais).

## 4. Contratos e Comportamentos Consolidados (Não Quebrar)

Qualquer alteração futura deve preservar integralmente os comportamentos abaixo, já validados no aplicativo:

### 4.1. Sincronização e Exclusão Permanente de Notas
* **Fonte única de verdade:** O IndexedDB (`exegesis-annotations-store.js`) define quais notas existem. O cache local de HTML rico (`estudo_biblico_exegesis_simple_notes_v1`) usado por `exegesis-notes-app.js` **nunca** pode ressuscitar uma nota já apagada do IndexedDB.
* **Exclusão completa:** Apagar uma nota em qualquer lugar (na área *Notas* ou pelo ícone de nota na Bíblia/Exegese) deve:
  1. Cancelar qualquer auto-save pendente;
  2. Remover do IndexedDB via `deleteExegesisNote(id)`;
  3. Purgar do `localStorage` (`estudo_biblico_exegesis_simple_notes_v1`);
  4. Limpar `setOpenNoteId('')` se era a nota aberta;
  5. Atualizar automaticamente a Bíblia principal (`app.js`) e as réplicas da Exegese via `onExegesisAnnotationsChanged`.
* **Ações ao tocar em qualquer ícone de nota na Exegese:** Mesmo quando há apenas 1 nota vinculada, o clique deve abrir o cartão unificado com as 3 opções: **Ir para área de Notas** (`openNoteById`), **Editar aqui** e **Apagar nota**.

### 4.2. Gestos Horizontais de Navegação (`swipe-gestures.js`)
* Ativos tanto na tela principal (`app.js` sobre `#reader-scroll`) quanto na Exegese (`exegesis-modal.js` sobre `#exg-panes-stage`) para **Bíblia**, **Comentário** e **Dicionário**.
* **Direção padrão:** Deslizar da **direita para a esquerda** avança (`onNext`); deslizar da **esquerda para a direita** volta (`onPrev`).
* **Proteções obrigatórias:** Ignorar gestos quando houver seleção de texto ativa, uso da caneta stylus/modo marcação ativo, modais/menus abertos ou rolagem horizontal interna (tabelas, faixas de chips).
* **Retrocesso de capítulo na Bíblia:** Voltar a partir do capítulo 1 de um livro deve abrir o **último capítulo do livro anterior**.

### 4.3. Biblioteca na Exegese (`exegesis-replica-library.js`)
* Ao abrir qualquer livro PDF ou EPUB na Exegese, deve montar diretamente o leitor nativo **`mountLibraryReader`** (`library-reader-view.js`), mantendo paridade absoluta com a Biblioteca principal (rolagem contínua, modo paginado, zoom, gestos, sumário, busca e TTS).
* A 2.ª caixa da barra superior da Exegese unifica a busca global, categorias/Pessoal e filtros/ordem/visualização da estante.

### 4.4. Editor de Estudo (`exegesis-study-editor.js`)
* O painel lateral de estudos (`☰`) funciona como gaveta flutuante com backdrop clicável e **fecha automaticamente** ao clicar fora dele, no fundo escuro ou ao pressionar `Escape`.

### 4.5. Seletores de Arquivos nas Ferramentas (`tools-mysword-builder.js`, `tools-doc-translator.js`, `tools-workspace-modal.js`)
* O fechamento do seletor pelo fundo escuro deve verificar exatamente o alvo do backdrop (`ev.target.id === '...-picker-backdrop'`) e **nunca** colocar o atributo `data-...-picker-close` no elemento pai que envolve o cartão do seletor.
* Todos os botões de atalho de pasta (*Download*, *Documentos*, *Inbox*, *Biblioteca*, *Módulos*, *Exportações*, *Interno*) devem refletir visualmente o estado ativo (`.is-active` ou `--primary`) correspondente à pasta aberta.

### 4.7. Três tarefas preliminares de PDF; correção 100% local, sem IA e sem exceção (`library-pdf-ocr-audit-engine.js`, `library-pdf-layout-classification.js`)
* A ferramenta **OCR & PDFs Off-line** trabalha nesta ordem explícita: **1) texto na vertical** somente para folha dupla girada na vertical (duas páginas numa folha só; primeiro girar para a orientação de leitura); **2) páginas duplas** (separar esquerda/direita depois); **3) verificar OCR nativo no texto** por último. Um livro pode aparecer em mais de uma etapa, mas o tratamento segue 1 → 2 → 3. **Pronto só depois das três verificações**: texto/OCR bom, auditoria de layout na versão atual, nenhuma folha dupla confirmada e nenhuma folha duvidosa.
* Página simples com texto na vertical **não entra na etapa 1**, nunca é virada nem cortada automaticamente e não vai para a fila só por isso; se também faltar OCR, entra pela etapa 3. O separador local só atua em folha dupla **confirmada pelo conteúdo e pela calha central** (deitada ou girada, girando primeiro); na dúvida, não separa, mantém a folha inteira e reporta para revisão/edição manual. Proporção sozinha nunca autoriza corte. O PDF separado nasce em temporário, é reaberto/validado e só então vira definitivo, com recorte vetorial que preserva resolução/texto.
* Casos reais que o separador precisa tratar folha a folha (livro misto não derruba o livro inteiro): metade em branco de folha de rosto/prefácio confirma pela geometria + calha + contexto de outras duplas confirmadas do mesmo livro (a página em branco é preservada); folha de rosto girada esparsa confirma por calha limpa + OCR esparso dos dois lados; faixa cinza/preta de scanner nas bordas — inclusive cinza médio/gradiente, não só sólida — é aparada na análise e no recorte sem comer margem/texto; folha girada isolada em livro misto é sondada pela própria orientação, sem exigir dominância lateral, e folha escaneada sem texto digital ganha sondagem visual esparsa nas primeiras folhas (confirmando a etapa 1 ou virando dúvida com folha/motivo, nunca sumindo só como Precisa OCR). Confirmado o padrão de dupla do livro, folhas seguintes com a mesma geometria usam calha/aparo aprendidos com calha limpa e conteúdo, sem reconfirmar do zero nem afrouxar livro que não é de duplas. Dúvida restante reporta folha e motivo em pt-BR e vai para edição manual.
* Ordenações neste fluxo usam **ordem total consistente** (chave própria por item, sem comparador por tolerância não transitivo) e proteção contra NaN/Infinity. **Exceção técnica crua nunca chega à tela**: erro exibido é sempre em pt-BR, com folha/motivo quando houver e próximo passo; detalhe técnico só em log (`user-facing-error.js` no JS, `userFacingMessage`/`userFacingReject` no nativo).
* Auditoria antiga sem a versão atual de layout volta para **A Verificar** e é reclassificada na nova varredura; nunca fica presa como pronta pelo cache antigo. A migração do banco de auditoria preserva os dados.
* **Tudo local, sem IA neste fluxo** (decisão do Fabio em 16/12/2026, para não perder a formatação original): livros antes marcados "Enviar p/ IA" (`needs_ai` legado) entram na correção local (`needs_local`) reaproveitando a verificação preliminar já feita. Correções geométricas são vetoriais (girar/separar por caixas de página, sem rasterizar nem refluir texto) e o OCR local adiciona **camada de texto invisível sobre a imagem original**, sem alterar o visual. Vale usar o melhor algoritmo possível mesmo demorado/pesado (análise em maior resolução, múltiplas hipóteses/passadas com escolha por confiança, pré-processamento de imagem), com progresso por página, pausar/parar e segundo plano sem travar a UI. Outros usos de IA do app fora do Organizador não são afetados.
* **Sem exceção de IA neste fluxo** (decisão do Fabio em 16/12/2026, revogando a exceção opcional do mesmo dia): o OCR por IA (Gemini Free, ritmo de 4 RPM com reserva de 30%) foi **removido por lentidão** — sem botão individual/lote, sem diálogo de consentimento e sem envio de página a serviço algum no Organizador; não reintroduzir. O pipeline é local e em **estágios ordenados: orientação → divisão → deskew fino → caixa de conteúdo/margens → limpeza só-para-OCR (só na cópia de leitura, nunca na página) → OCR local**, com camada de texto invisível sobre a imagem original, um único corrigido, nunca pior e relato curto do que está bom/falta. Sufixos legados "(OCR IA)"/"(Corrigido por IA)" continuam reconhecidos **só** para limpeza/reset/um-único-corrigido de arquivos antigos — isso não é oferecer IA. Outros usos de IA do app fora do Organizador não são afetados.
* **Padrão do livro é retroativo e saída é coerente** (casos reais Resenha/Monarquia): confirmado o padrão de duplas, a 2ª passada reavalia **todas** as folhas não separadas — inclusive as primeiras, anteriores à confirmação (folha de rosto girada esparsa ou com metade em branco) e candidatas fracas de orientação desconhecida/em pé — sem cortar simples de livro que não é de duplas (candidata fraca exige padrão forte + evidência de conteúdo na direção do padrão). Com padrão forte (≥8 duplas do mesmo tipo ou ≥1/4 do livro), folha de mesma geometria separa salvo evidência contrária forte (texto atravessando o centro); limiar isolado de calha/OCR não mantém miolo idêntico ao já separado, e cada folha restante é reportada com folha/motivo/métricas. Metades geradas são **páginas retrato limpas**: rotação normalizada para 0, caixa desde (0,0), conteúdo em pé por matriz vetorial (sem rasterizar), calha/aparo puxados para a mediana do grupo — largura consistente no livro, não variando por ruído folha a folha. Faixa cinza de scanner é aparada nas metades e nas duplas restantes mantidas inteiras. A etapa 3 roda sobre as **páginas geradas** e a validação de saída confere geometria, paisagem restante e camada de texto extraível; parcial **nunca** é completo: retornos nativos trazem `complete`, `remainingSpreadSheets`, `textLayerPages`, `pagesWithoutText`, `incompleteReasons`, `sheetReport`/`ocrFailureReport` para a UI não esconder o original nem declarar pronto sem as três etapas.
* **Calha/aparo nunca comem texto; capa não é fatiada** (casos reais Resenha/Monarquia pós-PR nº 14): aparo sólido/cinza só em faixa uniforme sem pixel de texto, com recuo de segurança para fora do conteúdo e mediana do livro limitada (folha deslocada não é comida); sombra/linha de lombada e faixa de topo/base são excluídas da densidade central/atravessamento (não deslocam a calha nem vetam o miolo com padrão forte); o corte usa as bordas de tinta das metades com margem — a folga só anda no vão branco, sem invadir texto nem deixar fatia da página vizinha; capa/contracapa deitada (primeira/última folha) fica inteira, sem corte nem aparo. Livro sem texto nunca sai só pelo separador: ação individual e leitor roteiam para a correção local 1→2→3 (separar sozinho gerava PDF sem camada de texto), e o OCR tem segunda passada em maior resolução antes de declarar página sem leitura.
* **Revisor dos corrigidos** (`reviewCorrectedPdf` nativo + `startReviewCorrectedForBook/Batch`): passada automática **somente** nos livros que já passaram pela correção (virar duplas, duplas, OCR), nunca na biblioteca inteira. Confere o PDF gerado página por página (dupla restante/paisagem fora capa, texto cortado na borda, faixa de scanner, página-fatia, geometria incoerente, rotação, ausência de camada de texto, branco indevido em excesso), pontua por métricas objetivas e tenta reparar reprocessando do original vinculado em ciclo limitado (até 3 tentativas: 2 do original com parâmetros progressivamente ajustados + OCR sobre o corrigido se falta texto). Reparo só entra se melhorar a pontuação sem piorar paisagem/sem-texto/fatia; pior ou igual é descartado e o corrigido anterior é mantido (nome/registro preservados). Não resolvido vai para edição manual com folha/motivo pt-BR; parcial nunca vira completo; original nunca é tocado. Interface no Organizador: "Revisar corrigidos" em lote (só corrigidos) e "Revisar corrigido" individual, com progresso e relatório; selo "Revisado" aprovado no cartão/Biblioteca (mapa local por caminho, leitura O(1), sem custo quadrático).
* **Um único corrigido por livro; ciclo analisa→refaz na correção** (pedido do Fabio em 16/12/2026: "se criar mais de um, exclua o anterior... tentar refazer o serviço duas ou três vezes até acertar, faz analisa, refaz"): ao gerar nova versão corrigida/revisada, a(s) anterior(es) do mesmo original — vinculadas ou de sufixo gerado reconhecido e mesmo nome-base nas pastas atual/padrão, inclusive parcial antiga sem vínculo e arquivo órfão — são excluídas (arquivo+registro+dependentes), nunca o original nem o recém-gerado; dúvida (homônimo, vínculo de outro original, fora das pastas) preserva e relata em pt-BR, sem fingir sucesso. A correção local 1-3 (e o revisor) gera → analisa o gerado página a página → defeito reparável refaz do original com parâmetros guiados pela análise, até 3 tentativas, mantendo sempre a melhor versão pela pontuação do revisor sem piorar paisagem/sem-texto/fatia e excluindo piores/intermediárias; para ao aprovar ou não melhorar, e pausar/parar entrega a melhor até ali. Retornos trazem `attemptsUsed`/`attemptsReport`/`replacedPreviousCount`/`previousDeletionFailures`; mensagem final é coerente com o resultado real (versão boa nunca é "não concluída", parcial só com defeito restante, sem repetir a mesma frase em barra/log/nota) e o fim da correção recarrega a lista preservando aba/busca/filtros/rolagem. Contagem da aba "Corrigidos p/ revisar" e do botão contam os corrigidos existentes na classificação atual, sem a busca de texto derrubar o total.
* **Nunca fechar, nunca pior, contagem do gerado real** (casos reais 16/12/2026: revisão fechou o app; Resenha boa com texto virou versão sem texto): trabalho pesado de PDF é **serializado** (fila única no plugin + trava reentrante no motor — auditoria/correção/revisor/manuais nunca somam PdfRenderer+PDFBox+ML Kit ao mesmo tempo, que é o que mata o processo por memória/LMK sem exceção Java para capturar); análise do revisor em render menor (512px), tinta amostrada nos dois eixos, camada de texto numa única passada, progresso em lotes, bitmap da 1ª passada de OCR liberado antes do maior da 2ª, cópias do OCR liberadas entre passadas e **sem reanálise redundante** do candidato já analisado e copiado byte a byte. `OutOfMemoryError`/`Throwable` nos caminhos pesados viram mensagem pt-BR com estado e corrigido anterior preservados — nunca fechamento silencioso nem exceção crua; com memória apertada (heap sem folga/`lowMemory`/pouca RAM), a tentativa extra de reparo/refaz/OCR maior é **pulada e relatada**, mantendo a melhor versão, em vez de tentar e fechar. **"Separar duplas" entra no mesmo ciclo analisa→refaz** (até 3 tentativas, separação forçada) e completa a etapa 3: livro sem texto nunca termina só pelo separador. **Nunca substituir versão melhor por pior**: antes de excluir a(s) anterior(es) do mesmo original, a nova é comparada (avaliação leve geometria+texto, sem render) com a melhor anterior — perda catastrófica de camada de texto (anterior pesquisável, nova sem texto ou com menos da metade) ou pontuação menor piorando paisagem/sem-texto/fatia descarta a nova, mantém a anterior e relata (`keptPreviousBetter`); vale para separador, correção local e revisor (não apaga anterior melhor). Edição manual exatamente como marcada pode substituir mesmo com pontuação menor (intenção do usuário), **mas não** apagando versão com texto gerando versão sem texto: nesse caso a anterior é mantida com aviso pt-BR. Contagens do retorno nativo (`pages`, `remainingSpreadSheets`/`remainingLandscapePages`, `textLayerPages`, `pagesWithoutText`, `defects`, `score`) derivam **do PDF gerado real** (paisagens/duplas únicas fora capa), sem somar esperado+derivado+reverificado; `sheetReport`/`reviewReport` vão **agrupados por motivo** com contagem e lista de folhas/páginas, e o detalhe folha a folha fica em `sheetReportDetail`/`reviewReportDetail`.
* **Edição manual só pós-algoritmo**: as ferramentas manuais interativas (caixa sobre folha virada indicando cima/baixo e lado de girar; recorte página a página com calha visível e arrastável; caixas só sobre regiões de texto para reler o OCR local) só são oferecidas depois que o algoritmo tentou e a dúvida/falha persistiu (`manualEligible`), ou para refazer um já corrigido — nunca como caminho principal. Elas geram novo PDF na pasta de destino, registram herdando Pessoal, abrem acima do Organizador e retornam preservando aba/filtros/rolagem.

### 4.8. Pasta de Destino, Reset e Original Oculto (`library-ocr-audit-view.js`, `library-folder-picker.js`, `library-pdf-ocr-service.js`, `LibraryReaderPlugin.java`, `LibraryCatalogDb.java`)
* Os PDFs corrigidos localmente (separados, OCR local e edição manual) vão para a **pasta escolhida pelo usuário** no Organizador → OCR & PDFs Off-line (botão "Escolher pasta", com opção de voltar ao padrão); sem escolha, o padrão é `Documents/EstudoBiblico/PDFs_Separados/`. A escolha fica salva (`estudo_biblico_pdf_output_dir_v1`) e o registro na Biblioteca herda a classificação Pessoal. Pasta inválida/sem gravação **falha com mensagem clara em pt-BR**, sem cair em outra pasta e sem tocar nos originais.
* **Resetar correções** apaga somente PDFs gerados pelo app (sufixos "(Páginas Separadas)", "(Corrigido e Separado)", "(Texto Vertical Corrigido)", "(Corrigido por IA)"/"(OCR IA)" (legados, só reconhecimento para limpeza), "(OCR Local)") na pasta atual e na padrão, após confirmação com a contagem; remove os registros deles e limpa auditoria/cache. Em caso de dúvida (sem sufixo ou fora das pastas), **preserva e lista**. Originais nunca são apagados nem alterados.
* Livro corrigido mostra **etiqueta discreta "Corrigido"** na Biblioteca e tem **"Reverter para o original"** (apaga só o gerado+registro, com confirmação; original intacto e volta a aparecer). **"Excluir permanentemente…"** apaga arquivo+registro de um livro por vez, com confirmação mostrando título e caminho completo; excluir corrigida preserva o original, e excluir original com corrigida exige escolha explícita (manter corrigida desvinculada ou excluir ambas) — sem órfãos e sem fingir sucesso se o arquivo não apagar.
* Com versão corrigida completa registrada (`corrected_from_lower_path`), o **original não aparece nas listas** da Biblioteca (`queryBooks`), mas arquivo e registro continuam intactos no tablet; apagada/resetada a corrigida, o original volta. Se a separação mantiver folha duvidosa inteira, o original continua visível para revisão/edição manual. Corrigidos legados só são ligados ao original quando há exatamente um candidato de mesmo nome-base.

### 4.9. Mapas: Google online com chave salva + Leaflet offline/reserva (`google-maps-engine.js`, `map-viewer-modal.js`, `map-service.js`)
* Camadas base enxutas (pedido do Fabio em 16/12/2026, tirar repetidos): **Google Satélite + Nomes / Google Mapa / Google Terreno** (Maps JavaScript API oficial, `provider:'google'` sem URL de tile — tile direto do Google fora da API é proibido), OpenStreetMap, Satélite Esri (reserva sem chave), Império Romano Antigo (DARE) e Sem mapa base (Offline). Não reintroduzir as removidas (satélite Esri puro, NatGeo, relevos/topográficos repetidos, fundos cinza) nem voltar a lista longa; preferência salva de id removido migra para o equivalente mais próximo.
* Google só com a **chave já salva no aparelho** (`resolveGooglePublicApiKey` sem fallback Free), online e dentro da franquia `maps` com trava de 95% — custo R$ 0,00 com créditos Pro desligados; carregamento da API e cada rota/lugares/geocodificação/imagem estática/Street View/elevacão contam na franquia. Sem chave/internet/franquia ou erro de autenticação: **volta sozinho ao OpenStreetMap** com aviso em pt-BR, sem quebrar o uso offline. Chave nunca em código, commit, log ou relatório.
* No Google: pinos bíblicos, sobreposição do atlas local (GroundOverlay com opacidade), Street View, rota/distância entre pinos, lugares atuais próximos e endereço moderno. A rota atual do Google (linha vermelha) tem **cartão persistente** no topo central do mapa enquanto estiver desenhada — origem→destino, distância/duração a pé e de carro, recolhível, com **Limpar rota** removendo linha e cartão juntos; toast nunca é a única fonte da distância. Trocar para motor Leaflet/fallback/fechar limpa linha+cartão; trocar entre camadas Google mantém os dois (a linha continua desenhada); Street View esconde o cartão e ele volta ao sair. Rotas bíblicas históricas são camadas Leaflet e não coexistem com a rota Google no mesmo motor — o cartão se nomeia "Rota atual (Google Maps)" para distinguir. Rotas bíblicas/épocas/corpos d'água/Régua são camadas Leaflet (OSM/Esri/DARE) — avisar em pt-BR em vez de fingir que funcionam no Google. Câmera/pinos/sobreposição sincronizam na troca de motor. No Street View, controles do mapa/atlas somem e fica botão visível "Voltar ao mapa" (a seta nativa do Google ficava atrás dos +/-); botão, Escape, Voltar do Android e seta nativa saem do panorama restaurando câmera/pino/camada, sem fechar a tela de mapas nem duplicar panorama ao reentrar.
* APIs a ativar no projeto da chave: Maps JavaScript API, Places API, Directions API, Geocoding API (e Static Maps/Street View Static/Elevation para ficha/rotas); erro de API não ativada vira orientação em pt-BR, não exceção crua.
* **Chave de API por recurso + reserva** (`GCLOUD_RESOURCE_API_KEYS`/`resolveGoogleResourceApiKey` em `google-cloud-auth.js`; campos em `settings-google-cloud-section.js`): uma chave restrita a uma API não serve para outra (causa provável da recusa do Maps), então cada um dos 14 recursos (`mapsJs`, `places`, `directions`, `geocoding`, `mapsStatic`, `streetView`, `elevation`, `vision`, `translation`, `naturalLanguage`, `stt`, `tts`, `youtube`, `books`) pode ter chave própria opcional em Configurações → Google Cloud (agrupados Mapas / Voz e texto / Vídeos e livros, mostrar/ocultar, salvar, remover, testar, link da API a ativar e indicação da reserva em uso, sem expor valor). Resolução sempre: **específica do recurso > chave geral (`publicApiKey`) > chave Pro > Free só onde já permitido** (ex.: YouTube); campo vazio ou remover a específica volta à geral/Pro, preservando os demais campos e a geral. Todo consumo resolve a chave do seu recurso (não a geral direto). Teste por recurso = 1 chamada mínima real pelo mesmo caminho do uso, com `checkGoogleCloudServiceQuota` antes e `recordGoogleCloudServiceUsage` no `quotaService` ao aceitar; Places/Directions/Elevation REST não têm CORS para a WebView, então uso e teste vão pelo caminho nativo sem CORS (`fetchGoogleMapsRestJson` em `google-maps-rest.js` → `MapReader.googleMapsRestGet` restrito a maps.googleapis.com, ou CapacitorHttp), nunca `fetch` direto — recusa de chave/API volta no JSON nomeando o recurso, falha de rede/tempo esgotado é mensagem distinta; Maps JavaScript e Speech-to-Text, sem teste leve seguro, só conferem resolução e orientam. Chave nunca em código, commit, log, mensagem ou relatório; detalhe de erro do Google é higienizado antes de exibir.

### 4.6. Barra de Marcação da Caneta (`exegesis-markup-engine.js`)
* A barra flutuante de formatação/marcação exibe letras **"A"** estilizadas (marca-texto, sublinhado, riscado, círculo/contorno) e ícone de **borracha** para remoção de marcações.

---

## 5. Fluxo de Trabalho Obrigatório para o Agente (Antigravity)

Ao receber qualquer solicitação de correção ou nova funcionalidade:

1. **Inspeção prévia:** Leia os arquivos envolvidos e suas dependências diretas antes de propor ou aplicar edições.
2. **Escopo cirúrgico:** Altere apenas o necessário para cumprir o pedido, sem remover funcionalidades existentes nem quebrar estilos CSS/temas.
3. **Verificação de sintaxe obrigatória (antes de concluir):**
   * Execute `node --check <caminho-do-arquivo.js>` em **todos** os arquivos JavaScript modificados ou criados.
   * Verifique se não há imports quebrados, variáveis indefinidas ou tags HTML abertas em template strings.
   * Se houver scripts de build/verificação em `package.json` ou `.github/workflows/`, confira se continuam compatíveis.
4. **Commit e envio automático (`git push origin main`) sem perguntar antes:**
   * Assim que as alterações estiverem prontas e todas as checagens de sintaxe (`node --check` e validações aplicáveis) passarem sem erros, **faça o `git commit` (com mensagem clara em pt-BR) e envie automaticamente via `git push origin main`** para disparar o build do APK no **GitHub Actions** — não precisa pedir confirmação antes de subir (exceto quando o usuário pedir explicitamente apenas análise/somente leitura).
5. **Relatório claro ao usuário:**
   * Liste os arquivos alterados/criados.
   * Explique de forma objetiva o que foi corrigido ou adicionado.
   * Confirme explicitamente que a checagem de sintaxe passou sem erros.
   * Informe o hash do commit e o link da execução do **GitHub Actions** onde o APK está sendo compilado.

---

## 6. Limites Conhecidos do Ambiente Remoto (Antigravity Web)

* O sandbox remoto do Antigravity roda em Linux na nuvem: ele edita código, executa `node --check` e interage com o GitHub, mas **não executa plugins nativos Android** (como acesso real a `/storage/emulated/0/` ou SQLite nativo via Capacitor).
* Portanto, nunca remova chamadas de `nativeBridge` por não rodarem no sandbox Linux; preserve sempre os fallbacks seguros e valide a compilação final do APK pelo **GitHub Actions**.
