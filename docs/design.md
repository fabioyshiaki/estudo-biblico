# Regras de design — Bíblia de Estudo Digital

Documento de referência do Fabio (Legion Y700, 16/12/2026). A
padronização total feita a partir dele foi revertida no mesmo dia a
pedido do Fabio: a aparência do aplicativo é a anterior a ela. Valem
só as orientações que ele deu depois da mudança total, registradas no
`AGENTS.md` §4.11 e aplicadas em `www/css/ajustes-fabio.css`. O texto
abaixo fica guardado como referência, sem valer como regra.

## Prioridade

Legibilidade > preservação do contexto de leitura > consistência > estética.
Alvo: Lenovo Legion Y700 8,8" 2560×1600 16:10, Capacitor WebView offline.
Medir a janela em tempo real; nunca fixar resolução; nunca travar orientação.
Texto protagonista, interface discreta; estudar sem sair do lugar (painel ao
lado ou abaixo); sobriedade, poucas cores, um destaque, sem enfeite; nunca
perder posição (livro, versículo, rolagem, painéis e zoom sobrevivem a
rotação, tema e reabertura); uma ação principal por área.

## Layout por largura

- <600: um painel, folha inferior.
- 600–839 (vertical): texto + estudo abaixo (40%, divisor 25–70%).
- 840–1199: lado a lado (60/40, divisor 30–50% para o estudo).
- ≥1200: terceira coluna opcional.
- Barra superior no máximo 56dp, esconde ao rolar; respeitar safe areas.
- Navegação: trilho lateral 72–80dp com ícone e nome nas duas orientações
  (recolhível na leitura); <600, barra inferior. Seletor de passagem em
  3 passos + digitação; histórico voltar/avançar; Voltar do Android:
  menu > folha > painel > tela.

## Temas e cores — só de `www/css/tokens.css`

Claro / Sépia / Escuro (+ seguir o sistema onde houver). Nenhum componente
declara cor fixa; cor de dado (gráfico, mapa, marcador, caneta) é exceção
documentada, nunca cor de interface.

| Papel | Claro | Sépia | Escuro |
|---|---|---|---|
| Fundo | #F6F6F3 | #F2EAD9 | #121417 |
| Superfície | #FFFFFF | #F8F2E5 | #1B1E23 |
| Texto | #1D2025 | #2C261E | #DEDDD8 |
| Texto secundário | #545A63 | #5E5445 | #A4A9B1 |
| Destaque | #24496E | #5A4326 | #9FBCE0 |
| Borda forte | #80858D | #887C68 | #6B727D |

Escuro é cinza, nunca preto puro. Marcadores claro/sépia: #FFEB99, #CDEBC0,
#C9E2FA, #F8D0DC, #E2D6F5; escuro: #4D4212, #22432A, #1E3A5C, #55293A,
#3B2F5C. Cor nunca é o único sinal. Contraste WCAG AA: 4,5:1 texto,
3:1 texto grande e controles. Nomes internos legados (`paper`, `oled`,
`midnight`) mapeiam para Claro/Escuro nos tokens.

## Tipografia

Leitura Literata, interface Inter, grego Literata/Gentium Plus, hebraico
Ezra SIL/Noto Serif Hebrew +20%, `rtl`, `lang="he"` (fontes embutidas em
`www/vendor/fonts/`, licença OFL). Bíblico 19px ajustável 15–32/1,6;
comentário 17/1,55; títulos 20–24/1,3; interface 14–16/1,4; legendas no
mínimo 12. Coluna de leitura no máximo 70 caracteres; alinhado à esquerda,
justificado só como opção com hifenização pt-BR; ajustes com prévia ao
vivo; nada de caixa alta.

## Forma, espaço e movimento

Grade de 8dp (4 no ajuste fino), margens 16–32, cantos 8 em controles,
12 em folhas/painéis, 0 na leitura. Espaço e linhas finas antes de caixa;
sombra só em elemento flutuante. Na barra superior, as caixas externas ficam,
mas dentro delas não há círculo ao redor do menu, quadrado ao redor do ícone
do recurso nem caixinha ao redor da referência da passagem. Toda etiqueta no
fim do versículo traz palavra escrita e contagem quando houver
(Referências, Locais, Personagens, Eventos, Notas, Medidas, Animais, Plantas,
Objetos e as fontes), no mesmo padrão visual — nunca só ícone e número.
Opção marcada em menu sempre tem cor visível (destaque cheio ou suave);
interruptor ativado tem o trilho na cor de destaque e o botão claro,
desativado fica neutro,
nunca igual às não marcadas. Controles do mesmo menu são proporcionais
entre si: pílula de opção, botão A-/A+ e caixa de seleção com a mesma
altura e fonte. Linha de contagem/informação é texto solto, sem caixinha
ao redor da frase. Nada de muitas caixas dentro de outras: grupo de
filtro é seção com título e espaço, agrupamento de opções não ganha
caixa própria e número de contagem é texto solto, sem caixinha ao redor.
Menu sobreposto mostra o fundo atrás, com véu translúcido — nunca fundo
branco opaco escondendo a tela. Nenhum botão extra entre a segunda
caixa da barra superior e os ícones fixos: ele quebra a proporcionalidade
das caixas entre as áreas (o atalho de livro aberto da Biblioteca saiu). Animações de 150–250ms em
transform/opacity, respeitando `prefers-reduced-motion`. Ícones: um
conjunto só, contorno, SVG local; emoji nunca é ícone.

## Toque e interação

Alvo mínimo 48×48, 8dp entre alvos. Tocar versículo abre barra (destacar,
anotar, copiar, comparar, referências); segurar palavra abre
dicionário/léxico/Strong. Todo gesto tem botão equivalente. Excluir oferece
Desfazer. Resposta percebida abaixo de 100ms.

## Módulos

Bíblia sem cartões por versículo, número pequeno e secundário; comentários
com seletor de fonte lembrando a última e referências tocáveis com prévia
sem sair; interlinear em blocos por palavra com linhas desligáveis;
comparação em colunas na horizontal e empilhada na vertical; concordância
com total, trecho e gráfico de uma cor; Biblioteca em grade/lista com
progresso, filtros e coleções, sumário lateral, EPUB seguindo o tema, PDF
com cores originais e inversão opcional no escuro, lembrando página e zoom,
arquivos somente leitura; mídia em grade de miniaturas, visualizador em
tela cheia com pinça, toque duplo, legenda, fonte e passagens, nunca
invertendo imagem no escuro; busca em campo único com filtros, agrupada,
com contagem e destaque, ignorando acentos e reconhecendo referências.

## Estados

Abrir na última passagem, sem tela de boas-vindas. Vazio diz o que fazer;
erro diz o que houve e como resolver, em pt-BR. Listas carregam por partes;
PDF renderiza só páginas próximas. Botão de ícone tem nome acessível; foco
visível; respeitar a fonte ampliada do Android.

## Proibido

Gradientes, vidro/desfoque, pergaminho/couro, fontes ornamentais, emoji
como ícone, botão flutuante cobrindo texto, pop-ups ao abrir, anúncios.
Material 3 na estrutura, não Expressive; sem Material Web.

## Conferência antes de publicar mudança visual

Vertical e horizontal; três temas; fonte menor e maior; rotação mantendo
passagem e painéis; tela dividida; alvos de 48dp; nenhuma cor de interface
fora dos tokens; offline. A camada de padronização é
`www/css/design-system.css` (carregada por último); componente novo nasce
nela ou usa os papéis dela — não cria aparência própria.
