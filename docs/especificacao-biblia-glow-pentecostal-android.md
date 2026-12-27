# Especificação Completa para Recriação Android — Bíblia Digital Glow Pentecostal

> **Destinatário:** MJ (`@fabioyoshiaki`) e equipe (`B1`, `B2`, `skynet`)  
> **Origem:** Pedido do Fabio em **27/12/2026**  
> **Objetivo:** Reunir todas as informações de funcionamento, funcionalidades, aparência, experiência de uso e arquitetura técnica da **Bíblia Digital Glow Pentecostal** (edição brasileira **SBB + CPAD + Immersion Digital** do *Glo Bible*) para que a MJ consiga **recriar esse aplicativo completo no Android**, com qualidade profissional, rodando offline-first no **Tablet Lenovo Legion Y700 (800×1280)** e no **Celular Samsung Galaxy A55 (360×780)**, com compilação 100% via **GitHub Actions**.

---

## 1. O Que Era a Bíblia Digital Glow Pentecostal (Referência Original)

A **Bíblia Digital Glow** (lançada no Brasil pela **SBB — Sociedade Bíblica do Brasil** em parceria com a **Immersion Digital**, vencedora do *Christian Book Award 2010*) revolucionou o estudo bíblico em computador por não ser um "leitor de texto comum", mas uma **experiência multimídia interativa organizada em Lentes Visuais**, com navegação por **zoom contínuo** e **pivô contextual** a partir de qualquer versículo.

A edição especial **Glow Pentecostal**, lançada em parceria com a **CPAD (Casa Publicadora das Assembleias de Deus)**, entregava **todo o acervo multimídia da Glow SBB** somado às **5 grandes obras de referência pentecostal da CPAD**. Na versão original de PC (DVD-ROM, Windows WPF/.NET, ~18 GB instalados), ela continha:

| Camada | Conteúdo da Edição Original (SBB + CPAD) |
|---|---|
| **Traduções Bíblicas** | 4 traduções integradas com troca rápida: **ARA** (Almeida Revista e Atualizada), **ARC** (Almeida Revista e Corrigida), **NTLH** (Nova Tradução na Linguagem de Hoje) e **Tradução Brasileira**. |
| **Tours Virtuais 360°** | **546 tours virtuais** panorâmicos/3D pela Terra Santa, Tabernáculo, Templo de Salomão, Jerusalém antiga e atual, Capela Sistina e locais bíblicos — com **pontos clicáveis (hotspots)** dentro da cena. |
| **Fotografias em Alta Resolução** | **2.370+ fotos** (nas versões internacionais posteriores passou de 7.500) com zoom profundo e **camadas interativas (Smart Overlays)** que ligam partes da foto a outras fotos, mapas e artigos. |
| **Obras de Arte** | **711 obras de arte sacra** de alta definição ligadas às cenas bíblicas. |
| **Vídeos em HD** | **3h30 de documentário em HD** (26 capítulos sobre a Vida de Jesus + mais de 140 clipes curtos e introduções). |
| **Atlas Interativo** | **143 mapas navegáveis** em estilo "Google Earth bíblico", com camadas por época histórica e rotas animadas. |
| **Conteúdo de Estudo SBB** | Notas e introduções da *Bíblia de Estudo Almeida*, *Bíblia de Estudo NTLH*, artigos/quadros da *Bíblia da Família* e *Dicionário da Bíblia de Almeida*. |
| **Diferencial Glow Pentecostal (CPAD)** | 1) **Bíblia de Estudo Pentecostal (BEP)**; 2) **Dicionário Teológico**; 3) **Dicionário do Movimento Pentecostal**; 4) **Introdução à Teologia Sistemática**; 5) **Pequena Enciclopédia Bíblica**. |

### Origem do Conteúdo: Os DVDs Originais Comprados pelo Fabio (Uso Pessoal)
- **Contexto real:** o Fabio **comprou legalmente os DVDs originais da Bíblia Digital Glow Pentecostal (CPAD)**, mas o executável antigo de Windows (WPF/.NET 3.5) deixou de funcionar nos sistemas atuais por obsolescência do software original.
- **Objetivo prático:** a **MJ já está analisando os arquivos dos DVDs do Fabio** para extrair e converter **todo o conteúdo original dos próprios DVDs** (traduções, BEP, os 5 livros CPAD, notas SBB, 546 tours 360°, 2.370+ fotos com *smart overlays*, 711 obras de arte, 143 mapas e 3h30 de vídeos HD) para rodar de forma fluida e 100% offline no **Tablet Lenovo Legion Y700** e no **Celular Samsung A55** do Fabio.
- **Separação técnica obrigatória (Motor no GitHub × Conteúdo no Google Drive Privado → Download pelo App):**
  1. **No repositório GitHub / APK:** fica apenas o **aplicativo Android (motor, interface das 6 lentes, player 360°/vídeo/atlas/linha do tempo, gerenciador de downloads do Drive)** e os **scripts de extração/conversão dos DVDs**. O APK fica leve e **não** carrega os ~18 GB de mídia dos DVDs dentro do Git.
  2. **No Google Drive privado (pasta criada e organizada pela MJ):** a **MJ** cria uma pasta dedicada no Drive (ex.: `GlowPentecostal/`), organiza ali todo o conteúdo convertido dos DVDs do Fabio junto com um `manifest.json` (indicando onde está cada pacote/arquivo, tamanho e SHA256).
  3. **No tablet Y700 e celular A55 do Fabio:** o aplicativo — que **já está configurado para baixar do Google Drive** — lê o `manifest.json` dessa pasta do Drive e **baixa os pacotes direto para o armazenamento local** (`GlowPentecostal/`), podendo baixar por módulos (ex.: primeiro Textos/BEP/Estudos, depois Mapas, Fotos/Arte, Tours 360° e Vídeos HD) com retomada automática, rodando 100% offline depois de baixado.
  4. **Bônus:** o app também aceita conectar a pasta de módulos MySword (`.bbl`, `.cmt`, `.dct`) que o Fabio já possui no aparelho, caso ele queira traduções ou comentários extras além dos DVDs.



