const fs = require("fs");
const PDFDocument = require("pdfkit");
const QRCode = require("qrcode");
const { JSDOM } = require("jsdom");
const { substituirMarcadores } = require("../utils/marcadoresCertificado");
const { faixaCodigoQr, TAMANHO_CODIGO_QR_PT } = require("../utils/paginaCertificado");

// Desenha um certificado (A4 paisagem — retrato na carta de aceite —; o de
// participação pode ter verso com as atividades): imagem de fundo cobrindo a página, texto do modelo dentro da caixa definida pelas margens e QR code de
// validação na posição escolhida. Puro — recebe o fundo já carregado e os valores
// dos marcadores; quem busca dados/arquivos é certificados.service.js.

const MM = 72 / 25.4;
const PAGINA_PADRAO = { largura: 297, altura: 210 };
// Parágrafos separados por meia linha — mesmo valor da prévia HTML do admin
// (PreviaCertificado.module.scss).
const ESPACO_PARAGRAFO_EM = 0.5;
// Se o texto não couber na caixa, a fonte vai diminuindo até este limite.
const TAMANHO_MINIMO_FONTE = 6;
const ALINHAMENTOS_CODIGO_QR = { ESQUERDA: "left", CENTRO: "center", DIREITA: "right" };

// Archivo (fonte do site) vem embutida via @fontsource (WOFF, lido pelo
// fontkit do pdfkit); Times e Helvetica são as fontes padrão do PDF.
function arquivoArchivo(peso, estilo) {
  return require.resolve(`@fontsource/archivo/files/archivo-latin-${peso}-${estilo}.woff`);
}

let buffersArchivo = null;
function carregarArchivo() {
  if (!buffersArchivo) {
    buffersArchivo = {
      normal: fs.readFileSync(arquivoArchivo(400, "normal")),
      negrito: fs.readFileSync(arquivoArchivo(700, "normal")),
      italico: fs.readFileSync(arquivoArchivo(400, "italic")),
      negritoItalico: fs.readFileSync(arquivoArchivo(700, "italic")),
    };
  }
  return buffersArchivo;
}

const FONTES_PADRAO = {
  TIMES: { normal: "Times-Roman", negrito: "Times-Bold", italico: "Times-Italic", negritoItalico: "Times-BoldItalic" },
  HELVETICA: {
    normal: "Helvetica",
    negrito: "Helvetica-Bold",
    italico: "Helvetica-Oblique",
    negritoItalico: "Helvetica-BoldOblique",
  },
};

// Registra as variantes da família no documento e devolve os nomes.
function registrarFontes(doc, familia) {
  if (familia !== "ARCHIVO") return FONTES_PADRAO[familia] || FONTES_PADRAO.HELVETICA;
  const arquivos = carregarArchivo();
  const nomes = {};
  for (const [variante, buffer] of Object.entries(arquivos)) {
    const nome = `Archivo-${variante}`;
    doc.registerFont(nome, buffer);
    nomes[variante] = nome;
  }
  return nomes;
}

function fonteDoTrecho(fontes, trecho) {
  if (trecho.negrito && trecho.italico) return fontes.negritoItalico;
  if (trecho.negrito) return fontes.negrito;
  if (trecho.italico) return fontes.italico;
  return fontes.normal;
}

// ---------------------------------------------------------------------------
// HTML (p/br/strong/em, já sanitizado) -> parágrafos de trechos
// ---------------------------------------------------------------------------

const janela = new JSDOM("").window;

function extrairParagrafos(html, valores) {
  const raiz = janela.document.createElement("div");
  raiz.innerHTML = html || "";
  const paragrafos = [];
  let soltos = null; // texto fora de <p> vira um parágrafo implícito

  function coletar(no, estilo, trechos) {
    if (no.nodeType === 3) {
      const texto = substituirMarcadores(no.textContent, valores);
      if (texto) trechos.push({ texto, ...estilo });
      return;
    }
    if (no.nodeType !== 1) return;
    const tag = no.tagName;
    if (tag === "BR") {
      trechos.push({ texto: "\n", ...estilo });
      return;
    }
    const novo = {
      negrito: estilo.negrito || tag === "STRONG" || tag === "B",
      italico: estilo.italico || tag === "EM" || tag === "I",
    };
    no.childNodes.forEach((filho) => coletar(filho, novo, trechos));
  }

  raiz.childNodes.forEach((no) => {
    if (no.nodeType === 1 && no.tagName === "P") {
      soltos = null;
      const trechos = [];
      coletar(no, { negrito: false, italico: false }, trechos);
      paragrafos.push(trechos);
    } else {
      if (!soltos) {
        soltos = [];
        paragrafos.push(soltos);
      }
      coletar(no, { negrito: false, italico: false }, soltos);
    }
  });

  // Espaços do HTML que o navegador colapsaria.
  return paragrafos.map((trechos) =>
    trechos
      .map((trecho) => (trecho.texto === "\n" ? trecho : { ...trecho, texto: trecho.texto.replace(/\s+/g, " ") }))
      .filter((trecho) => trecho.texto !== "")
  );
}

