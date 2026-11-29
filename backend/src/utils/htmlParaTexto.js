// Versão em texto puro de um e-mail, derivada do próprio HTML em
// enviarEmail — nenhum template precisa escrever o texto duas vezes.
// Mensagem só com a parte HTML é um dos sinais clássicos de pontuação de
// spam (e ainda há cliente configurado para mostrar só texto), então todo
// envio sai como multipart: text/plain + text/html.

// Só as entidades que o nosso HTML de e-mail realmente produz
// (utils/escaparHtml.js) mais as que aparecem no texto livre dos modelos.
const ENTIDADES = {
  "&nbsp;": " ",
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&apos;": "'",
  "&middot;": "·",
  "&bull;": "•",
  "&hellip;": "…",
  "&mdash;": "—",
  "&ndash;": "–",
  "&laquo;": "«",
  "&raquo;": "»",
};

// Rodada só DEPOIS de remover as tags: decodificar antes faria um "&lt;b&gt;"
// escapado virar tag de verdade e ser engolido na remoção.
function decodificarEntidades(texto) {
  return texto.replace(/&(?:#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entidade) => {
    const minuscula = entidade.toLowerCase();
    if (ENTIDADES[minuscula] !== undefined) return ENTIDADES[minuscula];
    const hexadecimal = /^&#x([0-9a-f]+);$/i.exec(entidade);
    if (hexadecimal) return String.fromCodePoint(parseInt(hexadecimal[1], 16));
    const decimal = /^&#(\d+);$/.exec(entidade);
    if (decimal) return String.fromCodePoint(Number(decimal[1]));
    return entidade;
  });
}

function textoDaTag(html) {
  return html
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function htmlParaTexto(html) {
  let texto = String(html ?? "");

  // Fora do fluxo do texto.
  texto = texto.replace(/<!doctype[^>]*>/gi, "");
  texto = texto.replace(/<!--[\s\S]*?-->/g, "");
  texto = texto.replace(/<(head|style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, "");

  // O HTML colapsa qualquer sequência de espaço em um só, inclusive a quebra
  // de linha — a identação dos templates não é parágrafo. Colapsar aqui, antes
  // de inserir as quebras de bloco, evita frase cortada no meio só porque o
  // template literal quebrou a linha no código.
  texto = texto.replace(/\s+/g, " ");

  // Imagem: vale o alt, quando há (é o QR do crachá, por exemplo).
  texto = texto.replace(/<img\b[^>]*>/gi, (tag) => {
    const alt = /\balt\s*=\s*"([^"]*)"/i.exec(tag);
    const rotulo = alt ? alt[1].trim() : "";
    return rotulo ? `\n[${rotulo}]\n` : "";
  });

  // Link: "rótulo (url)" — o endereço tem de aparecer por extenso, porque em
  // texto puro não há o que clicar. Quando o rótulo já é o próprio endereço
  // (o link de reserva embaixo de cada botão), não repete.
  texto = texto.replace(
    /<a\b[^>]*\bhref\s*=\s*"([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi,
    (tagInteira, href, interno) => {
      const url = decodificarEntidades(href.trim());
      const rotulo = textoDaTag(interno);
      if (!rotulo) return url;
      if (rotulo === url || `mailto:${rotulo}` === url) return rotulo;
      return `${rotulo} (${url})`;
    }
  );

  // Quebras de bloco.
  texto = texto.replace(/<br\s*\/?>/gi, "\n");
  texto = texto.replace(/<(ul|ol)\b[^>]*>/gi, "\n");
  texto = texto.replace(/<li\b[^>]*>/gi, "- ");
  // Célula vira separador: as tabelas de dados (texto livre dos modelos) saem
  // legíveis e as tabelas de diagramação, com uma célula por linha, terminam
  // com um separador solto que a limpeza por linha remove.
  texto = texto.replace(/<\/t[dh]>/gi, " | ");
  // Item de lista fecha com uma quebra só: a lista fica junta, como no HTML.
  texto = texto.replace(/<\/li>/gi, "\n");
  texto = texto.replace(/<\/(tr|p|div|h[1-6]|ul|ol|table)>/gi, "\n\n");

  texto = texto.replace(/<[^>]*>/g, "");
  texto = decodificarEntidades(texto);

  return texto
    .replace(/\r/g, "")
    .split("\n")
    .map((linha) =>
      linha
        .replace(/[ \t ]+/g, " ")
        .replace(/^\s*\|\s*/, "")
        .replace(/\s*\|\s*$/, "")
        .trim()
    )
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

module.exports = htmlParaTexto;