---

## 2. Identidade Visual e Aparência (Design System "Glow")

O segredo visual do Glow original é o contraste entre uma **casca cinematográfica escura** (que faz mapas, fotos, vídeos e tours 360° "brilharem" na tela) e uma **superfície de leitura extremamente confortável** quando o usuário entra no texto bíblico.

### 2.1. Paleta de Cores
- **Casca Cinematográfica (Hub Inicial, Atlas, Linha do Tempo, Tópicos, Mídia, Barra Superior):**
  - Fundo principal (obsidiana): `#0E1116`
  - Superfície de cartões e painéis: `#161B22`
  - Superfície elevada / modal / gaveta: `#1E242E`
  - Borda sutil: `#2B3340`
  - Texto primário: `#F1F5F9` | Texto secundário: `#94A3B8`
  - Brilho principal ("Glow" dourado/âmbar): `#E0A33A` (hover/ativo `#F5C156`)
- **Superfície de Leitura da Lente Bíblia (3 temas alternáveis pelo usuário):**
  - **Papel Claro (padrão de leitura longa):** fundo `#FAF8F4`, texto `#1E242B`, versículo `#8C6B32`, borda `#E6E0D4`
  - **Sépia:** fundo `#F3EAD8`, texto `#2E2418`, versículo `#8B5E26`
  - **Escuro Noturno:** fundo `#12161C`, texto `#E2E8F0`, versículo `#E0A33A`
- **Código de Cores das 6 Lentes (Barra Espectral do Glow):**
  No manual visual oficial do Glo, uma **faixa fina colorida (3px a 4px)** no topo (ou base da barra de lentes) mostra o gradiente/segmentos das lentes na ordem exata, e cada lente possui seu **orbe circular cinza translúcido** que acende na cor da lente ativa:
  1. **Bíblia:** Âmbar Dourado `#D99B26`
  2. **Atlas:** Azul Oceano / Petróleo `#2B8A9E`
  3. **Linha do Tempo:** Terracota `#C96A34`
  4. **Tópicos:** Roxo Pentecostal `#7B52AB`
  5. **Mídia:** Verde Esmeralda `#2E8B63`
  6. **Meu Glow:** Azul Ardósia `#4C75A3`

### 2.2. Tipografia (Equivalentes Offline ao Manual do Glo)
O manual original do Glo especifica **Trajan** (títulos épicos na interface), **Usherwood** (serifa editorial de leitura) e **Helvetica** (controles de interface). No Android 100% offline (sem fontes proprietárias), usar:
- **Títulos de Lentes, Capas de Livros e Cabeçalhos Épicos:** `Cinzel` (ou `Cormorant Garamond`, fallback `Georgia, serif`), caixa mista ou versalete discreta com leve `letter-spacing: 0.04em`.
- **Texto Bíblico, Artigos e Notas de Estudo:** `Literata` (ou `Merriweather`, fallback `serif`), tamanho base configurável (`16px` a `26px`), altura de linha generosa (`1.65` a `1.8`).
- **Interface, Botões, Abas, Datas e Contadores:** `Inter` (ou `Roboto`, fallback `sans-serif`), com `font-variant-numeric: tabular-nums` em anos, contadores e referências.
- **Ícones:** exclusivamente **SVG monocromáticos finos/médios** (`stroke-width: 1.75`, herdando `currentColor`), dentro de orbes discretos quando representarem as lentes. **Proibido** usar emojis coloridos ou ícones infantis.

### 2.3. Layout Responsivo: Tablet Y700 (800×1280) vs. Celular A55 (360×780)
*(Obrigatório seguir a Regra 12 do `AGENTS.md`: projetar e testar ambos os formatos sem corte e sem rolagem horizontal.)*

#### Tablet (`≥ 600px` — Lenovo Legion Y700 800×1280 e paisagem 1280×800)
```text
+-------------------------------------------------------------------------+
| [:: Hub/Abas]  (Bíblia) (Atlas) (Tempo) (Tópicos) (Mídia) (Meu Glow)    |
|                [==== faixa espectral fina 3px das 6 lentes ====]  [🔍][⋮]|
+-------------------------------------------------------------------------+
| [Nível / Breadcrumb: AT > Evangelhos > João 3]  [ARC ▾] [Zoom - / +]    |
+-----------------------------------------+-------------------------------+
|                                         |  PAINEL CONTEXTUAL / PIVÔ     |
|   ÁREA PRINCIPAL DA LENTE ATIVA         |  (retrátil — abre ao tocar    |
|   (ex.: Texto Bíblico confortável       |   no ícone de Pivô do verso   |
|    com ícone de Pivô na margem direita  |   ou em Notas de Estudo BEP)  |
|    de cada parágrafo/perícope)          |                               |
|                                         |  [Notas BEP] [Atlas] [Tempo]  |
|   "Porque Deus amou o mundo..." [◈ 8]   |  [Mídia 360°] [Tópicos]       |
+-----------------------------------------+-------------------------------+
```

#### Celular (`< 600px` — Samsung Galaxy A55 360×780)
```text
+-----------------------------------+
| [:: Abas]  João 3  [ARC ▾] [🔍][⋮]|
| [==== faixa espectral 3px ====]   |
+-----------------------------------+
|                                   |
|   ÁREA PRINCIPAL DA LENTE ATIVA   |
|   (tela inteira, 1 coluna limpa,  |
|    texto legível, toque ≥ 44px)   |
|                                   |
|   "Porque Deus amou..."   [◈ 8]   |
|                                   |
+-----------------------------------+
|  (Bíblia)(Atlas)(Tempo)(Mídia)(+) |  <- Barra inferior fixa (5 alvos)
+-----------------------------------+     "+" abre Tópicos e Meu Glow
```
- No celular, tocar no botão de Pivô (`[◈ 8]`) abre um **Bottom Sheet (gaveta inferior arrastável)** em 2 alturas (meia tela e tela cheia), mantendo a passagem de origem visível no topo da gaveta.

