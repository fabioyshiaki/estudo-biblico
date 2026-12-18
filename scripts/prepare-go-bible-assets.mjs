// Gera os binários do Go Bible (splash + ícone) a partir do base64 em
// go-bible-assets-data.mjs. Roda no postinstall (npm install do workflow,
// antes de cap add / cópia da camada nativa / cap sync), porque a
// publicação por snapshot só aceita arquivos UTF-8.
// Destinos:
//  - www/img/go-bible-splash.webp e go-bible-icon.webp (tela de abertura web)
//  - native-android/.../res/mipmap-*/ic_launcher*.png (ícone + adaptive)
//  - native-android/.../res/drawable*/splash.png (splash nativa do Android)
// Os PNG nativos têm os MESMOS nomes que o `cap add android` gera, para a
// cópia da camada nativa (cp -rf native-android/. android/) sobrescrever
// os gerados — .webp/.jpg ao lado do .png gerado seria recurso duplicado.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GO_BIBLE_ASSETS } from './go-bible-assets-data.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function write(relPath, base64) {
  const abs = join(root, relPath);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, Buffer.from(base64, 'base64'));
  console.log('[go-bible] gerado', relPath);
}

write('www/img/go-bible-splash.webp', GO_BIBLE_ASSETS.splashWebp);
write('www/img/go-bible-icon.webp', GO_BIBLE_ASSETS.iconWebp);

const res = 'native-android/app/src/main/res';
for (const density of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
  write(`${res}/mipmap-${density}/ic_launcher.png`, GO_BIBLE_ASSETS[`icon_${density}`]);
  write(`${res}/mipmap-${density}/ic_launcher_round.png`, GO_BIBLE_ASSETS[`icon_${density}`]);
  write(`${res}/mipmap-${density}/ic_launcher_foreground.png`, GO_BIBLE_ASSETS[`fg_${density}`]);
}

write(`${res}/drawable/splash.png`, GO_BIBLE_ASSETS.splashPortPng);
for (const density of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
  write(`${res}/drawable-port-${density}/splash.png`, GO_BIBLE_ASSETS.splashPortPng);
  write(`${res}/drawable-land-${density}/splash.png`, GO_BIBLE_ASSETS.splashLandPng);
}