// ---------------------------------------------------------------------------
// Layout próprio: o `continued` do pdfkit não alinha direito trechos com
// fontes diferentes (centralizado/justificado se sobrepõem e espaço no início
// de um trecho some), então a quebra de linha e o alinhamento são calculados
// aqui, palavra a palavra, e cada pedaço é desenhado na posição exata.
// ---------------------------------------------------------------------------

// Parágrafo -> linhas de palavras; cada palavra é uma lista de pedaços com
// estilo (ex. "<strong>Ana</strong>," = "Ana" negrito + "," normal).
function quebrarLinhas(doc, trechos, { fontes, tamanho, largura }) {
  const medir = (pedaco) => doc.font(fonteDoTrecho(fontes, pedaco)).fontSize(tamanho).widthOfString(pedaco.texto);
  const espaco = doc.font(fontes.normal).fontSize(tamanho).widthOfString(" ");

  // Sequência de palavras e quebras forçadas (<br>).
  const itens = [];
  let palavra = null;
  const fecharPalavra = () => {
    if (palavra) itens.push(palavra);
    palavra = null;
  };
  for (const trecho of trechos) {
    if (trecho.texto === "\n") {
      fecharPalavra();
      itens.push({ quebra: true });
      continue;
    }
    for (const parte of trecho.texto.split(/(\s+)/)) {
      if (!parte) continue;
      if (/^\s+$/.test(parte)) {
        fecharPalavra();
        continue;
      }
      const pedaco = { texto: parte, negrito: trecho.negrito, italico: trecho.italico };
      pedaco.largura = medir(pedaco);
      if (!palavra) palavra = { pedacos: [], largura: 0 };
      palavra.pedacos.push(pedaco);
      palavra.largura += pedaco.largura;
    }
  }
  fecharPalavra();

  // Palavra mais larga que a linha (ex. URL) é partida por caractere.
  const partirPalavra = (p) => {
    const partes = [];
    let atual = { pedacos: [], largura: 0 };
    for (const pedaco of p.pedacos) {
      for (const caractere of Array.from(pedaco.texto)) {
        const c = { texto: caractere, negrito: pedaco.negrito, italico: pedaco.italico };
        c.largura = medir(c);
        if (atual.largura + c.largura > largura && atual.pedacos.length > 0) {
          partes.push(atual);
          atual = { pedacos: [], largura: 0 };
        }
        atual.pedacos.push(c);
        atual.largura += c.largura;
      }
    }
    if (atual.pedacos.length > 0) partes.push(atual);
    return partes;
  };

  const linhas = [];
  let linha = { palavras: [], largura: 0, forcada: false };
  const fecharLinha = (forcada) => {
    linha.forcada = forcada;
    linhas.push(linha);
    linha = { palavras: [], largura: 0, forcada: false };
  };
  for (const item of itens) {
    if (item.quebra) {
      fecharLinha(true);
      continue;
    }
    const partes = item.largura > largura ? partirPalavra(item) : [item];
    for (const p of partes) {
      const acrescimo = (linha.palavras.length > 0 ? espaco : 0) + p.largura;
      if (linha.palavras.length > 0 && linha.largura + acrescimo > largura) fecharLinha(false);
      linha.largura += (linha.palavras.length > 0 ? espaco : 0) + p.largura;
      linha.palavras.push(p);
    }
  }
  fecharLinha(true);
  return { linhas, espaco };
}

function diagramar(doc, paragrafos, parametros) {
  return paragrafos.map((trechos) => quebrarLinhas(doc, trechos, parametros));
}

function alturaDiagramada(diagramados, { tamanho, entrelinha }) {
  const linhas = diagramados.reduce((total, p) => total + p.linhas.length, 0);
  return linhas * tamanho * entrelinha + Math.max(0, diagramados.length - 1) * tamanho * ESPACO_PARAGRAFO_EM;
}

