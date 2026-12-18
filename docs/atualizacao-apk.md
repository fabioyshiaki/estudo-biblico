# Atualização do Go Bible pelo GitHub

Pedido do Fabio (18/12/2026): o aplicativo busca no GitHub o APK mais novo,
verifica atualização ao abrir, baixa e instala.

## Como está hoje

- O workflow `build-android-apk.yml` compila o APK a cada push na `main` e
  publica como **artefato do Actions** (`estudo-biblico-debug-apk`,
  `app-debug.apk`, retenção de 5 dias). Artefato do Actions exige
  autenticação da API do GitHub para baixar — o aplicativo **não** consegue
  baixar sem token embutido, e token embutido está proibido.
- O repositório `fabioyshiaki/estudo-biblico` é **público**: asset de
  **Release** é baixável sem autenticação, e a API
  `GET /repos/fabioyshiaki/estudo-biblico/releases/latest` também.
- `versionCode` = número da execução do workflow (`GITHUB_RUN_NUMBER`) e
  `versionName` = `1.0.<número>`, gravados também em `www/build-info.js`
  (`window.__APP_BUILD_INFO__`). É esse número que o aplicativo compara.

## O que já está no aplicativo

- `www/js/core/app-update.js`: ao abrir (depois da abertura/pré-voo, fora do
  pré-voo, no máximo uma consulta por abertura e com intervalo mínimo de
  15 minutos entre consultas automáticas), consulta a release mais nova.
  Só havendo versão maior, mostra aviso discreto em pt-BR com versão, data e
  tamanho: **Baixar e instalar** / **Agora não** / **Não lembrar desta
  versão**. Sem atualização ou sem internet: silêncio total.
- Botão manual **Verificar atualização** em Configurações → Sistema, no
  cartão "Versão instalada".
- Download nativo (`BibleCorePlugin.downloadAndInstallApk`): baixa para o
  cache do aplicativo com progresso, confere tamanho e SHA-256 (o `digest`
  que o GitHub publica no asset) e abre o **instalador do Android** via
  FileProvider. Instalação sempre com confirmação do sistema e permissão
  "instalar aplicativos desconhecidos" pedida pelo Android — nunca
  silenciosa. Mesmo `appId`: atualização por cima, dados e módulos ficam.
- Nenhuma chave/token embutido; nada pesado no aplicativo.

## Passo que falta no workflow (colar uma vez)

O arquivo de workflow não é editável pela integração (HTTP 403), então este
passo precisa ser colado no GitHub pelo Fabio, uma única vez. Em
`.github/workflows/build-android-apk.yml`:

1. No job `build-apk`, logo abaixo de `runs-on: ubuntu-latest`, acrescentar:

```yaml
    permissions:
      contents: write
```

2. Depois do passo `9. Publicar APK para download`, acrescentar:

```yaml
      - name: 10. Publicar APK como Release (atualização pelo aplicativo)
        env:
          GH_TOKEN: ${{ github.token }}
        run: |
          VERSION="1.0.${GITHUB_RUN_NUMBER}"
          cp android/app/build/outputs/apk/debug/app-debug.apk "go-bible-${VERSION}.apk"
          sha256sum "go-bible-${VERSION}.apk" > "go-bible-${VERSION}.apk.sha256"
          gh release create "v${VERSION}" \
            "go-bible-${VERSION}.apk" "go-bible-${VERSION}.apk.sha256" \
            --title "Go Bible ${VERSION}" \
            --notes "APK gerado automaticamente a partir do commit ${GITHUB_SHA}." \
            --target "${GITHUB_SHA}" \
          || gh release upload "v${VERSION}" \
            "go-bible-${VERSION}.apk" "go-bible-${VERSION}.apk.sha256" --clobber
```

A partir do primeiro build com esse passo, cada push na `main` publica uma
Release `v1.0.<número>` com o APK, e o aplicativo instalado passa a avisar
sozinho quando houver versão mais nova. Releases antigas acumulam na página
do repositório; apagar as velhas de vez em quando é opcional e não afeta o
aplicativo (ele só lê a mais recente).