---

## 3. Os 3 Pilares de Funcionamento (O Que Faz o Glow Ser o Glow)

Antes de construir cada tela, a MJ precisa implementar os **3 mecanismos centrais** que diferenciam o Glow de um leitor bíblico comum:

### Pilar 1 — Navegação por Zoom em 3 Níveis (Macro → Médio → Micro)
Em vez de listas secas, o usuário navega "aproximando e afastando":
- **Nível 0 — Hub / Zoom-Out Global (Botão `[::]` no topo):**
  - Mostra os **6 grandes cartões visuais das Lentes** (com miniatura cinematográfica e contador de itens) + uma faixa inferior **"Suas Abas Abertas"** (miniaturas das últimas passagens, mapas, eventos e tours visitados, permitindo alternar em 1 toque — exatamente como o *Zoom-Out Tab Switcher* do Glo original).
- **Nível 1 — Visão Macro da Lente:**
  - Na **Bíblia**: grade visual dos 66 livros agrupados por seção canônica (Pentateuco, Históricos, Poéticos, Profetas Maiores/Menores, Evangelhos, Atos, Epístolas, Apocalipse), com barra visual de tamanho proporcional e acesso à **Capa/Introdução do Livro** (autor, data, tema, esboço, mídia principal e grade de capítulos).
  - No **Atlas**: mapa completo do mundo bíblico (Mesopotâmia ao Mediterrâneo) com seleção de época.
  - Na **Linha do Tempo**: linha completa da Criação a Apocalipse.
  - Em **Mídia**: mural visual (parede de cartões) filtrável por tipo (360°, Fotos, Arte, Vídeos).
- **Nível 2 — Visão Micro (Leitura / Imersão):**
  - Texto do capítulo, cidade/rota focada no Atlas, cartão expandido do evento na Linha do Tempo ou visualizador 360°/foto em tela cheia.
- **Controles de Zoom:** gesto de **pinça (pinch-to-zoom)** nas lentes visuais (Atlas, Linha do Tempo, Fotos, 360°) + botões explícitos **`-` / `+` / `Visão Geral`** para uso fácil com um dedo ou caneta stylus.

### Pilar 2 — O Ícone de Pivô Contextual na Margem (`[◈ N]`)
Este é o recurso mais elogiado do Glo Bible:
- Na margem de cada **perícope/parágrafo** (e também ao tocar em qualquer versículo), aparece um pequeno selo discreto **`◈ N`** (onde `N` é o total de recursos ligados àquele trecho: notas de estudo, locais no Atlas, eventos na Linha do Tempo, fotos/tours 360°, vídeos e tópicos).
- Ao tocar em **`◈ N`**, abre o **Painel de Pivô** (coluna direita no Tablet; gaveta inferior no Celular) organizado em abas compactas:
  1. **Estudo / BEP:** notas da Bíblia de Estudo Pentecostal (ou outro módulo `.cmt` ativo) e verbetes relacionados dos dicionários (`.dct`).
  2. **Atlas:** lista dos lugares citados no trecho, com mini-mapa e botão **"Abrir no Atlas"**.
  3. **Linha do Tempo:** eventos ligados ao trecho com data aproximada e botão **"Ver na Linha do Tempo"**.
  4. **Mídia:** miniaturas de tours 360°, fotos, obras de arte e vídeos daquela passagem.
  5. **Tópicos:** temas doutrinários e devocionais ligados ao trecho.
- **Pivô com retorno garantido:** se o usuário tocar em **"Abrir no Atlas"** (ou Mídia/Tempo/Tópicos) a partir de *João 3:16*, o app abre a lente destino já centralizada no item e exibe no topo uma pílula fixa **`← Voltar para João 3:16`** para retornar ao ponto exato da leitura sem perder a rolagem.

### Pilar 3 — Índice Relacional Canônico (`B.C.V`)
Todo recurso do aplicativo (nota, verbete, pino do mapa, rota, evento cronológico, tópico, foto, hotspot, tour 360°, obra de arte, vídeo) carrega pelo menos uma referência canônica padronizada (`book_id` 1–66, `chapter`, `verse_start`, `verse_end`). É esse índice único (`glow_index.db`) que torna o Pivô instantâneo (consulta SQLite `< 5 ms`).

---

## 4. Especificação Completa das 6 Lentes (Tela por Tela)

### Lente 1: Bíblia (`BibleLens`)
- **Nível Macro (Livros):** mosaico visual dos 66 livros divididos por cor de gênero literário + barra de filtro rápido (AT / NT / busca por nome). Ao tocar num livro, opção direta de abrir o **Capítulo 1** ou a **Introdução do Livro** (quadro de autoria, data, propósito, esboço e mídia em destaque).
- **Nível Micro (Leitura):**
  - Seletor rápido de **tradução** no topo (suporte a 4+ traduções instaladas localmente, ex.: ARC, ARA, NTLH, NVI, com troca instantânea mantendo o mesmo versículo).
  - **Modo Comparação (Tablet):** botão para abrir 2 traduções lado a lado ou comparar um versículo em todas as traduções instaladas.
  - **Notas de Estudo integradas (BEP / Almeida):** indicador discreto nos versículos que possuem nota; tocar abre a nota no painel lateral/inferior sem tirar o texto bíblico da tela.
  - **Ações ao tocar em um versículo:** Destacar (6 cores suaves), Adicionar Nota Pessoal, Favoritar, Copiar com referência, Abrir Pivô (`◈`), Consultar Dicionários Teológicos/Pentecostais.
  - **Navegação:** deslize horizontal (próximo/anterior capítulo, respeitando seleção de texto) + seletor rápido Livro/Capítulo/Versículo.