// Mesmo modelo do CSS: cada linha ocupa tamanho × entrelinha e o texto fica
// centralizado verticalmente nela (half-leading).
function desenharDiagramados(doc, diagramados, { fontes, x, y, largura, tamanho, entrelinha, alinhamento }) {
  const alturaLinha = tamanho * entrelinha;
  const alturaNatural = doc.font(fontes.normal).fontSize(tamanho).currentLineHeight();
  const meioEntrelinha = (alturaLinha - alturaNatural) / 2;

  let cursor = y;
  diagramados.forEach(({ linhas, espaco }, indice) => {
    if (indice > 0) cursor += tamanho * ESPACO_PARAGRAFO_EM;
    for (const linha of linhas) {
      const sobra = largura - linha.largura;
      const lacunas = linha.palavras.length - 1;
      const justificar = alinhamento === "JUSTIFICADO" && !linha.forcada && lacunas > 0;
      let xAtual = x;
      if (alinhamento === "CENTRO") xAtual += sobra / 2;
      else if (alinhamento === "DIREITA") xAtual += sobra;
      const espacoEntre = justificar ? espaco + sobra / lacunas : espaco;

      linha.palavras.forEach((palavra) => {
        for (const pedaco of palavra.pedacos) {
          doc
            .font(fonteDoTrecho(fontes, pedaco))
            .fontSize(tamanho)
            .text(pedaco.texto, xAtual, cursor + meioEntrelinha, { lineBreak: false });
          xAtual += pedaco.largura;
        }
        xAtual += espacoEntre;
      });
      cursor += alturaLinha;
    }
  });
  return cursor;
}

// ---------------------------------------------------------------------------
// QR code
// ---------------------------------------------------------------------------

// modelo: esquerdaQr/topoQr (canto superior esquerdo do QR, em mm),
// tamanhoQr e alinhamentoCodigoQr; a faixa do código embaixo vem de
// faixaCodigoQr, a mesma conta da prévia do admin.
function desenharQr(doc, { imagemQr, modelo, cor, codigo, fontes, pagina }) {
  const lado = modelo.tamanhoQr * MM;
  const xQr = modelo.esquerdaQr * MM;
  const yQr = modelo.topoQr * MM;
  doc.image(imagemQr, xQr, yQr, { width: lado, height: lado });

  const faixa = faixaCodigoQr(modelo, pagina);
  const opcoes = {
    width: faixa.largura * MM,
    align: ALINHAMENTOS_CODIGO_QR[modelo.alinhamentoCodigoQr] || "center",
    lineBreak: false,
  };
  doc
    .fillColor(cor)
    .font(fontes.normal)
    .fontSize(TAMANHO_CODIGO_QR_PT)
    .text("Código de validação", faixa.esquerda * MM, yQr + lado + 2, opcoes)
    .font(fontes.negrito)
    .text(codigo, faixa.esquerda * MM, doc.y, opcoes);
}

// ---------------------------------------------------------------------------
// Verso com as atividades (só participação no evento)
// ---------------------------------------------------------------------------

// Geometria em mm/pt — a prévia do admin (PreviaVersoCertificado) usa os
// mesmos números (lib/certificados.js#GEOMETRIA_VERSO).
const VERSO = {
  tituloPt: 20,
  subtituloPt: 9.5,
  filete: { largura: 18, espessura: 0.8 }, // mm / pt
  espacoCabecalho: 7, // mm entre o cabeçalho e os cartões
  rodapePt: 7.5,
  espacoRodape: 5, // mm entre os cartões e o rodapé
  espacoCartoes: 4, // mm entre cartões
  larguraMaxCartao: 110, // mm
  paddingCartao: 4.5, // mm
  raioCartao: 2.5, // mm
  tipoPt: 7,
  nomePt: 10.5,
  metaPt: 8,
  linhasNome: 3,
};

// "em 11 de novembro de 2026" → "11 de novembro de 2026"
function dataDoCartao(dataAtividade) {
  return String(dataAtividade || "").replace(/^em\s+/, "");
}

function metaDoCartao(atividade) {
  const carga = atividade.cargaHoraria ? `${atividade.cargaHoraria} h` : "";
  return [dataDoCartao(atividade.dataAtividade), carga].filter(Boolean).join(" · ");
}

