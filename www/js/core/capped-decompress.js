/**
 * Descompactação com teto (auditoria 21/12/2026): pacote/documento
 * malformado ou hostil (zip bomb) não pode expandir sem limite na
 * memória e derrubar o aplicativo. Lê o fluxo em pedaços e aborta
 * ao passar do teto, com erro em pt-BR nomeando o limite.
 */
export async function decompressCapped(bytes, format, maxBytes, label = 'arquivo') {
  if (typeof DecompressionStream !== 'function') {
    throw new Error(`Este aparelho não suporta descompactar ${label}.`);
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      try { await reader.cancel(); } catch (err) { /* já abortando */ }
      throw new Error(
        `${label} descompactado passa do limite de segurança ` +
        `(${Math.round(maxBytes / (1024 * 1024))} MB); nada foi carregado.`);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let pos = 0;
  for (const chunk of chunks) { out.set(chunk, pos); pos += chunk.byteLength; }
  return out;
}

export async function decompressTextCapped(bytes, format, maxBytes, label) {
  return new TextDecoder('utf-8').decode(
    await decompressCapped(bytes, format, maxBytes, label));
}