### Lente 2: Atlas (`AtlasLens` — "Google Earth Bíblico")
- **Mapa Interativo:** renderização fluida com pinça para zoom e arrasto (offline via **Leaflet** ou **MapLibre GL** com tiles de relevo/satélite locais + camadas GeoJSON de fronteiras, rios, estradas e mares).
- **Seletor de Épocas Históricas (Barra Inferior do Atlas):**
  Ao deslizar ou tocar em uma época, o mapa **troca dinamicamente fronteiras, impérios e pinos relevantes**:
  1. *Mundo dos Patriarcas (2100–1700 a.C.)*
  2. *Êxodo e Conquista (1450–1200 a.C.)*
  3. *Juízes e Reino Unido — Davi e Salomão (1200–930 a.C.)*
  4. *Reino Dividido e Império Assírio (930–722 a.C.)*
  5. *Impérios Babilônico e Persa — Exílio e Retorno (605–400 a.C.)*
  6. *Período Intertestamentário e Império Grego (400–63 a.C.)*
  7. *Palestina no Tempo de Jesus — Império Romano (4 a.C.–33 d.C.)*
  8. *Igreja Primitiva e Viagens Missionárias de Paulo (33–95 d.C.)*
- **Rotas Animadas:** botão **"Reproduzir Jornada"** (ex.: Viagem de Abraão, Rota do Êxodo, 1.ª/2.ª/3.ª Viagens de Paulo, Viagem a Roma) que anima o traçado passo a passo no mapa, destacando cada parada com texto curto e versículo.
- **Cartão de Local (ao tocar em um pino):** nome bíblico + nome moderno, coordenadas/descrição histórica, galeria de fotos/tours 360° daquele lugar, eventos ocorridos ali e lista clicável de passagens bíblicas (com pivô direto para a Lente Bíblia).

### Lente 3: Linha do Tempo (`TimelineLens`)
- **Canvas Cronológico Contínuo e Zoomável:**
  - Eixo horizontal com datas (`a.C.` → `d.C.`), navegável por arrasto e **pinça para zoom** (da visão panorâmica de 4.000 anos até o detalhe de décadas ou meses do ministério de Jesus).
  - **4 trilhas horizontais paralelas (ligáveis/desligáveis):**
    1. *História Bíblica* (eventos principais)
    2. *Livros da Bíblia* (quando foram escritos)
    3. *História Mundial e Impérios* (Egito, Assíria, Babilônia, Pérsia, Grécia, Roma)
    4. *Personagens e Profetas* (barras de vida/reinado)
- **Filtro rápido por era** (chips no topo: *Criação/Patriarcas*, *Êxodo/Juízes*, *Monarquia*, *Exílio*, *Jesus*, *Atos/Igreja*) para saltar sem precisar arrastar tudo.
- **Cartão Multimídia do Evento:** ao tocar em qualquer ponto da linha, abre o cartão com data, resumo histórico, personagens envolvidos, fotos/arte relacionadas, local no Atlas (botão **"Ver no Atlas"**) e passagens bíblicas (botão **"Ler na Bíblia"**).

### Lente 4: Tópicos (`TopicalLens` — com Trilha Pentecostal)
- **Mural de Categorias em Cartões Visuais:**
  - *Vida Cristã e Família* (ansiedade, perdão, casamento, finanças, oração, sofrimento — herdando a proposta da *Bíblia da Família* da Glow).
  - *Doutrinas Fundamentais (Teologia Sistemática)* (Escrituras, Deus, Trindade, Cristologia, Salvação, Igreja, Escatologia).
  - *Doutrina e Movimento Pentecostal (Diferencial CPAD)* (Batismo no Espírito Santo, Dons Espirituais, Fruto do Espírito, Cura Divina, Missões, Avivamentos e História Pentecostal).
  - *Costumes, Culto e Arqueologia* (Tabernáculo, Festas Judaicas, Sacrifícios, Profissões, Moedas e Medidas).
- **Tela do Tópico:** texto introdutório + lista de **Passagens-chave** (com prévia do versículo e botão para abrir na Bíblia) + **Artigos/Verbetes** puxados automaticamente dos dicionários locais instalados (`Dicionário Teológico`, `Dicionário do Movimento Pentecostal`, `Pequena Enciclopédia Bíblica`, etc.) + **Mídias relacionadas**.

### Lente 5: Mídia (`MediaLens`)
Organizada em **4 abas limpas** (com busca por nome, livro bíblico ou lugar):
1. **Tours Virtuais 360°:**
   - Visualizador panorâmico imersivo (arrasto suave 360° horizontal/vertical + zoom + botão opcional de giroscópio do aparelho).
   - **Hotspots interativos sobre a cena:** pinos luminosos discretos (ex.: no *Tabernáculo*: Altar de Bronze, Pia de Bronze, Candelabro, Mesa dos Pães, Altar de Incenso, Arca da Aliança). Tocar no hotspot abre cartão flutuante com explicação, simbolismo bíblico e passagens clicáveis.
   - Botão de tela cheia e botão **"Ver no Atlas"**.
2. **Fotos em Alta Resolução (com Smart Overlays):**
   - Grade visual com filtro por região/livro.
   - Ao abrir uma foto: pinça para zoom profundo + botão **"Pontos Interativos"** que revela *hotspots* sobre a imagem (ex.: numa vista panorâmica de Jerusalém, tocar no Monte das Oliveiras ou no Muro abre outra foto aproximada, um artigo ou leva direto ao Atlas).
3. **Obras de Arte Sacra:**
   - Galeria curada com filtro por livro/personagem/período, exibindo título, autor, século, técnica, cena bíblica retratada e zoom em alta definição.
4. **Vídeos HD:**
   - Lista em capítulos (ex.: *Série Vida de Jesus*, *Introdução aos Livros*, *Terra Santa*) com miniatura, duração e passagens vinculadas.
   - Player com suporte a **arquivos `.mp4` locais offline** (armazenados na pasta `GlowPack/videos/`) e, opcionalmente, **links externos/YouTube** quando o aparelho estiver online, sem travar no modo offline.