function totalCargaHoraria(atividades) {
  return atividades.reduce((total, a) => total + (Number(a.cargaHoraria) || 0), 0);
}

// Altura de um cartão para uma largura de coluna (o maior conteúdo define a
// altura de todos, pra grade ficar alinhada).
function alturaCartoes(doc, atividades, larguraCartao, fontes) {
  const pad = VERSO.paddingCartao * MM;
  const larguraTexto = larguraCartao - pad * 2 - 3; // 3 pt do filete lateral
  const alturaLinhaNome = doc.font(fontes.negrito).fontSize(VERSO.nomePt).currentLineHeight(true) * 1.15;
  let maior = 0;
  for (const atividade of atividades) {
    const alturaNome = Math.min(
      doc.font(fontes.negrito).fontSize(VERSO.nomePt).heightOfString(atividade.atividade || "", { width: larguraTexto, lineGap: VERSO.nomePt * 0.15 }),
      alturaLinhaNome * VERSO.linhasNome
    );
    const tipo = atividade.tipoAtividade ? VERSO.tipoPt * 1.3 + 1.5 * MM : 0;
    const meta = metaDoCartao(atividade) ? 2 * MM + VERSO.metaPt * 1.25 : 0;
    maior = Math.max(maior, pad * 2 + tipo + alturaNome + meta);
  }
  return maior;
}

// Escolhe colunas (até 4) para caber numa página; se nem assim couber,
// pagina com a maior grade possível.
function planejarGrade(doc, atividades, { largura, altura, fontes }) {
  const n = atividades.length;
  const gap = VERSO.espacoCartoes * MM;
  const minimo = n === 1 ? 1 : n <= 4 ? 2 : 3;
  let plano = null;
  for (let colunas = minimo; colunas <= Math.max(minimo, 4); colunas += 1) {
    const larguraCartao = Math.min((largura - gap * (colunas - 1)) / colunas, VERSO.larguraMaxCartao * MM);
    const alturaCartao = alturaCartoes(doc, atividades, larguraCartao, fontes);
    const linhasPorPagina = Math.max(1, Math.floor((altura + gap) / (alturaCartao + gap)));
    plano = { colunas, larguraCartao, alturaCartao, linhasPorPagina, porPagina: colunas * linhasPorPagina };
    if (plano.porPagina >= n || colunas >= 4) break;
  }
  return plano;
}

function desenharCartao(doc, atividade, { x, y, largura, altura, fontes, corTexto, corDestaque }) {
  const pad = VERSO.paddingCartao * MM;
  doc.save();
  doc.roundedRect(x, y, largura, altura, VERSO.raioCartao * MM).fillOpacity(0.62).fill("#FFFFFF");
  doc.restore();
  doc.save();
  doc
    .roundedRect(x, y, largura, altura, VERSO.raioCartao * MM)
    .lineWidth(0.6)
    .strokeOpacity(0.35)
    .stroke(corDestaque);
  doc.restore();
  // Filete lateral na cor de destaque.
  doc.save();
  doc.rect(x + pad, y + pad, 1.4, altura - pad * 2).fill(corDestaque);
  doc.restore();

  const xTexto = x + pad + 6;
  const larguraTexto = largura - pad * 2 - 6;
  let cursor = y + pad;
  if (atividade.tipoAtividade) {
    doc
      .fillColor(corDestaque)
      .font(fontes.negrito)
      .fontSize(VERSO.tipoPt)
      .text(atividade.tipoAtividade.toUpperCase(), xTexto, cursor, {
        width: larguraTexto,
        characterSpacing: 0.8,
        lineBreak: false,
        ellipsis: true,
      });
    cursor += VERSO.tipoPt * 1.3 + 1.5 * MM;
  }
  const alturaLinhaNome = doc.font(fontes.negrito).fontSize(VERSO.nomePt).currentLineHeight(true) * 1.15;
  doc.fillColor(corTexto).text(atividade.atividade || "", xTexto, cursor, {
    width: larguraTexto,
    height: alturaLinhaNome * VERSO.linhasNome,
    lineGap: VERSO.nomePt * 0.15,
    ellipsis: true,
  });
  const meta = metaDoCartao(atividade);
  if (meta) {
    doc.save();
    doc
      .fillOpacity(0.78)
      .fillColor(corTexto)
      .font(fontes.normal)
      .fontSize(VERSO.metaPt)
      .text(meta, xTexto, y + altura - pad - VERSO.metaPt * 1.25, { width: larguraTexto, lineBreak: false, ellipsis: true });
    doc.restore();
  }
}

// verso: { titulo, subtitulo, atividades, imagemFundo, margemHorizontal,
// margemVertical, corTexto, corDestaque }. Uma página (ou mais, se as
// atividades não couberem) depois da frente.
function desenharVerso(doc, verso, { fontes, larguraPagina, alturaPagina, codigo }) {
  const x0 = verso.margemHorizontal * MM;
  const y0 = verso.margemVertical * MM;
  const largura = larguraPagina - x0 * 2;
  const alturaArea = alturaPagina - y0 * 2;
  const corTexto = verso.corTexto || "#2B2622";
  const corDestaque = verso.corDestaque || corTexto;
  const atividades = verso.atividades;
  const total = totalCargaHoraria(atividades);
  const rodape = [
    `${atividades.length} ${atividades.length === 1 ? "atividade" : "atividades"}${total ? ` · ${total} horas` : ""}`,
    `Código de validação ${codigo}`,
  ];

  // Cabeçalho medido uma vez (repete em cada página).
  const alturaTitulo = doc.font(fontes.negrito).fontSize(VERSO.tituloPt).heightOfString(verso.titulo, { width: largura });
  const alturaSubtitulo = verso.subtitulo
    ? doc.font(fontes.normal).fontSize(VERSO.subtituloPt).heightOfString(verso.subtitulo, { width: largura, lineGap: 1.5 })
    : 0;
  const alturaCabecalho = alturaTitulo + (alturaSubtitulo ? 2 * MM + alturaSubtitulo : 0) + 3 * MM + VERSO.filete.espessura;
  const alturaRodape = VERSO.rodapePt * 1.3;
  const topoGrade = y0 + alturaCabecalho + VERSO.espacoCabecalho * MM;
  const alturaGrade = alturaArea - (topoGrade - y0) - alturaRodape - VERSO.espacoRodape * MM;

  const plano = planejarGrade(doc, atividades, { largura, altura: alturaGrade, fontes });
  const gap = VERSO.espacoCartoes * MM;
  const paginas = [];
  for (let i = 0; i < atividades.length; i += plano.porPagina) paginas.push(atividades.slice(i, i + plano.porPagina));

  paginas.forEach((daPagina, indicePagina) => {
    doc.addPage({ size: [larguraPagina, alturaPagina], margin: 0 });
    if (verso.imagemFundo) {
      doc.image(verso.imagemFundo, 0, 0, { cover: [larguraPagina, alturaPagina], align: "center", valign: "center" });
    }

    // Cabeçalho
    let cursor = y0;
    doc.fillColor(corTexto).font(fontes.negrito).fontSize(VERSO.tituloPt);
    doc.text(paginas.length > 1 && indicePagina > 0 ? `${verso.titulo} (continuação)` : verso.titulo, x0, cursor, {
      width: largura,
      align: "center",
    });
    cursor += alturaTitulo;
    if (verso.subtitulo) {
      cursor += 2 * MM;
      doc.save();
      doc.fillOpacity(0.8).fillColor(corTexto).font(fontes.normal).fontSize(VERSO.subtituloPt);
      doc.text(verso.subtitulo, x0, cursor, { width: largura, align: "center", lineGap: 1.5 });
      doc.restore();
      cursor += alturaSubtitulo;
    }
    cursor += 3 * MM;
    const larguraFilete = VERSO.filete.largura * MM;
    doc.save();
    doc.rect(x0 + (largura - larguraFilete) / 2, cursor, larguraFilete, VERSO.filete.espessura).fill(corDestaque);
    doc.restore();

    // Grade, centralizada nos dois eixos.
    const linhas = Math.ceil(daPagina.length / plano.colunas);
    const alturaUsada = linhas * plano.alturaCartao + (linhas - 1) * gap;
    const yGrade = topoGrade + Math.max(0, (alturaGrade - alturaUsada) / 2);
    daPagina.forEach((atividade, i) => {
      const linha = Math.floor(i / plano.colunas);
      const naLinha = Math.min(plano.colunas, daPagina.length - linha * plano.colunas);
      const larguraLinha = naLinha * plano.larguraCartao + (naLinha - 1) * gap;
      const coluna = i % plano.colunas;
      desenharCartao(doc, atividade, {
        x: x0 + (largura - larguraLinha) / 2 + coluna * (plano.larguraCartao + gap),
        y: yGrade + linha * (plano.alturaCartao + gap),
        largura: plano.larguraCartao,
        altura: plano.alturaCartao,
        fontes,
        corTexto,
        corDestaque,
      });
    });

    // Rodapé
    const yRodape = y0 + alturaArea - alturaRodape;
    doc.save();
    doc.fillOpacity(0.78).fillColor(corTexto).font(fontes.normal).fontSize(VERSO.rodapePt);
    doc.text(rodape[0], x0, yRodape, { width: largura / 2, align: "left", lineBreak: false });
    const textoDireita = paginas.length > 1 ? `${rodape[1]} · ${indicePagina + 1}/${paginas.length}` : rodape[1];
    doc.text(textoDireita, x0 + largura / 2, yRodape, { width: largura / 2, align: "right", lineBreak: false });
    doc.restore();
  });
}