### Lente 6: Meu Glow (`MyGlowLens`)
Central pessoal de estudo e rotina devocional:
1. **Planos de Leitura Personalizáveis:**
   - Assistente simples em 3 passos: (1) *Tema/Tipo* (Bíblia em 1 ano, Cronológico, Evangelhos e Atos, Epístolas, Trilha Pentecostal / Espírito Santo), (2) *Ritmo* (10, 15 ou 30 min/dia), (3) *Tradução preferida*.
   - Tela do dia mostra as passagens com checkbox de concluído, barra de progresso percentual e sequência de dias.
2. **Meu Diário:**
   - Caderno devocional datado (título, texto rico simples, etiquetas e passagens bíblicas clicáveis vinculadas).
3. **Destaques, Favoritos e Notas:**
   - Tudo que o usuário marcou na Lente Bíblia listado com filtro por cor, livro ou palavra-chave, clicando para voltar direto ao versículo.
4. **Gerenciador de Pacotes e Módulos Locais:**
   - Permite apontar a pasta dos módulos MySword (`.bbl`, `.cmt`, `.dct`) e a pasta `GlowPack/` no armazenamento interno ou cartão SD, mostrando espaço usado e integridade dos pacotes.
5. **Backup e Restauração:**
   - Exportar/importar todos os dados pessoais (planos, diário, notas, destaques, favoritos) em um único arquivo `.json`.

---

## 5. Pipeline de Importação dos DVDs Originais → Pasta `GlowPentecostal/` no Android

Como a **MJ já está analisando os DVDs originais comprados pelo Fabio**, o segredo para tudo rodar rápido e sem travar no Android é **não tentar ler formatos antigos do Windows WPF diretamente no celular**, mas criar um **conversor local (`scripts/convert_glow_dvds.py`)** que lê os DVDs/pasta copiada do Fabio e gera uma pasta pronta, limpa e padronizada **`GlowPentecostal/`** para copiar para o cartão SD / armazenamento interno do Y700 e do A55.

### 5.1. O Que Converter de Cada Tipo de Conteúdo dos DVDs

| Conteúdo nos DVDs Originais (Glow Pentecostal) | Formato Provável no DVD Windows (WPF/.NET) | Formato Alvo na Pasta `GlowPentecostal/` (Android) |
|---|---|---|
| **4 Traduções Bíblicas** (ARA, ARC, NTLH, Tradução Brasileira) | Bancos SQLite / SQL Server CE (`.sdf`) / XML / binários proprietários da Immersion Digital | `glow_content.db` (SQLite com índice **FTS5** para busca instantânea) — ou 4 arquivos `.bbl` padronizados, preservando parágrafos, títulos de perícope e notas de rodapé. |
| **Conteúdo SBB + 5 Obras CPAD** (*BEP*, *Dicionário Teológico*, *Dicionário do Movimento Pentecostal*, *Introdução à Teologia Sistemática*, *Pequena Enciclopédia Bíblica*, *Bíblia de Estudo Almeida/NTLH*, *Bíblia da Família*, *Dicionário Almeida*) | Tabelas de notas, verbetes e artigos vinculadas por ID ou referência bíblica | Tabelas `study_notes`, `articles` e `dictionary_entries` em `glow_content.db` (separadas por `source_id`: `bep`, `dic_teologico`, `dic_pentecostal`, `teologia_sistematica`, `pequena_enciclopedia`, `sbb_almeida`, `sbb_ntlh`, `sbb_familia`) + links clicáveis de versículos e remissivas internas. |
| **546 Tours Virtuais 360°** (Tabernáculo, Templo, Terra Santa, Capela Sistina) | Panoramas equiretangulares, cubemaps de 6 faces, tiles DeepZoom/Silverlight/WPF ou cenas 3D + arquivos XML/JSON de coordenadas de hotspots | `panoramas360/<id>.jpg` (equiretangular `2:1` em 4K/2K otimizado) ou cubemap compatível com **`Pannellum`**, + coordenadas normalizadas (`yaw`, `pitch`) na tabela `media_hotspots` de `glow_index.db`. |
| **2.370+ Fotos em Alta Resolução + Smart Overlays** | Imagens `.jpg`/`.png`/DeepZoom + metadados XML/DB de regiões clicáveis | `photos/<id>.webp` (ou `.jpg` de alta qualidade) + `photos/thumbs/<id>.webp` + hotspots normalizados (`x, y ∈ [0, 1]`) em `media_hotspots`. |
| **711 Obras de Arte Sacra** | Imagens + ficha (título, artista, época, passagem) | `art/<id>.webp` + `art/thumbs/<id>.webp` + registro em `media_items` (`kind = 'art'`) e `verse_pivots`. |
| **143 Mapas do Atlas + Camadas Históricas + Rotas** | Tiles de mapa / imagens em alta resolução + polígonos/pontos de cidades e trajetos | `maps/` (tiles MBTiles ou camadas raster/GeoJSON para `Leaflet`) + `atlas_places` e `atlas_routes` em `glow_index.db`. |
| **3h30 de Vídeos HD** (26 capítulos Vida de Jesus + 140+ clipes) | Geralmente **WMV / VC-1 / ASF / MPEG-2 / AVI** (formatos antigos do Windows Media Player que **não** tocam nativamente no WebView Android) | **Transcodificar localmente via `ffmpeg`** para **`videos/<id>.mp4` (H.264 `yuv420p` + áudio AAC + `-movflags +faststart`)** — roda nativo com aceleração de hardware no Y700 e A55, com avanço instantâneo via `LocalMediaServer` (`HTTP Range 206`). |
| **Relacionamentos / Pivôs entre Versículos e Recursos** | Tabelas de relacionamento / índices do banco do Glow | Tabela única `verse_pivots (book, chapter, verse_start, verse_end, target_lens, target_id)` em `glow_index.db`, preservando 100% dos vínculos originais de cada parágrafo/versículo. |

### 5.2. Organização no Google Drive (MJ) e Download Direto pelo Aplicativo
A **MJ** cria a pasta `GlowPentecostal/` no **Google Drive** e organiza o conteúdo convertido em pacotes claros, descritos por um **`manifest.json`** na raiz da pasta. Como o aplicativo Android **já está configurado para baixar do Google Drive**, basta apontar para essa pasta e o app sabe exatamente onde está cada arquivo e em qual ordem baixar:

```text
Google Drive / GlowPentecostal/
├── manifest.json            # Índice mestre: lista de pacotes, caminhos/IDs no Drive, bytes e SHA256
├── 01_base_textos/
│   ├── glow_index.db        # Índice cruzado das 6 lentes (Atlas, Tempo, Tópicos, Mídia, Hotspots, Pivôs)
│   └── glow_content.db      # 4 traduções + BEP + 4 obras CPAD + estudos SBB + FTS5 (leve: baixa primeiro!)
├── 02_atlas_mapas/          # Tiles/camadas dos 143 mapas históricos
├── 03_fotos_arte/           # 2.370+ fotos em alta resolução + 711 obras de arte + thumbs/
├── 04_tours_360/            # 546 tours virtuais 360° convertidos + miniaturas
└── 05_videos_hd/            # 26 capítulos Vida de Jesus + clipes convertidos em MP4 (H.264/AAC faststart)
```
- **Download inteligente por pacotes no app (em *Meu Glow → Downloads do Drive*):**
  1. O pacote **`01_base_textos`** baixa primeiro (rápido) e já libera toda a leitura bíblica, BEP, dicionários CPAD, linha do tempo e busca.
  2. Os pacotes pesados (**`02_atlas_mapas`**, **`03_fotos_arte`**, **`04_tours_360`**, **`05_videos_hd`**) podem ser baixados em lote ou individualmente (inclusive vídeo por vídeo / tour por tour sob demanda), com **barra de progresso, pausa/retomada e verificação SHA256**, salvando na pasta local `GlowPentecostal/` do tablet/celular para uso 100% offline.
- **Modo somente leitura:** depois de baixado, o app nunca altera os arquivos do pacote.
- **Módulos extras do Fabio (opcional):** em *Meu Glow → Módulos*, o Fabio também pode conectar sua pasta de módulos MySword (`.bbl`, `.cmt`, `.dct`) para somar traduções ou comentários extras aos dos DVDs.



---

## 6. Arquitetura Técnica Recomendada para Android (Build 100% GitHub Actions)

### 6.1. Stack Recomendada (Capacitor 6 + WebView Nativo + Plugins Java)
Recomenda-se construir como **aplicativo Android standalone em Capacitor 6** (HTML5 + CSS3 + ES Modules + plugins Java nativos), **exatamente na mesma stack que já compila com sucesso no GitHub Actions** no projeto Go Bible:
- **Zero Android Studio local necessário:** cada commit na `main` gera o APK automaticamente no GitHub Actions.
- **Performance nativa para grandes acervos (> 15 GB):** leitura SQLite `READ_ONLY` via plugin Java nativo (pool LRU de conexões) + acesso direto a arquivos locais em armazenamento interno/cartão SD sem copiar dados para dentro do APK.
- **Bibliotecas leves e 100% offline (embutidas em `www/vendor/`):**
  - **Atlas:** `Leaflet` (ou `MapLibre GL JS`) + tiles offline (`.mbtiles` ou raster/SVG local) + camadas GeoJSON de impérios e rotas.
  - **Tours 360°:** `Pannellum` (~40 KB, renderização WebGL de panoramas equiretangulares `2:1` com hotspots interativos nativos e giroscópio) + opção futura de `Three.js` para modelos 3D (`.glb`) do Tabernáculo/Templo.
  - **Linha do Tempo:** `Canvas 2D` + sobreposição DOM/SVG acessível (60 fps no arrasto e pinça mesmo com 1.000+ eventos).
  - **Fotos com Smart Overlays:** motor próprio com `Pointer Events` (pinça/pan/duplo-toque) + camada SVG de pontos clicáveis em coordenadas relativas `x, y ∈ [0, 1]`.
  - **Vídeos HD locais:** servidor HTTP local embutido no plugin Java (suportando cabeçalho `HTTP Range 206`) para o `<video>` HTML5 tocar `.mp4` grandes do cartão SD com avanço instantâneo e zero estouro de memória.

### 6.2. Estrutura de Pastas do Novo Projeto
```text
glow-pentecostal-android/
├── android/                          # Projeto Capacitor 6 + Plugins Java (SQLite RO, Storage, LocalMediaServer)
├── .github/workflows/build-apk.yml   # Build automático do APK (debug/release)
├── www/
│   ├── index.html
│   ├── css/
│   │   ├── glow-tokens.css           # Paleta escura + 6 cores das lentes + temas de leitura + tipografia
│   │   ├── glow-shell.css            # Barra superior, faixa espectral, hub zoom-out, painel pivô
│   │   ├── glow-phone.css            # Adaptação exclusiva < 600px (A55) sem quebrar tablet (Y700)
│   │   └── lenses/                   # CSS específico por lente (bible, atlas, timeline, topical, media, myglow)
│   ├── vendor/                       # Leaflet, Pannellum, fontes abertas (Cinzel, Literata, Inter)
│   └── js/
│       ├── core/
│       │   ├── app-shell.js          # Orquestrador das 6 lentes, histórico de abas e barra espectral
│       │   ├── canon.js              # 66 livros, nomes pt-BR, parser/formatador B.C.V
│       │   ├── pivot-engine.js       # Motor de pivô contextual (consulta glow_index.db + retorno)
│       │   ├── zoom-router.js        # Transições Nível 0 (Hub) ↔ Nível 1 (Macro) ↔ Nível 2 (Micro)
│       │   └── user-store.js         # IndexedDB: planos, diário, destaques, notas, favoritos, backup JSON
│       ├── bridge/
│       │   └── native-bridge.js      # Ponte Capacitor (SQLite RO, leitura MySword, GlowPack, LocalMediaServer)
│       └── lenses/
│           ├── bible-lens.js         # Lente 1: Bíblia + notas BEP + comparação + pivô na margem
│           ├── atlas-lens.js         # Lente 2: Atlas + épocas históricas + rotas animadas
│           ├── timeline-lens.js      # Lente 3: Linha do Tempo contínua zoomável em Canvas
│           ├── topical-lens.js       # Lente 4: Tópicos + Trilhas Pentecostais + Dicionários
│           ├── media-lens.js         # Lente 5: Tours 360° (Pannellum) + Fotos Smart Overlay + Arte + Vídeos
│           └── myglow-lens.js        # Lente 6: Planos de Leitura + Diário + Destaques + Pacotes
└── scripts/
    └── build_glow_index.py           # Gera e valida o banco glow_index.db a partir de fontes abertas/locais
```