// ---------------------------------------------------------------------------
// Documento
// ---------------------------------------------------------------------------

// pagina: { largura, altura } em mm (utils/paginaCertificado.js).
// verso (opcional): ver desenharVerso — só com atividades.
async function gerarPdfCertificado({
  modelo,
  valores,
  codigo,
  urlValidacao,
  imagemFundo,
  titulo,
  pagina = PAGINA_PADRAO,
  verso = null,
}) {
  const larguraPagina = pagina.largura * MM;
  const alturaPagina = pagina.altura * MM;
  const doc = new PDFDocument({
    size: [larguraPagina, alturaPagina],
    margin: 0,
    info: { Title: titulo || "Certificado", Author: "Narrativas Interculturais, Decoloniais e Antirracistas em Educação" },
  });
  const partes = [];
  doc.on("data", (parte) => partes.push(parte));
  const terminou = new Promise((resolver, rejeitar) => {
    doc.on("end", () => resolver(Buffer.concat(partes)));
    doc.on("error", rejeitar);
  });

  if (imagemFundo) {
    doc.image(imagemFundo, 0, 0, { cover: [larguraPagina, alturaPagina], align: "center", valign: "center" });
  }

  const fontes = registrarFontes(doc, modelo.fonte);
  const x = modelo.margemEsquerda * MM;
  const topo = modelo.margemSuperior * MM;
  const largura = Math.max(20, larguraPagina - (modelo.margemEsquerda + modelo.margemDireita) * MM);
  const alturaCaixa = Math.max(20, alturaPagina - (modelo.margemSuperior + modelo.margemInferior) * MM);
  const paragrafos = extrairParagrafos(modelo.texto, valores);

  // Reduz a fonte em passos de 0,5 pt até o texto caber na caixa.
  let tamanho = modelo.tamanhoFonte;
  const parametros = () => ({
    fontes,
    largura,
    tamanho,
    entrelinha: modelo.entrelinha,
    alinhamento: modelo.alinhamento,
  });
  let diagramados = diagramar(doc, paragrafos, parametros());
  while (alturaDiagramada(diagramados, parametros()) > alturaCaixa && tamanho > TAMANHO_MINIMO_FONTE) {
    tamanho = Math.max(TAMANHO_MINIMO_FONTE, tamanho - 0.5);
    diagramados = diagramar(doc, paragrafos, parametros());
  }
  const altura = alturaDiagramada(diagramados, parametros());

  const y = modelo.alinhamentoVertical === "CENTRO" ? topo + Math.max(0, (alturaCaixa - altura) / 2) : topo;
  doc.fillColor(modelo.corTexto || "#2B2622");
  desenharDiagramados(doc, diagramados, { ...parametros(), x, y });

  // Fundo transparente (#0000 = alfa zero): o QR fica sobre a imagem de fundo
  // do certificado, só com os módulos na cor escolhida.
  const corQr = modelo.corQr || "#000000";
  const imagemQr = await QRCode.toBuffer(urlValidacao, {
    type: "png",
    margin: 1,
    width: 512,
    errorCorrectionLevel: "M",
    color: { dark: corQr, light: "#0000" },
  });
  desenharQr(doc, { imagemQr, modelo, cor: corQr, codigo, fontes, pagina });

  if (verso?.atividades?.length) {
    desenharVerso(doc, verso, { fontes, larguraPagina, alturaPagina, codigo });
  }

  doc.end();
  return terminou;
}

module.exports = { gerarPdfCertificado };