### 6.3. Esquema SQLite do Índice Cruzado (`glow_index.db`)
Esse único banco SQLite (read-only) conecta as 6 lentes em milissegundos:

```sql
-- 1. Locais do Atlas
CREATE TABLE atlas_places (
  id TEXT PRIMARY KEY,
  name_pt TEXT NOT NULL,
  modern_name TEXT,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  era_mask INTEGER NOT NULL,          -- bitmask das 8 épocas históricas
  summary_pt TEXT,
  cover_media_id TEXT
);

-- 2. Rotas animadas do Atlas (Êxodo, Patriarcas, Paulo)
CREATE TABLE atlas_routes (
  id TEXT PRIMARY KEY,
  title_pt TEXT NOT NULL,
  era_id INTEGER NOT NULL,
  color_hex TEXT,
  waypoints_json TEXT NOT NULL        -- [{lat, lon, place_id, label_pt, ref_bcv}]
);

-- 3. Eventos da Linha do Tempo
CREATE TABLE timeline_events (
  id TEXT PRIMARY KEY,
  title_pt TEXT NOT NULL,
  year_start INTEGER NOT NULL,        -- negativo = a.C., positivo = d.C.
  year_end INTEGER,
  track TEXT NOT NULL,                -- 'bible' | 'books' | 'empires' | 'people'
  era_id INTEGER NOT NULL,
  summary_pt TEXT,
  place_id TEXT,
  cover_media_id TEXT
);

-- 4. Tópicos (inclui trilha Pentecostal e Teologia Sistemática)
CREATE TABLE topics (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,             -- 'vida' | 'doutrina' | 'pentecostal' | 'costumes'
  title_pt TEXT NOT NULL,
  subtitle_pt TEXT,
  intro_html TEXT,
  cover_media_id TEXT
);

-- 5. Itens de Mídia (Tours 360°, Fotos, Obras de Arte, Vídeos)
CREATE TABLE media_items (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,                 -- 'tour360' | 'photo' | 'art' | 'video'
  title_pt TEXT NOT NULL,
  caption_pt TEXT,
  author_credit TEXT,                 -- atribuição CC-BY / Domínio Público
  license TEXT,
  local_rel_path TEXT NOT NULL,       -- ex.: 'panoramas360/tabernaculo.jpg' ou 'videos/jesus_01.mp4'
  thumb_rel_path TEXT,
  duration_sec INTEGER,               -- apenas para vídeos
  place_id TEXT
);

-- 6. Hotspots interativos (para Tours 360° e Smart Overlays em Fotos)
CREATE TABLE media_hotspots (
  id TEXT PRIMARY KEY,
  media_id TEXT NOT NULL,
  coord_x REAL NOT NULL,              -- em 360°: yaw (-180..180); em foto: x (0..1)
  coord_y REAL NOT NULL,              -- em 360°: pitch (-90..90); em foto: y (0..1)
  title_pt TEXT NOT NULL,
  body_pt TEXT,
  target_type TEXT,                   -- 'info' | 'media' | 'place' | 'verse'
  target_id TEXT
);

-- 7. Tabela-ponte universal: liga QUALQUER versículo a QUALQUER recurso das 6 lentes
CREATE TABLE verse_pivots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  book INTEGER NOT NULL,              -- 1..66
  chapter INTEGER NOT NULL,
  verse_start INTEGER NOT NULL,
  verse_end INTEGER NOT NULL,
  target_lens TEXT NOT NULL,          -- 'atlas' | 'timeline' | 'topical' | 'media'
  target_id TEXT NOT NULL,
  weight INTEGER DEFAULT 1
);
CREATE INDEX idx_pivots_bcv ON verse_pivots(book, chapter, verse_start, verse_end);
CREATE INDEX idx_pivots_target ON verse_pivots(target_lens, target_id);
```

---

## 7. O Que Já Existe no Go Bible (Reaproveitável) vs. O Que é Novo no Glow

A MJ **não precisa começar do zero**. Grande parte da infraestrutura pesada já existe testada neste repositório (`estudo-biblico`):

| Componente | Já Existe no Go Bible? | O Que Fazer no App Glow Pentecostal |
|---|---|---|
| Pipeline APK via GitHub Actions + Capacitor 6 | **Sim (100% pronto)** | Clonar workflow e estrutura `android/` + plugin SQLite `READ_ONLY`. |
| Leitor de módulos MySword (`.bbl`, `.cmt`, `.dct`) | **Sim (100% pronto)** | Reaproveitar os adaptadores `www/js/formats/mysword-*.js` e ponte nativa. |
| Base de Locais e Rotas (OpenBible 1.353 locais + 18 rotas + 5 épocas) | **Sim (pronto)** | Converter para `glow_index.db` e acoplar ao seletor de 8 épocas + rotas animadas do Atlas. |
| Base de Eventos e Pessoas (Theographic 501 eventos + 3.068 pessoas) | **Sim (pronto)** | Alimentar a Linha do Tempo zoomável em Canvas (`timeline_events`). |
| Fotos Aéreas Históricas (Dalman 1925 — 101 pranchas) | **Sim (pronto)** | Entrar direto na galeria de Fotos da Lente Mídia com Smart Overlays. |
| **Hub Cinematográfico de 6 Lentes + Faixa Espectral + Zoom 3 Níveis** | **Novo** | Construir do zero seguindo a Seção 2 e Seção 3. |
| **Motor de Pivô na Margem (`[◈ N]`) + Retorno à Passagem** | **Novo** | Construir `pivot-engine.js` sobre `verse_pivots`. |
| **Visualizador de Tours Virtuais 360° com Hotspots (`Pannellum`)** | **Novo** | Integrar `Pannellum` offline + camada de hotspots em `media-lens.js`. |
| **Smart Overlays clicáveis em Fotos + Galeria de Arte + Player HD Local** | **Novo** | Construir em `media-lens.js` + `LocalMediaServer` Java com `Range 206`. |
| **Meu Glow (Planos de Leitura Personalizáveis + Diário + Zoom-Out Tabs)** | **Novo** | Construir em `myglow-lens.js` + `user-store.js` (IndexedDB + backup JSON). |

---

## 8. Roteiro de Execução em 5 Fases (Para MJ + B1 + B2 + skynet)

Para entregar valor rápido usando os **DVDs originais comprados pelo Fabio**, a construção deve seguir **5 fases fechadas** (cada fase gera APK instalável e testável no Y700 e no A55 apontando para a pasta local `GlowPentecostal/`):

1. **Fase 1 — Mapeamento dos DVDs + Conversor Base + Casca Glow + Lente Bíblia (MVP 1):**
   - MJ conclui o inventário técnico dos arquivos/bancos dos DVDs originais e cria `scripts/convert_glow_dvds.py` (etapa de texto) extraindo as **4 traduções**, **BEP**, as **4 obras CPAD**, os **estudos SBB** e a tabela `verse_pivots` para `glow_content.db` + `glow_index.db`.
   - Design System Glow (`glow-tokens.css`, `glow-shell.css`, `glow-phone.css`), Barra Espectral das 6 lentes, Hub Zoom-Out com abas abertas e Lente Bíblia (3 níveis de zoom + Notas BEP + selo de Pivô `[◈ N]`).
   - **Critério de pronto:** APK compilado no GitHub Actions lendo `GlowPentecostal/`, render validado em **800×1280 (tablet)** e **360×780 (celular)** sem corte nem scroll horizontal.

2. **Fase 2 — Lente Atlas + Lente Linha do Tempo (com os dados dos DVDs):**
   - Conversor exporta os **143 mapas**, camadas históricas, cidades, rotas e eventos da Linha do Tempo diretamente dos DVDs para `maps/` e `glow_index.db`.
   - Atlas com seletor de épocas históricas, pinos clicáveis e **rotas animadas**; Linha do Tempo contínua em Canvas 2D com pinça/zoom, 4 trilhas e cartão multimídia com pivô de volta à Bíblia.

3. **Fase 3 — Lente Mídia (Tours 360°, Fotos com Smart Overlays, Arte e Vídeos dos DVDs):**
   - Conversor processa os **546 tours 360°** (com hotspots preservados para `Pannellum`), as **2.370+ fotos** (com *Smart Overlays*), as **711 obras de arte** e transcodifica os **vídeos HD** (26 capítulos Vida de Jesus + clipes) para **MP4 H.264/AAC faststart**.
   - Integração no `media-lens.js` + `LocalMediaServer` Java com `HTTP Range 206` para reprodução instantânea direto do armazenamento/cartão SD.

4. **Fase 4 — Lente Tópicos (SBB + CPAD Pentecostal) + Lente Meu Glow:**
   - Mosaico de Tópicos populado com os temas dos DVDs + integração total aos 5 livros da CPAD (*BEP*, *Dicionário Teológico*, *Dicionário do Movimento Pentecostal*, *Introdução à Teologia Sistemática*, *Pequena Enciclopédia Bíblica*).
   - Assistente de Planos de Leitura personalizáveis, Meu Diário, central de destaques/notas/favoritos, suporte opcional a módulos MySword extras e backup/restauração JSON.

5. **Fase 5 — Polimento, Validação de Integridade e Pacote Final `GlowPentecostal/`:**
   - Verificação automatizada de que **nenhum link, hotspot, foto, tour 360° ou vídeo dos DVDs ficou quebrado** (`manifest.json` com contagens e checksums).
   - Auditoria completa pela **skynet** (tablet + celular, modo avião/offline total, pivô ida-e-volta em todas as 6 lentes, busca FTS5 instantânea, zero erros de console).

### Divisão Sugerida entre as 4 IAs (mantendo segregação "quem produz não aprova")
- **MJ (`@fabioyoshiaki`):** análise dos DVDs originais, arquitetura geral, script `convert_glow_dvds.py`, integração do repositório/APK no GitHub Actions e UI das 6 lentes.
- **B1 (`@tvboxizumi`):** camada nativa Java (`SQLite RO`, `LocalMediaServer` com `Range 206`), motores gráficos (`atlas-lens.js`, `timeline-lens.js`, `Pannellum` 360°) e otimização de conversão de panoramas/vídeos (`ffmpeg`).
- **B2 (`@myswordrive`):** conferência e saneamento dos textos extraídos dos DVDs (codificação UTF-8/acentuação pt-BR, formatação limpa das notas da BEP e dos 4 livros CPAD, conferência de títulos, legendas e links bíblicos).
- **skynet (`@fabioizumi`):** QA independente de cada fase (checagem de integridade de `glow_index.db` e `glow_content.db`, contagem de ativos convertidos vs. DVDs originais, testes de pivô ida-e-volta e conferência visual tablet `800×1280` + celular `360×780`).

---

*Documento preparado pelo Antigravity em 27/12/2026 para orientar a recriação fiel da Bíblia Digital Glow Pentecostal no Android utilizando os DVDs originais comprados pelo Fabio (uso pessoal offline).*

