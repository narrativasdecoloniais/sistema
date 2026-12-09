const crypto = require("crypto");
const sharp = require("sharp");
const prisma = require("../config/prisma");
const env = require("../config/env");
const { slotDe, separarSlot } = require("../utils/slotCertificado");
const archiver = require("archiver");
const ErroHttp = require("../utils/erroHttp");
const storageService = require("./storage.service");
const sanitizarTextoCertificado = require("../utils/sanitizarTextoCertificado");
const {
  MARCADORES_POR_TIPO,
  marcadoresDesconhecidos,
  formatarDataLongaBrasilia,
} = require("../utils/marcadoresCertificado");
const {
  CAMPOS_EDICAO,
  listarElegiveis,
  montarItemManual,
  contaValida,
  dadosEdicao,
  dadosAtividade,
  INCLUDE_ATIVIDADE,
  chaveUsuario,
  chavePresenca,
  chaveCartaAceite,
} = require("./certificadosElegiveis");
const { gerarPdfCertificado } = require("./pdfCertificado.service");
const { paginaCertificado, posicaoQrPadrao } = require("../utils/paginaCertificado");
const { criterioCartaDe } = require("../utils/criterioCartaAceite");
const emailService = require("./email.service");
const { camposContaPorEmail } = require("./atividades.service");
const escaparHtml = require("../utils/escaparHtml");

// Certificados de uma edição (seção CERTIFICADOS do admin). A organização
// configura um modelo por tipo (fundo, texto com marcadores, margens, QR),
// gera os certificados de quem tem direito (certificadosElegiveis.js), revisa,
// inclui/revoga manualmente e libera o tipo — só então o participante baixa o
// PDF na área dele. Cada certificado tem um código público validado em
// /validar-certificado/<codigo> (QR code impresso no PDF).
//
// A carta de aceite (CARTA_ACEITE) e a declaração de monitoria
// (DECLARACAO_MONITORIA) usam a mesma estrutura, com três diferenças: são A4
// retrato, são liberadas sozinhas por um marco da própria edição
// (CAMPO_LIBERACAO_POR_TIPO, sem o botão Liberar) e são baixadas na tela de
// quem recebe — a carta pelo autor principal em Minhas submissões
// (pdfCartaAceite), a declaração pelo próprio monitor em Monitoria
// (pdfDeclaracaoMonitoria) —, não em Meus certificados. Cada uma tem tela
// própria no admin (listarCartasAceite em Submissões › Carta de aceite, seção
// SUBMISSOES_RESULTADO; listarDeclaracoesMonitoria na aba Declaração da
// Monitoria, seção MONITORIA) e fica fora da tela de Certificados
// (TIPOS_TELA_CERTIFICADOS).

const TIPOS = [
  "PARTICIPACAO_EVENTO",
  "PRESENCA_ATIVIDADE",
  "APRESENTACAO_TRABALHO",
  "AVALIADOR",
  "MONITOR",
  "ATUACAO_ATIVIDADE",
  "EQUIPE_EVENTO",
  "CARTA_ACEITE",
  "DECLARACAO_MONITORIA",
];

// Liberados por um marco da própria edição, não pelo botão Liberar: a carta
// de aceite pela divulgação do resultado das submissões, a declaração de
// monitoria pela divulgação do resultado da monitoria.
const CAMPO_LIBERACAO_POR_TIPO = {
  CARTA_ACEITE: "resultadoDivulgadoEm",
  DECLARACAO_MONITORIA: "resultadoMonitoriaDivulgadoEm",
};
const TIPOS_LIBERADOS_COM_RESULTADO = Object.keys(CAMPO_LIBERACAO_POR_TIPO);
const liberadoComResultado = (tipo) => Object.hasOwn(CAMPO_LIBERACAO_POR_TIPO, tipo);
// Quando o tipo foi liberado nessa edição (null = ainda não).
const marcoLiberacao = (edicao, tipo) => edicao[CAMPO_LIBERACAO_POR_TIPO[tipo]] ?? null;
// Mensagem de 409 de quem depende desse marco.
const MARCO_PENDENTE = {
  CARTA_ACEITE: "As cartas de aceite só ficam disponíveis depois da divulgação do resultado.",
  DECLARACAO_MONITORIA:
    "As declarações de monitoria só ficam disponíveis depois da divulgação do resultado da monitoria.",
};
// Os que aparecem na tela de Certificados.
const TIPOS_TELA_CERTIFICADOS = TIPOS.filter((tipo) => !liberadoComResultado(tipo));

const ROTULOS_TIPO = {
  PARTICIPACAO_EVENTO: "Participação no evento",
  PRESENCA_ATIVIDADE: "Presença em atividade",
  APRESENTACAO_TRABALHO: "Apresentação de trabalho",
  AVALIADOR: "Avaliação de trabalhos",
  MONITOR: "Monitoria",
  ATUACAO_ATIVIDADE: "Atuação em atividade",
  EQUIPE_EVENTO: "Equipe do evento",
  CARTA_ACEITE: "Carta de aceite",
  DECLARACAO_MONITORIA: "Declaração de monitoria",
};

// Rótulo do certificado: a categoria extra da equipe usa o próprio nome.
const rotuloDe = (certificado) => certificado.categoria?.nome || ROTULOS_TIPO[certificado.tipo];

const TEXTO_PADRAO_CATEGORIA =
  "<p>Certificamos que <strong>{{nome}}</strong> atuou como {{funcao}} no {{edicao}}, realizado {{periodoEvento}}, com carga horária de {{cargaHoraria}} horas.</p>";

const TEXTOS_PADRAO = {
  PARTICIPACAO_EVENTO:
    "<p>Certificamos que <strong>{{nome}}</strong> participou do {{edicao}}, realizado {{periodoEvento}}, com carga horária de {{cargaHoraria}} horas.</p>",
  PRESENCA_ATIVIDADE:
    "<p>Certificamos que <strong>{{nome}}</strong> participou da atividade <em>{{atividade}}</em>, realizada {{dataAtividade}}, no {{edicao}}, com carga horária de {{cargaHoraria}} horas.</p>",
  APRESENTACAO_TRABALHO:
    "<p>Certificamos que <strong>{{nome}}</strong> apresentou o trabalho <em>{{titulo}}</em>, de autoria de {{autores}}, na modalidade {{modalidade}}, durante o {{edicao}}, realizado {{periodoEvento}}.</p>",
  AVALIADOR:
    "<p>Certificamos que <strong>{{nome}}</strong> atuou como avaliador(a) dos trabalhos submetidos ao {{edicao}}, tendo avaliado {{trabalhosAvaliados}} trabalho(s).</p>",
  MONITOR:
    "<p>Certificamos que <strong>{{nome}}</strong> atuou como monitor(a) voluntário(a) do {{edicao}}, realizado {{periodoEvento}}, com carga horária de {{cargaHoraria}} horas.</p>",
  ATUACAO_ATIVIDADE:
    "<p>Certificamos que <strong>{{nome}}</strong> atuou como {{funcao}} na atividade <em>{{atividade}}</em>, realizada {{dataAtividade}}, no {{edicao}}, com carga horária de {{cargaHoraria}} horas.</p>",
  EQUIPE_EVENTO:
    "<p>Certificamos que <strong>{{nome}}</strong> integrou a equipe do {{edicao}}, realizado {{periodoEvento}}, com carga horária de {{cargaHoraria}} horas.</p>",
  DECLARACAO_MONITORIA:
    "<p><strong>DECLARAÇÃO</strong></p><p></p><p>Declaramos que <strong>{{nome}}</strong>, documento {{documento}}, foi selecionado(a) para atuar como monitor(a) voluntário(a) do {{edicao}}, que será realizado {{periodoEvento}}, em {{local}}.</p><p>A seleção foi divulgada em {{dataResultado}}. Esta declaração é emitida a pedido da pessoa interessada, para apresentação onde for necessário.</p><p></p><p>{{cidade}}, {{dataEmissao}}.</p><p></p><p>Comissão Organizadora<br>{{edicao}}</p>",
  CARTA_ACEITE:
    "<p><strong>CARTA DE ACEITE</strong></p><p></p><p>{{cidade}}, {{dataResultado}}.</p><p></p><p>Prezado(a) <strong>{{nome}}</strong>,</p><p>A Comissão Organizadora do {{edicao}} tem a satisfação de informar que o trabalho <strong><em>{{titulo}}</em></strong>, de autoria de {{autores}}, submetido na modalidade {{modalidade}}, área temática {{area}}, foi <strong>aceito</strong> para apresentação no evento, que será realizado {{periodoEvento}}, em {{local}}.</p><p>Agradecemos a sua contribuição e contamos com a sua presença.</p><p></p><p>Atenciosamente,</p><p>Comissão Organizadora<br>{{edicao}}</p>",
};

// Layout padrão da carta e da declaração (A4 retrato, texto corrido de cima
// para baixo).
const LAYOUT_RETRATO = {
  margemSuperior: 45,
  margemInferior: 50,
  margemEsquerda: 25,
  margemDireita: 25,
  alinhamento: "JUSTIFICADO",
  alinhamentoVertical: "TOPO",
  tamanhoFonte: 12,
  entrelinha: 1.5,
  tamanhoQr: 20,
};

const LAYOUT_PADRAO_TIPO = {
  CARTA_ACEITE: LAYOUT_RETRATO,
  DECLARACAO_MONITORIA: LAYOUT_RETRATO,
};

// Verso com as atividades: só no certificado de participação no evento.
const TIPO_COM_VERSO = "PARTICIPACAO_EVENTO";
// Título padrão do verso conforme "Quem recebe": com inscritos credenciados
// entra também quem ficou na lista de espera, então "realizadas" afirmaria
// uma presença que não foi conferida. Espelho em lib/certificados.js.
const TITULOS_VERSO_PADRAO = {
  PRESENCA_NA_ATIVIDADE: "Atividades realizadas",
  INSCRITOS_CREDENCIADOS: "Atividades inscritas",
};
function tituloVersoPadrao(criterio) {
  return TITULOS_VERSO_PADRAO[criterio] || TITULOS_VERSO_PADRAO.PRESENCA_NA_ATIVIDADE;
}
const CAMPOS_VERSO = ["versoAtividades", "tituloVerso", "margemVersoHorizontal", "margemVersoVertical", "corDestaqueVerso"];
const MAX_ATIVIDADES_EXEMPLO = 12;

const CAMPOS_LAYOUT = [
  "margemSuperior",
  "margemInferior",
  "margemEsquerda",
  "margemDireita",
  "alinhamento",
  "alinhamentoVertical",
  "fonte",
  "tamanhoFonte",
  "entrelinha",
  "corTexto",
  "esquerdaQr",
  "topoQr",
  "tamanhoQr",
  "alinhamentoCodigoQr",
  "corQr",
  "cargaHoraria",
];

function modeloPadrao(tipo, deCategoria = false) {
  const modelo = {
    id: null,
    tipo,
    imagemFundo: null,
    larguraFundo: null,
    alturaFundo: null,
    texto: deCategoria ? TEXTO_PADRAO_CATEGORIA : TEXTOS_PADRAO[tipo],
    margemSuperior: 62,
    margemInferior: 45,
    margemEsquerda: 40,
    margemDireita: 40,
    alinhamento: "CENTRO",
    alinhamentoVertical: "CENTRO",
    fonte: "ARCHIVO",
    tamanhoFonte: 16,
    entrelinha: 1.4,
    corTexto: "#2B2622",
    tamanhoQr: 24,
    corQr: "#000000",
    cargaHoraria: null,
    versoAtividades: false,
    tituloVerso: null,
    imagemFundoVerso: null,
    margemVersoHorizontal: 25,
    margemVersoVertical: 22,
    corDestaqueVerso: "#8A4B2A",
    usarLayoutPadrao: false,
    liberadoEm: null,
    updatedAt: null,
    ...LAYOUT_PADRAO_TIPO[tipo],
  };
  return { ...modelo, ...posicaoQrPadrao(paginaCertificado(tipo), modelo.tamanhoQr) };
}

function projetarModelo(modelo) {
  const { edicaoId, categoriaChave, ...resto } = modelo;
  return { ...resto, salvo: Boolean(modelo.id) };
}

// ---------------------------------------------------------------------------
// Layout padrão da edição (LayoutCertificado): fundo, área do texto,
// tipografia e QR por orientação da página. O modelo que o usa
// (usarLayoutPadrao) recebe esses campos no lugar dos próprios na hora de
// desenhar o PDF; os próprios ficam guardados para o "Personalizar".
// ---------------------------------------------------------------------------

const ORIENTACOES = ["PAISAGEM", "RETRATO"];
const CAMPOS_LAYOUT_PADRAO = [
  "margemSuperior",
  "margemInferior",
  "margemEsquerda",
  "margemDireita",
  "alinhamento",
  "alinhamentoVertical",
  "fonte",
  "tamanhoFonte",
  "entrelinha",
  "corTexto",
  "esquerdaQr",
  "topoQr",
  "tamanhoQr",
  "alinhamentoCodigoQr",
  "corQr",
];
const CAMPOS_IMAGEM_FUNDO = ["imagemFundo", "larguraFundo", "alturaFundo"];
// Tipo cujo modelo padrão e página servem de referência de cada orientação.
const TIPO_REFERENCIA_ORIENTACAO = { PAISAGEM: "PARTICIPACAO_EVENTO", RETRATO: "CARTA_ACEITE" };

const orientacaoDe = (tipo) => {
  const { largura, altura } = paginaCertificado(tipo);
  return altura > largura ? "RETRATO" : "PAISAGEM";
};

const pegar = (origem, campos) => Object.fromEntries(campos.map((campo) => [campo, origem[campo] ?? null]));

// Valores de fábrica do layout, para a edição que ainda não salvou o dela.
function layoutBase(orientacao) {
  return pegar(modeloPadrao(TIPO_REFERENCIA_ORIENTACAO[orientacao]), [...CAMPOS_IMAGEM_FUNDO, ...CAMPOS_LAYOUT_PADRAO]);
}

function agruparLayouts(linhas) {
  const porEdicao = new Map();
  for (const linha of linhas) {
    const atual = porEdicao.get(linha.edicaoId) || { PAISAGEM: null, RETRATO: null };
    atual[linha.orientacao] = linha;
    porEdicao.set(linha.edicaoId, atual);
  }
  return porEdicao;
}

// { PAISAGEM: layout | null, RETRATO: layout | null } da edição.
async function layoutsDe(edicaoId, db = prisma) {
  const linhas = await db.layoutCertificado.findMany({ where: { edicaoId } });
  return agruparLayouts(linhas).get(edicaoId) || { PAISAGEM: null, RETRATO: null };
}

// O modelo como vai para o PDF: com o layout padrão da edição por cima, se
// ele usa e a edição tem um salvo.
function comLayoutPadrao(modelo, layouts) {
  const layout = layouts?.[orientacaoDe(modelo.tipo)];
  if (!layout || !modelo.usarLayoutPadrao) return modelo;
  return { ...modelo, ...pegar(layout, [...CAMPOS_IMAGEM_FUNDO, ...CAMPOS_LAYOUT_PADRAO]) };
}

// Modelo ainda não salvo: segue o layout padrão se a edição tiver um.
const modeloPadraoDaEdicao = (tipo, deCategoria, layouts) => ({
  ...modeloPadrao(tipo, deCategoria),
  usarLayoutPadrao: Boolean(layouts?.[orientacaoDe(tipo)]),
});

// Layout para a tela: o salvo, ou os valores de fábrica (salvo: false).
function projetarLayouts(layouts) {
  return Object.fromEntries(
    ORIENTACOES.map((orientacao) => {
      const linha = layouts[orientacao];
      return [orientacao, { orientacao, ...(linha ? pegar(linha, [...CAMPOS_IMAGEM_FUNDO, ...CAMPOS_LAYOUT_PADRAO]) : layoutBase(orientacao)), salvo: Boolean(linha) }];
    })
  );
}

// Nos tipos liberados por um marco da edição, liberadoEm é o do marco.
function comLiberacaoDaEdicao(modelo, edicao) {
  return liberadoComResultado(modelo.tipo) ? { ...modelo, liberadoEm: marcoLiberacao(edicao, modelo.tipo) } : modelo;
}

// ---------------------------------------------------------------------------
// Código de validação: 12 caracteres de um alfabeto de 32 sem os ambíguos
// (0/O, 1/I), exibido em grupos de 4. 256 é múltiplo de 32, então sem viés.
// ---------------------------------------------------------------------------

const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function gerarCodigo() {
  return Array.from(crypto.randomBytes(12), (byte) => ALFABETO[byte % ALFABETO.length]).join("");
}

function formatarCodigo(codigo) {
  return codigo.match(/.{1,4}/g).join("-");
}

function normalizarCodigo(entrada) {
  return String(entrada || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function urlValidacao(codigo) {
  return `${env.frontendUrl}/validar-certificado/${codigo}`;
}

async function gerarCodigosUnicos(db, quantidade) {
  const codigos = new Set();
  while (codigos.size < quantidade) {
    const faltam = quantidade - codigos.size;
    const candidatos = Array.from({ length: faltam }, gerarCodigo).filter((c) => !codigos.has(c));
    const emUso = await db.certificado.findMany({ where: { codigo: { in: candidatos } }, select: { codigo: true } });
    const ocupados = new Set(emUso.map((c) => c.codigo));
    candidatos.filter((c) => !ocupados.has(c)).forEach((c) => codigos.add(c));
  }
  return [...codigos];
}

// ---------------------------------------------------------------------------
// Imagem de fundo
// ---------------------------------------------------------------------------

const PASTA_FUNDOS = "certificados-fundos";
// A4 a 300 dpi no lado maior — acima disso não melhora a impressão.
const DIMENSAO_MAX_FUNDO = 3508;

// Normaliza qualquer PNG/JPEG enviado pra JPEG (sem transparência, fundo
// branco), girado pelo EXIF e limitado a 3508 px.
async function normalizarFundo(buffer) {
  try {
    const { data, info } = await sharp(buffer)
      .rotate()
      .resize({ width: DIMENSAO_MAX_FUNDO, height: DIMENSAO_MAX_FUNDO, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 88, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    return { buffer: data, largura: info.width, altura: info.height };
  } catch {
    throw new ErroHttp(400, "Não foi possível ler a imagem de fundo. Envie um arquivo PNG ou JPG válido.");
  }
}

// Cache pequeno em memória: o mesmo fundo é usado em centenas de PDFs.
const CACHE_FUNDOS_MAX = 6;
const cacheFundos = new Map();

async function carregarFundo(url) {
  if (!url) return null;
  if (cacheFundos.has(url)) {
    const buffer = cacheFundos.get(url);
    cacheFundos.delete(url);
    cacheFundos.set(url, buffer);
    return buffer;
  }
  const buffer = await storageService.lerArquivoPublico(url);
  cacheFundos.set(url, buffer);
  if (cacheFundos.size > CACHE_FUNDOS_MAX) cacheFundos.delete(cacheFundos.keys().next().value);
  return buffer;
}

// Vários tipos podem apontar pro mesmo arquivo ("Copiar layout").
async function removerFundoSeSemUso(url) {
  if (!url) return;
  const [emModelos, emLayouts] = await Promise.all([
    prisma.modeloCertificado.count({ where: { OR: [{ imagemFundo: url }, { imagemFundoVerso: url }] } }),
    prisma.layoutCertificado.count({ where: { imagemFundo: url } }),
  ]);
  if (emModelos + emLayouts > 0) return;
  cacheFundos.delete(url);
  await storageService.removerImagemPublica(url).catch((erro) => {
    console.error("[certificados] Falha ao remover fundo antigo:", erro.message);
  });
}

// ---------------------------------------------------------------------------
// Leitura
// ---------------------------------------------------------------------------

async function buscarEdicao(edicaoId, db = prisma) {
  const edicao = await db.edicao.findUnique({ where: { id: edicaoId }, select: CAMPOS_EDICAO });
  if (!edicao) throw new ErroHttp(404, "Edição não encontrada.");
  return edicao;
}

function exigirTipo(tipo) {
  if (!TIPOS.includes(tipo)) throw new ErroHttp(404, "Tipo de certificado não encontrado.");
}

function categoriasDaEdicao(edicaoId, db = prisma) {
  return db.categoriaCertificado.findMany({
    where: { edicaoId },
    select: { id: true, nome: true },
    orderBy: [{ ordem: "asc" }, { nome: "asc" }],
  });
}

// Slot (tipo ou "EQUIPE_EVENTO:<categoria>") → { tipo, categoriaId, categoria }.
// 404 se o tipo não existe ou a categoria não é desta edição.
async function resolverSlot(edicaoId, slot, db = prisma) {
  const { tipo, categoriaId } = separarSlot(slot);
  exigirTipo(tipo);
  if (!categoriaId) return { tipo, categoriaId: null, categoria: null };
  const categoria =
    tipo === "EQUIPE_EVENTO"
      ? await db.categoriaCertificado.findFirst({ where: { id: categoriaId, edicaoId }, select: { id: true, nome: true } })
      : null;
  if (!categoria) throw new ErroHttp(404, "Categoria de certificado não encontrada.");
  return { tipo, categoriaId, categoria };
}

const chaveModelo = (categoriaId) => categoriaId || "";

// Um modelo por slot: os tipos fixos e uma entrada por categoria extra.
async function modelosDaEdicao(edicaoId, db = prisma, categorias = null, layouts = null) {
  const [salvos, listaCategorias, layoutsDaEdicao] = await Promise.all([
    db.modeloCertificado.findMany({ where: { edicaoId } }),
    categorias ?? categoriasDaEdicao(edicaoId, db),
    layouts ?? layoutsDe(edicaoId, db),
  ]);
  const porSlot = new Map(salvos.map((m) => [slotDe(m.tipo, m.categoriaId), m]));
  return Object.fromEntries([
    ...TIPOS.map((tipo) => [tipo, porSlot.get(tipo) || modeloPadraoDaEdicao(tipo, false, layoutsDaEdicao)]),
    ...listaCategorias.map((c) => {
      const slot = slotDe("EQUIPE_EVENTO", c.id);
      return [slot, porSlot.get(slot) || modeloPadraoDaEdicao("EQUIPE_EVENTO", true, layoutsDaEdicao)];
    }),
  ]);
}

// slot: o tipo ou "EQUIPE_EVENTO:<categoriaId>". Com resolver (padrão), já com
// o layout padrão da edição aplicado — o que vai para o PDF; sem ele, o
// modelo como está salvo (o que o formulário edita).
async function modeloDoTipo(edicaoId, slot, db = prisma, resolver = true) {
  const { tipo, categoriaId } = separarSlot(slot);
  const [salvo, layouts] = await Promise.all([
    db.modeloCertificado.findUnique({
      where: { edicaoId_tipo_categoriaChave: { edicaoId, tipo, categoriaChave: chaveModelo(categoriaId) } },
    }),
    layoutsDe(edicaoId, db),
  ]);
  const modelo = salvo || modeloPadraoDaEdicao(tipo, Boolean(categoriaId), layouts);
  return resolver ? comLayoutPadrao(modelo, layouts) : modelo;
}

function cargaHorariaDe(modelo, dados) {
  return modelo?.cargaHoraria ?? dados?.cargaHoraria ?? null;
}

// O que identifica o certificado além do nome (atividade ou trabalho).
function referenciaDe(certificado) {
  const dados = certificado.dados || {};
  if (["APRESENTACAO_TRABALHO", "CARTA_ACEITE"].includes(certificado.tipo)) return dados.titulo || "";
  if (certificado.tipo === "PRESENCA_ATIVIDADE") return dados.atividade || "";
  if (certificado.tipo === "ATUACAO_ATIVIDADE") {
    return [dados.funcao, dados.atividade].filter(Boolean).join(" — ");
  }
  if (certificado.tipo === "EQUIPE_EVENTO") return dados.funcao || "";
  return "";
}

// Valores de exemplo da prévia (admin), com os dados reais da edição.
function valoresExemplo(edicao, tipo, modelo, funcaoExemplo = null) {
  return {
    ...dadosEdicao(edicao),
    nome: "Maria da Silva Santos",
    documento: "123.456.789-00",
    cargaHoraria: String(modelo.cargaHoraria ?? (tipo === "PARTICIPACAO_EVENTO" ? edicao.cargaHorariaTotal ?? 20 : 4)),
    dataEmissao: formatarDataLongaBrasilia(new Date()),
    codigo: "ABCD-EFGH-JKMN",
    atividade: "Oficina de narrativas decoloniais",
    tipoAtividade: "Oficina",
    dataAtividade: "em 11 de novembro de 2026",
    titulo: "Título de exemplo do trabalho apresentado",
    autores: "Maria da Silva Santos, João Pereira e Ana Lima",
    modalidade: "Conversatórios",
    area: "Educação e relações étnico-raciais",
    trabalhosAvaliados: "5",
    areas: "Educação e relações étnico-raciais",
    funcoes: "Credenciamento e Apoio às atividades",
    funcao: funcaoExemplo || (tipo === "EQUIPE_EVENTO" ? "Comissão Organizadora" : "Mediadora"),
    dataResultado: formatarDataLongaBrasilia(
      (liberadoComResultado(tipo) ? marcoLiberacao(edicao, tipo) : edicao.resultadoDivulgadoEm) || new Date()
    ),
  };
}

// Simulação da prévia (admin): os marcadores que variam de certificado para
// certificado e vêm de uma lista fechada da edição (atividade, modalidade,
// área, função) — o gestor escolhe um valor real e vê como o texto fica com
// ele. Cada grupo troca juntos os marcadores que andam juntos (a atividade
// leva o tipo e a data).
const MARCADORES_GRUPO = {
  atividade: ["atividade", "tipoAtividade", "dataAtividade"],
  atividadeComInscricao: ["atividade", "tipoAtividade", "dataAtividade"],
  atividadeApresentacao: ["atividade"],
  modalidade: ["modalidade"],
  area: ["area"],
  funcaoAtuacao: ["funcao"],
  funcaoEquipe: ["funcao"],
};
const GRUPOS_SIMULACAO = {
  // Presença só sai de atividade com inscrição (sem ela não há lista de
  // inscritos nem presença); a atuação vale para qualquer atividade.
  PRESENCA_ATIVIDADE: ["atividadeComInscricao"],
  APRESENTACAO_TRABALHO: ["modalidade", "area", "atividadeApresentacao"],
  ATUACAO_ATIVIDADE: ["funcaoAtuacao", "atividade"],
  EQUIPE_EVENTO: ["funcaoEquipe"],
  CARTA_ACEITE: ["modalidade", "area"],
};

function opcoesDeTexto(valores, chave) {
  return [...new Set(valores.map((v) => (v || "").trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "pt-BR"))
    .map((valor) => ({ rotulo: valor, valores: { [chave]: valor } }));
}

async function simulacoesDaEdicao(edicaoId, tipos) {
  const usados = new Set(tipos.flatMap((tipo) => GRUPOS_SIMULACAO[tipo] || []));
  if (usados.size === 0) return {};
  const [atividades, modalidades, pessoas, equipe] = await Promise.all([
    prisma.atividade.findMany({
      where: { edicaoId },
      select: { ...INCLUDE_ATIVIDADE.select, exigeInscricao: true, _count: { select: { trabalhosApresentados: true } } },
      orderBy: [{ inicioAtividade: "asc" }, { nome: "asc" }],
    }),
    prisma.modalidadeSubmissao.findMany({
      where: { edicaoId },
      select: { nome: true, areas: { select: { titulo: true } } },
    }),
    prisma.atividadePessoa.findMany({
      where: { atividade: { edicaoId } },
      select: { tipoParticipacao: { select: { nome: true } } },
    }),
    prisma.membroEquipe.findMany({ where: { edicaoId }, select: { funcao: true } }),
  ]);

  const opcaoAtividade = (a) => {
    const valores = dadosAtividade(a);
    return {
      rotulo: [valores.tipoAtividade, a.nome].filter(Boolean).join(" — "),
      valores,
    };
  };
  const definicoes = {
    atividade: () => ({
      rotulo: "Atividade",
      opcoes: atividades.map(opcaoAtividade),
    }),
    atividadeComInscricao: () => ({
      rotulo: "Atividade com inscrição",
      opcoes: atividades.filter((a) => a.exigeInscricao).map(opcaoAtividade),
    }),
    atividadeApresentacao: () => ({
      rotulo: "Atividade de apresentação",
      opcoes: atividades
        .filter((a) => a._count.trabalhosApresentados > 0)
        .map((a) => ({ rotulo: a.nome, valores: { atividade: a.nome } })),
    }),
    modalidade: () => ({
      rotulo: "Modalidade",
      opcoes: opcoesDeTexto(modalidades.map((m) => m.nome), "modalidade"),
    }),
    area: () => ({
      rotulo: "Área temática",
      opcoes: opcoesDeTexto(modalidades.flatMap((m) => m.areas.map((a) => a.titulo)), "area"),
    }),
    funcaoAtuacao: () => ({
      rotulo: "Função",
      opcoes: opcoesDeTexto(pessoas.map((p) => p.tipoParticipacao?.nome), "funcao"),
    }),
    funcaoEquipe: () => ({
      rotulo: "Função",
      opcoes: opcoesDeTexto(equipe.map((m) => m.funcao), "funcao"),
    }),
  };
  const montados = Object.fromEntries(
    [...usados].map((chave) => [chave, { chave, marcadores: MARCADORES_GRUPO[chave], ...definicoes[chave]() }])
  );
  return Object.fromEntries(
    tipos.map((tipo) => [
      tipo,
      (GRUPOS_SIMULACAO[tipo] || []).map((chave) => montados[chave]).filter((grupo) => grupo.opcoes.length > 0),
    ])
  );
}

// Na prévia em PDF, só os marcadores simuláveis do tipo podem ser trocados.
function valoresSimulados(tipo, simulacao) {
  if (!simulacao) return {};
  const permitidos = new Set((GRUPOS_SIMULACAO[tipo] || []).flatMap((chave) => MARCADORES_GRUPO[chave]));
  return Object.fromEntries(Object.entries(simulacao).filter(([chave]) => permitidos.has(chave)));
}

function valoresDoCertificado(certificado, modelo) {
  const carga = cargaHorariaDe(modelo, certificado.dados);
  return {
    ...certificado.dados,
    cargaHoraria: carga == null ? "" : String(carga),
    codigo: formatarCodigo(certificado.codigo),
    dataEmissao: formatarDataLongaBrasilia(certificado.emitidoEm),
  };
}

// Para onde vai o certificado por e-mail: a conta ligada, senão o e-mail
// solto da autoria / convidado / membro da equipe.
const SELECT_DESTINO = {
  usuario: { select: { email: true, ativo: true, anonimizadoEm: true } },
  submissaoAutor: { select: { email: true } },
  atividadePessoa: { select: { email: true } },
  membroEquipe: { select: { email: true } },
};

function emailDestino(certificado) {
  if (certificado.usuario) return contaValida(certificado.usuario) ? certificado.usuario.email : null;
  return (
    certificado.submissaoAutor?.email || certificado.atividadePessoa?.email || certificado.membroEquipe?.email || null
  );
}

function situacaoEmail(certificado) {
  if (certificado.emailEnviadoEm) return "ENVIADO";
  if (certificado.emailErro) return "ERRO";
  if (certificado.emailSolicitadoEm) return "PENDENTE";
  return "NAO_ENVIADO";
}

async function listar(edicaoId) {
  const edicao = await buscarEdicao(edicaoId);
  const [categorias, layouts] = await Promise.all([categoriasDaEdicao(edicaoId), layoutsDe(edicaoId)]);
  // Tipos fixos da tela + uma entrada por categoria extra da equipe.
  const slots = [...TIPOS_TELA_CERTIFICADOS, ...categorias.map((c) => slotDe("EQUIPE_EVENTO", c.id))];
  const nomeDaCategoria = new Map(categorias.map((c) => [c.id, c.nome]));
  const [modelos, certificados, elegiveisPorSlot, simulacoes, atividadesVerso, atividades, equipe, convidados] = await Promise.all([
    modelosDaEdicao(edicaoId, prisma, categorias, layouts),
    prisma.certificado.findMany({
      where: { edicaoId, tipo: { in: TIPOS_TELA_CERTIFICADOS } },
      select: {
        id: true,
        tipo: true,
        categoriaId: true,
        chave: true,
        codigo: true,
        origem: true,
        dados: true,
        revogadoEm: true,
        motivoRevogacao: true,
        emitidoEm: true,
        emailSolicitadoEm: true,
        emailEnviadoEm: true,
        emailErro: true,
        ...SELECT_DESTINO,
      },
      orderBy: { emitidoEm: "desc" },
    }),
    Promise.all(slots.map((slot) => listarElegiveis(prisma, edicao, slot))),
    simulacoesDaEdicao(edicaoId, TIPOS_TELA_CERTIFICADOS),
    atividadesExemplo(edicaoId),
    // Pra inclusão manual de presença.
    prisma.atividade.findMany({ where: { edicaoId }, select: { id: true, nome: true }, orderBy: { nome: "asc" } }),
    listarEquipe(edicaoId),
    listarConvidados(edicaoId),
  ]);

  // Nas categorias o tipo base é EQUIPE_EVENTO; a tela as trata como mais um
  // tipo, identificado pelo slot.
  const slotDoCertificado = (c) => slotDe(c.tipo, c.categoriaId);
  const chavesElegiveis = Object.fromEntries(
    slots.map((slot, i) => [slot, new Set(elegiveisPorSlot[i].map((item) => item.chave))])
  );

  const resumo = Object.fromEntries(
    slots.map((slot) => {
      const doTipo = certificados.filter((c) => slotDoCertificado(c) === slot);
      const chavesEmitidas = new Set(doTipo.map((c) => c.chave));
      const ativos = doTipo.filter((c) => !c.revogadoEm);
      return [
        slot,
        {
          elegiveis: chavesElegiveis[slot].size,
          novos: [...chavesElegiveis[slot]].filter((chave) => !chavesEmitidas.has(chave)).length,
          emitidos: ativos.length,
          revogados: doTipo.length - ativos.length,
          foraDaRegra: ativos.filter((c) => c.origem === "REGRA" && !chavesElegiveis[slot].has(c.chave)).length,
        },
      ];
    })
  );

  const categoriaDoSlot = (slot) => nomeDaCategoria.get(separarSlot(slot).categoriaId) || null;

  return {
    edicao: { id: edicao.id, nome: edicao.nome },
    criterioPresenca: edicao.certificadoPresencaCriterio,
    minimoAvaliacoes: edicao.certificadoAvaliadorMinimo,
    tipos: slots.map((slot) => {
      const nomeCategoria = categoriaDoSlot(slot);
      return { tipo: slot, rotulo: nomeCategoria || ROTULOS_TIPO[slot], categoria: Boolean(nomeCategoria) };
    }),
    categorias,
    layouts: projetarLayouts(layouts),
    // Texto e valores de exemplo para a prévia do layout padrão de cada orientação.
    exemplosLayout: Object.fromEntries(
      ORIENTACOES.map((orientacao) => {
        const referencia = TIPO_REFERENCIA_ORIENTACAO[orientacao];
        return [
          orientacao,
          { texto: TEXTOS_PADRAO[referencia], valores: valoresExemplo(edicao, referencia, modeloPadrao(referencia)) },
        ];
      })
    ),
    atividades,
    modelos: Object.fromEntries(slots.map((slot) => [slot, projetarModelo(modelos[slot])])),
    marcadores: {
      ...MARCADORES_POR_TIPO,
      ...Object.fromEntries(categorias.map((c) => [slotDe("EQUIPE_EVENTO", c.id), MARCADORES_POR_TIPO.EQUIPE_EVENTO])),
    },
    exemplos: Object.fromEntries(
      slots.map((slot) => [slot, valoresExemplo(edicao, separarSlot(slot).tipo, modelos[slot], categoriaDoSlot(slot))])
    ),
    simulacoes: {
      ...simulacoes,
      ...Object.fromEntries(categorias.map((c) => [slotDe("EQUIPE_EVENTO", c.id), simulacoes.EQUIPE_EVENTO])),
    },
    // Prévia do verso do certificado de participação.
    atividadesExemploVerso: atividadesVerso,
    resumo,
    equipe,
    convidados,
    envioEmail: {
      enviando: enviosEmAndamento.has(edicaoId),
      pendentes: certificados.filter((c) => situacaoEmail(c) === "PENDENTE" && !c.revogadoEm).length,
      comErro: certificados.filter((c) => situacaoEmail(c) === "ERRO" && !c.revogadoEm).length,
    },
    certificados: certificados.map((c) => {
      const slot = slotDoCertificado(c);
      return {
        id: c.id,
        tipo: slot,
        codigo: formatarCodigo(c.codigo),
        nome: c.dados?.nome || "",
        email: emailDestino(c),
        situacaoEmail: situacaoEmail(c),
        emailEnviadoEm: c.emailEnviadoEm,
        emailErro: c.emailErro,
        referencia: referenciaDe(c),
        cargaHoraria: cargaHorariaDe(modelos[slot], c.dados),
        origem: c.origem,
        revogadoEm: c.revogadoEm,
        motivoRevogacao: c.motivoRevogacao,
        emitidoEm: c.emitidoEm,
        liberado: Boolean(modelos[slot]?.liberadoEm),
        foraDaRegra: c.origem === "REGRA" && !c.revogadoEm && !chavesElegiveis[slot]?.has(c.chave),
      };
    }),
  };
}

// ---------------------------------------------------------------------------
// Modelo
// ---------------------------------------------------------------------------

function validarTexto(tipo, texto) {
  const desconhecidos = marcadoresDesconhecidos(tipo, texto);
  if (desconhecidos.length > 0) {
    const lista = desconhecidos.map((m) => `{{${m}}}`).join(", ");
    throw new ErroHttp(
      400,
      desconhecidos.length === 1
        ? `O campo ${lista} não existe para este tipo de certificado.`
        : `Os campos ${lista} não existem para este tipo de certificado.`
    );
  }
  const sanitizado = sanitizarTextoCertificado(texto);
  if (!sanitizado) throw new ErroHttp(400, "Escreva o texto do certificado.");
  return sanitizado;
}

// Imagem de fundo da frente de um modelo ou do layout padrão. valor:
// undefined = mantém; null = remove; data URI = arquivo novo (sobe pro
// bucket); URL = reaproveita o fundo de outro modelo/layout da edição
// ("Copiar layout"). arquivoNovo é o que subiu agora, para desfazer se o
// salvamento falhar.
async function resolverImagemFundo(edicaoId, valor, atual) {
  let imagem = {
    imagemFundo: atual?.imagemFundo ?? null,
    larguraFundo: atual?.larguraFundo ?? null,
    alturaFundo: atual?.alturaFundo ?? null,
  };
  let arquivoNovo = null;

  if (valor === null) {
    imagem = { imagemFundo: null, larguraFundo: null, alturaFundo: null };
  } else if (typeof valor === "string" && valor.startsWith("data:")) {
    const { buffer } = storageService.decodificarDataUri(valor);
    const normalizado = await normalizarFundo(buffer);
    arquivoNovo = await storageService.salvarBufferPublico(normalizado.buffer, "image/jpeg", "jpg", PASTA_FUNDOS);
    imagem = { imagemFundo: arquivoNovo, larguraFundo: normalizado.largura, alturaFundo: normalizado.altura };
  } else if (typeof valor === "string" && valor !== atual?.imagemFundo) {
    const selecao = { imagemFundo: true, larguraFundo: true, alturaFundo: true };
    const origem =
      (await prisma.modeloCertificado.findFirst({ where: { edicaoId, imagemFundo: valor }, select: selecao })) ||
      (await prisma.layoutCertificado.findFirst({ where: { edicaoId, imagemFundo: valor }, select: selecao }));
    if (!origem) throw new ErroHttp(400, "Imagem de fundo inválida. Envie o arquivo novamente.");
    imagem = origem;
  }
  return { imagem, arquivoNovo };
}

async function salvarModelo(edicaoId, slot, corpo) {
  await buscarEdicao(edicaoId);
  const { tipo, categoriaId } = await resolverSlot(edicaoId, slot);
  const categoriaChave = chaveModelo(categoriaId);
  const texto = validarTexto(tipo, corpo.texto);
  const atual = await prisma.modeloCertificado.findUnique({
    where: { edicaoId_tipo_categoriaChave: { edicaoId, tipo, categoriaChave } },
  });

  const { imagem, arquivoNovo } = await resolverImagemFundo(edicaoId, corpo.imagemFundo, atual);

  // Fundo do verso: mesmas regras do fundo da frente (null remove, data URI
  // é arquivo novo, URL só se já for um fundo desta edição).
  let imagemVerso = { imagemFundoVerso: atual?.imagemFundoVerso ?? null };
  let arquivoNovoVerso = null;
  if (tipo !== TIPO_COM_VERSO || corpo.imagemFundoVerso === null) {
    imagemVerso = { imagemFundoVerso: null };
  } else if (typeof corpo.imagemFundoVerso === "string" && corpo.imagemFundoVerso.startsWith("data:")) {
    const { buffer } = storageService.decodificarDataUri(corpo.imagemFundoVerso);
    const normalizado = await normalizarFundo(buffer);
    try {
      arquivoNovoVerso = await storageService.salvarBufferPublico(normalizado.buffer, "image/jpeg", "jpg", PASTA_FUNDOS);
    } catch (erro) {
      if (arquivoNovo) await storageService.removerImagemPublica(arquivoNovo).catch(() => {});
      throw erro;
    }
    imagemVerso = { imagemFundoVerso: arquivoNovoVerso };
  } else if (typeof corpo.imagemFundoVerso === "string" && corpo.imagemFundoVerso !== atual?.imagemFundoVerso) {
    const origem = (await prisma.modeloCertificado.findFirst({
      where: { edicaoId, OR: [{ imagemFundo: corpo.imagemFundoVerso }, { imagemFundoVerso: corpo.imagemFundoVerso }] },
      select: { id: true },
    })) || (await prisma.layoutCertificado.findFirst({ where: { edicaoId, imagemFundo: corpo.imagemFundoVerso }, select: { id: true } }));
    if (!origem) throw new ErroHttp(400, "Imagem de fundo do verso inválida. Envie o arquivo novamente.");
    imagemVerso = { imagemFundoVerso: corpo.imagemFundoVerso };
  }

  const dados = { texto, ...imagem, ...imagemVerso };
  if (corpo.usarLayoutPadrao !== undefined) {
    if (corpo.usarLayoutPadrao && !(await layoutsDe(edicaoId))[orientacaoDe(tipo)]) {
      if (arquivoNovo) await storageService.removerImagemPublica(arquivoNovo).catch(() => {});
      throw new ErroHttp(409, "Salve o layout padrão da edição antes de usá-lo nos modelos.");
    }
    dados.usarLayoutPadrao = Boolean(corpo.usarLayoutPadrao);
  }
  for (const campo of CAMPOS_LAYOUT) {
    if (corpo[campo] !== undefined) dados[campo] = corpo[campo];
  }
  if (tipo === TIPO_COM_VERSO) {
    for (const campo of CAMPOS_VERSO) {
      if (corpo[campo] !== undefined) dados[campo] = corpo[campo];
    }
    if (dados.tituloVerso !== undefined) dados.tituloVerso = dados.tituloVerso?.trim() || null;
  } else {
    dados.versoAtividades = false;
  }

  let modelo;
  try {
    modelo = await prisma.modeloCertificado.upsert({
      where: { edicaoId_tipo_categoriaChave: { edicaoId, tipo, categoriaChave } },
      create: { ...modeloSemMeta(modeloPadrao(tipo)), ...dados, edicaoId, tipo, categoriaId, categoriaChave },
      update: dados,
    });
  } catch (erro) {
    if (arquivoNovo) await storageService.removerImagemPublica(arquivoNovo).catch(() => {});
    if (arquivoNovoVerso) await storageService.removerImagemPublica(arquivoNovoVerso).catch(() => {});
    throw erro;
  }

  if (atual?.imagemFundo && atual.imagemFundo !== modelo.imagemFundo) {
    await removerFundoSeSemUso(atual.imagemFundo);
  }
  if (atual?.imagemFundoVerso && atual.imagemFundoVerso !== modelo.imagemFundoVerso) {
    await removerFundoSeSemUso(atual.imagemFundoVerso);
  }
  return projetarModelo(modelo);
}

// Atividades reais da edição (as que exigem inscrição) para a prévia do verso.
async function atividadesExemplo(edicaoId) {
  const atividades = await prisma.atividade.findMany({
    where: { edicaoId, exigeInscricao: true },
    select: INCLUDE_ATIVIDADE.select,
    orderBy: [{ inicioAtividade: "asc" }, { nome: "asc" }],
    take: MAX_ATIVIDADES_EXEMPLO,
  });
  if (atividades.length > 0) {
    return atividades.map((a) => ({ ...dadosAtividade(a), cargaHoraria: a.cargaHoraria ?? null }));
  }
  return [
    { atividade: "Oficina de narrativas decoloniais", tipoAtividade: "Oficina", dataAtividade: "em 11 de novembro de 2026", cargaHoraria: 4 },
    { atividade: "Mesa-redonda: educação antirracista na escola pública", tipoAtividade: "Mesa-redonda", dataAtividade: "em 12 de novembro de 2026", cargaHoraria: 3 },
    { atividade: "Roda de conversa sobre interculturalidade", tipoAtividade: "Roda de conversa", dataAtividade: "em 12 de novembro de 2026", cargaHoraria: 2 },
  ];
}

// O que desenhar no verso; null = sem verso (desligado, outro tipo ou
// ninguém com atividade). criterio = "Quem recebe" com que a lista foi
// montada, para o título padrão.
async function versoDoCertificado(tipo, modelo, valores, atividades, criterio) {
  if (tipo !== TIPO_COM_VERSO || !modelo.versoAtividades || !atividades?.length) return null;
  return {
    titulo: modelo.tituloVerso?.trim() || tituloVersoPadrao(criterio),
    subtitulo: [valores.nome, valores.edicao].filter(Boolean).join(" — "),
    atividades,
    imagemFundo: await carregarFundo(modelo.imagemFundoVerso),
    margemHorizontal: modelo.margemVersoHorizontal,
    margemVertical: modelo.margemVersoVertical,
    corTexto: modelo.corTexto,
    corDestaque: modelo.corDestaqueVerso,
  };
}

function modeloSemMeta(modelo) {
  const { id, tipo, categoriaId, categoriaChave, liberadoEm, updatedAt, ...resto } = modelo;
  return resto;
}

// PDF de exemplo com o modelo ainda não salvo (o que está no formulário).
// Fundo da prévia: o arquivo ainda não salvo do formulário (data URI), um já
// salvo (URL) ou, sem nada novo, o atual.
async function fundoDaPrevia(valor, atual) {
  if (typeof valor === "string" && valor.startsWith("data:")) {
    return (await normalizarFundo(storageService.decodificarDataUri(valor).buffer)).buffer;
  }
  if (typeof valor === "string" && storageService.ehUrlPublica(valor)) return carregarFundo(valor);
  if (valor === undefined && atual) return carregarFundo(atual);
  return null;
}

async function previa(edicaoId, slot, corpo, simulacao = null, quantidadeAtividadesVerso = null) {
  const edicao = await buscarEdicao(edicaoId);
  const { tipo, categoria } = await resolverSlot(edicaoId, slot);
  const [atual, layouts] = await Promise.all([modeloDoTipo(edicaoId, slot, prisma, false), layoutsDe(edicaoId)]);

  // Com o layout padrão ligado, o fundo é o dele; senão, o do formulário.
  const modeloFormulario = { ...atual, ...corpo, texto: sanitizarTextoCertificado(corpo.texto) };
  const modelo = comLayoutPadrao(modeloFormulario, layouts);
  const usaPadrao = modelo !== modeloFormulario;
  const imagemFundo = usaPadrao
    ? await carregarFundo(modelo.imagemFundo)
    : await fundoDaPrevia(corpo.imagemFundo, atual.imagemFundo);

  const valores = { ...valoresExemplo(edicao, tipo, modelo, categoria?.nome), ...valoresSimulados(tipo, simulacao) };
  if (corpo.imagemFundoVerso === undefined) modelo.imagemFundoVerso = atual.imagemFundoVerso;
  else if (typeof corpo.imagemFundoVerso === "string" && corpo.imagemFundoVerso.startsWith("data:")) {
    // Fundo do verso ainda não salvo: normalizado e usado direto, sem subir.
    const { buffer } = await normalizarFundo(storageService.decodificarDataUri(corpo.imagemFundoVerso).buffer);
    modelo.imagemFundoVerso = null;
    modelo.bufferFundoVerso = buffer;
  }
  let verso = null;
  if (tipo === TIPO_COM_VERSO && modelo.versoAtividades) {
    const exemplos = await atividadesExemplo(edicaoId);
    const quantidade = quantidadeAtividadesVerso || Math.min(4, exemplos.length);
    const lista = Array.from({ length: quantidade }, (_, i) => exemplos[i % exemplos.length]);
    verso = await versoDoCertificado(tipo, modelo, valores, lista, edicao.certificadoPresencaCriterio);
    if (verso && modelo.bufferFundoVerso) verso.imagemFundo = modelo.bufferFundoVerso;
  }
  return gerarPdfCertificado({
    modelo,
    valores,
    codigo: valores.codigo,
    urlValidacao: urlValidacao("ABCDEFGHJKMN"),
    imagemFundo,
    titulo: `Prévia — ${categoria?.nome || ROTULOS_TIPO[tipo]}`,
    pagina: paginaCertificado(tipo),
    verso,
  });
}

function exigirOrientacao(orientacao) {
  if (!ORIENTACOES.includes(orientacao)) throw new ErroHttp(404, "Orientação de certificado não encontrada.");
}

// Layout padrão da edição para a orientação (fundo, área do texto, tipografia
// e QR). Vale para os modelos com usarLayoutPadrao; os próprios deles ficam
// guardados.
async function salvarLayout(edicaoId, orientacao, corpo) {
  exigirOrientacao(orientacao);
  await buscarEdicao(edicaoId);
  const atual = await prisma.layoutCertificado.findUnique({
    where: { edicaoId_orientacao: { edicaoId, orientacao } },
  });
  const { imagem, arquivoNovo } = await resolverImagemFundo(edicaoId, corpo.imagemFundo, atual);

  const dados = { ...imagem };
  for (const campo of CAMPOS_LAYOUT_PADRAO) {
    if (corpo[campo] !== undefined) dados[campo] = corpo[campo];
  }

  let layout;
  try {
    layout = await prisma.layoutCertificado.upsert({
      where: { edicaoId_orientacao: { edicaoId, orientacao } },
      create: { ...layoutBase(orientacao), ...dados, edicaoId, orientacao },
      update: dados,
    });
  } catch (erro) {
    if (arquivoNovo) await storageService.removerImagemPublica(arquivoNovo).catch(() => {});
    throw erro;
  }
  if (atual?.imagemFundo && atual.imagemFundo !== layout.imagemFundo) await removerFundoSeSemUso(atual.imagemFundo);
  return projetarLayouts({ ...(await layoutsDe(edicaoId)) })[orientacao];
}

// PDF de exemplo do layout (ainda não salvo) com o texto padrão de um tipo da
// orientação.
async function previaLayout(edicaoId, orientacao, corpo) {
  exigirOrientacao(orientacao);
  const edicao = await buscarEdicao(edicaoId);
  const tipo = TIPO_REFERENCIA_ORIENTACAO[orientacao];
  const atual = (await layoutsDe(edicaoId))[orientacao];
  const imagemFundo = await fundoDaPrevia(corpo.imagemFundo, atual?.imagemFundo);
  const modelo = { ...modeloPadrao(tipo), ...pegar(corpo, CAMPOS_LAYOUT_PADRAO.filter((c) => corpo[c] !== undefined)) };
  const valores = valoresExemplo(edicao, tipo, modelo);
  return gerarPdfCertificado({
    modelo,
    valores,
    codigo: valores.codigo,
    urlValidacao: urlValidacao("ABCDEFGHJKMN"),
    imagemFundo,
    titulo: `Prévia — layout padrão (A4 ${orientacao === "RETRATO" ? "retrato" : "paisagem"})`,
    pagina: paginaCertificado(tipo),
    verso: null,
  });
}

async function definirLiberacao(edicaoId, slot, liberado) {
  const { tipo, categoriaId } = await resolverSlot(edicaoId, slot);
  if (liberadoComResultado(tipo)) {
    throw new ErroHttp(
      409,
      tipo === "CARTA_ACEITE"
        ? "A carta de aceite é liberada automaticamente com a divulgação do resultado."
        : "A declaração de monitoria é liberada automaticamente com a divulgação do resultado da monitoria."
    );
  }
  await buscarEdicao(edicaoId);
  const modelo = await prisma.modeloCertificado.findUnique({
    where: { edicaoId_tipo_categoriaChave: { edicaoId, tipo, categoriaChave: chaveModelo(categoriaId) } },
  });
  if (!modelo) throw new ErroHttp(409, "Salve o modelo deste tipo antes de liberar os certificados.");
  const atualizado = await prisma.modeloCertificado.update({
    where: { id: modelo.id },
    data: { liberadoEm: liberado ? modelo.liberadoEm || new Date() : null },
  });
  return projetarModelo(atualizado);
}

// ---------------------------------------------------------------------------
// Emissão
// ---------------------------------------------------------------------------

// Cria os certificados de quem tem direito e ainda não tem, e atualiza o
// snapshot dos já emitidos (não revogados). Revogados continuam revogados;
// quem deixou de ter direito não é apagado — aparece como "fora da regra".
async function gerar(edicaoId, slot) {
  const edicao = await buscarEdicao(edicaoId);
  const { tipo, categoriaId } = await resolverSlot(edicaoId, slot);
  if (liberadoComResultado(tipo) && !marcoLiberacao(edicao, tipo)) {
    throw new ErroHttp(409, MARCO_PENDENTE[tipo]);
  }
  // Antes de listar quem tem direito, liga à conta as pessoas das atividades
  // que ainda não têm conta nem e-mail (senão não há como emitir para elas).
  const vinculo = tipo === "ATUACAO_ATIVIDADE" ? await vincularConvidadosPorNome(edicaoId) : null;
  const elegiveis = await listarElegiveis(prisma, edicao, slot);
  const resultado = await prisma.$transaction((tx) => aplicarElegiveis(tx, edicaoId, tipo, elegiveis), { timeout: 60000 });
  return vinculo ? { ...resultado, ...vinculo } : resultado;
}

const normalizarNome = (nome) =>
  String(nome || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// Liga à conta existente as pessoas das atividades da edição que não têm
// conta nem e-mail, pelo nome completo — sem acento, caixa ou pontuação — e só
// quando exatamente UMA conta ativa tem esse nome (homônimos ficam de fora, a
// organização liga à mão em "Convidados das atividades"). Exige nome com ao
// menos dois termos, para "Maria" não casar com ninguém. Grava também o
// e-mail da conta, como o vínculo manual.
async function vincularConvidadosPorNome(edicaoId) {
  const pessoas = await prisma.atividadePessoa.findMany({
    where: { atividade: { edicaoId }, usuarioId: null, email: null },
    select: { id: true, nome: true, contasRecusadas: true },
  });
  const candidatas = pessoas.filter((p) => normalizarNome(p.nome).split(" ").length >= 2);
  if (candidatas.length === 0) return { vinculados: [], ambiguos: [] };

  const nomes = new Set(candidatas.map((p) => normalizarNome(p.nome)));
  const contas = await prisma.usuario.findMany({
    where: { ativo: true, anonimizadoEm: null },
    select: { id: true, nome: true, email: true },
  });
  const porNome = new Map();
  for (const conta of contas) {
    const chave = normalizarNome(conta.nome);
    if (!nomes.has(chave)) continue;
    porNome.set(chave, [...(porNome.get(chave) || []), conta]);
  }

  const vinculados = [];
  const ambiguos = [];
  for (const pessoa of candidatas) {
    const achadas = (porNome.get(normalizarNome(pessoa.nome)) || []).filter((c) => !pessoa.contasRecusadas.includes(c.id));
    if (achadas.length === 1) {
      const [conta] = achadas;
      await prisma.atividadePessoa.update({
        where: { id: pessoa.id },
        data: { usuarioId: conta.id, email: conta.email.toLowerCase() },
      });
      vinculados.push({ nome: pessoa.nome, email: conta.email });
    } else if (achadas.length > 1) {
      ambiguos.push(pessoa.nome);
    }
  }
  return { vinculados, ambiguos };
}

async function aplicarElegiveis(tx, edicaoId, tipo, elegiveis) {
  const existentes = await tx.certificado.findMany({
    where: { edicaoId, tipo, chave: { in: elegiveis.map((item) => item.chave) } },
    select: { id: true, chave: true, revogadoEm: true, dados: true, usuarioId: true, categoriaId: true },
  });
  const porChave = new Map(existentes.map((c) => [c.chave, c]));

  const novos = [];
  let atualizados = 0;
  for (const item of elegiveis) {
    const atual = porChave.get(item.chave);
    if (!atual) {
      novos.push(item);
      continue;
    }
    if (atual.revogadoEm) continue;
    const mudou =
      JSON.stringify(atual.dados) !== JSON.stringify(item.dados) ||
      atual.usuarioId !== (item.usuarioId ?? null) ||
      atual.categoriaId !== (item.categoriaId ?? null);
    if (mudou) {
      await tx.certificado.update({
        where: { id: atual.id },
        data: { dados: item.dados, usuarioId: item.usuarioId ?? null, categoriaId: item.categoriaId ?? null },
      });
      atualizados += 1;
    }
  }

  if (novos.length > 0) {
    const codigos = await gerarCodigosUnicos(tx, novos.length);
    await tx.certificado.createMany({
      data: novos.map((item, i) => ({
        edicaoId,
        tipo,
        chave: item.chave,
        codigo: codigos[i],
        usuarioId: item.usuarioId ?? null,
        submissaoAutorId: item.submissaoAutorId ?? null,
        atividadePessoaId: item.atividadePessoaId ?? null,
        membroEquipeId: item.membroEquipeId ?? null,
        categoriaId: item.categoriaId ?? null,
        atividadeId: item.atividadeId ?? null,
        origem: "REGRA",
        dados: item.dados,
      })),
    });
  }
  return { criados: novos.length, atualizados };
}

// Documentos liberados por marco da edição em dia com a regra: as cartas de
// aceite depois da divulgação do resultado e de cada correção concluída, as
// declarações de monitoria depois da divulgação do resultado da monitoria e
// de cada mudança de situação — pra organização já ver os documentos sem
// clicar em Gerar. Em segundo plano e sem derrubar quem chamou; o download
// por quem recebe (pdfCartaAceite/pdfDeclaracaoMonitoria) também cria o que
// faltar.
function sincronizarComResultado(edicaoId, tipo, opcoes) {
  sincronizarComResultadoAgora(edicaoId, tipo, opcoes).catch((erro) => {
    console.error(`[certificados] Falha ao sincronizar ${tipo} da edição ${edicaoId}:`, erro.message);
  });
}

async function sincronizarComResultadoAgora(edicaoId, tipo, opcoes = {}) {
  const edicao = await buscarEdicao(edicaoId);
  if (!marcoLiberacao(edicao, tipo)) return;
  const elegiveis = await listarElegiveis(prisma, edicao, tipo, opcoes);
  await prisma.$transaction((tx) => aplicarElegiveis(tx, edicaoId, tipo, elegiveis), { timeout: 60000 });
}

const sincronizarCartasAceite = (edicaoId, opcoes) => sincronizarComResultado(edicaoId, "CARTA_ACEITE", opcoes);
const sincronizarDeclaracoesMonitoria = (edicaoId) => sincronizarComResultado(edicaoId, "DECLARACAO_MONITORIA");

async function incluirManual(edicaoId, { tipo, usuarioId, atividadeId }) {
  const edicao = await buscarEdicao(edicaoId);
  const usuario = await prisma.usuario.findUnique({
    where: { id: usuarioId },
    select: { id: true, nome: true, cpf: true, documentoEstrangeiro: true, pais: true, ativo: true, anonimizadoEm: true },
  });
  if (!contaValida(usuario)) throw new ErroHttp(404, "Usuário não encontrado.");

  let atividade = null;
  if (tipo === "PRESENCA_ATIVIDADE") {
    if (!atividadeId) throw new ErroHttp(400, "Escolha a atividade.");
    atividade = await prisma.atividade.findFirst({
      where: { id: atividadeId, edicaoId },
      select: {
        id: true,
        nome: true,
        cargaHoraria: true,
        inicioAtividade: true,
        fimAtividade: true,
        tipoAtividade: { select: { nome: true } },
      },
    });
    if (!atividade) throw new ErroHttp(404, "Atividade não encontrada nesta edição.");
  }

  const chave = tipo === "PRESENCA_ATIVIDADE" ? chavePresenca(usuario.id, atividade.id) : chaveUsuario(usuario.id);
  const existente = await prisma.certificado.findUnique({
    where: { edicaoId_tipo_chave: { edicaoId, tipo, chave } },
    select: { revogadoEm: true },
  });
  if (existente) {
    throw new ErroHttp(
      409,
      existente.revogadoEm
        ? "Essa pessoa já tem este certificado, revogado. Restaure-o na lista em vez de incluir de novo."
        : "Essa pessoa já tem este certificado."
    );
  }

  const item = await montarItemManual(prisma, edicao, tipo, usuario, atividade);
  const [codigo] = await gerarCodigosUnicos(prisma, 1);
  await prisma.certificado.create({
    data: {
      edicaoId,
      tipo,
      chave,
      codigo,
      usuarioId: usuario.id,
      atividadeId: atividade?.id ?? null,
      origem: "MANUAL",
      dados: item.dados,
    },
  });
}

// Condição do Prisma para uma lista de slots (tipo ou "EQUIPE_EVENTO:<categoria>").
function filtroSlots(slots) {
  return slots.map((slot) => {
    const { tipo, categoriaId } = separarSlot(slot);
    return { tipo, categoriaId };
  });
}

// Todos os slots da tela de Certificados da edição: tipos fixos + categorias.
async function slotsDaTela(edicaoId) {
  const categorias = await categoriasDaEdicao(edicaoId);
  return [...TIPOS_TELA_CERTIFICADOS, ...categorias.map((c) => slotDe("EQUIPE_EVENTO", c.id))];
}

// tipos: os que a tela que chamou pode mexer (Certificados não mexe nas
// cartas de aceite e vice-versa — permissões de seções diferentes).
async function buscarDaEdicao(edicaoId, id, tipos = TIPOS_TELA_CERTIFICADOS) {
  const certificado = await prisma.certificado.findFirst({ where: { id, edicaoId, tipo: { in: tipos } } });
  if (!certificado) throw new ErroHttp(404, "Certificado não encontrado.");
  return certificado;
}

async function revogar(edicaoId, id, motivo, tipos) {
  const certificado = await buscarDaEdicao(edicaoId, id, tipos);
  if (certificado.revogadoEm) throw new ErroHttp(409, "Este certificado já está revogado.");
  await prisma.certificado.update({
    where: { id },
    data: { revogadoEm: new Date(), motivoRevogacao: motivo || null },
  });
}

async function restaurar(edicaoId, id, tipos) {
  const certificado = await buscarDaEdicao(edicaoId, id, tipos);
  if (!certificado.revogadoEm) throw new ErroHttp(409, "Este certificado não está revogado.");
  await prisma.certificado.update({ where: { id }, data: { revogadoEm: null, motivoRevogacao: null } });
}

async function revogarEmLote(edicaoId, ids, motivo, tipos = TIPOS_TELA_CERTIFICADOS) {
  const { count } = await prisma.certificado.updateMany({
    where: { edicaoId, id: { in: ids }, tipo: { in: tipos }, revogadoEm: null },
    data: { revogadoEm: new Date(), motivoRevogacao: motivo || null },
  });
  return count;
}

// ---------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------

const PREFIXO_ARQUIVO = {
  CARTA_ACEITE: "carta-de-aceite",
  DECLARACAO_MONITORIA: "declaracao-de-monitoria",
};

async function montarPdf(certificado, modelo) {
  const valores = valoresDoCertificado(certificado, modelo);
  const buffer = await gerarPdfCertificado({
    modelo,
    valores,
    codigo: valores.codigo,
    urlValidacao: urlValidacao(certificado.codigo),
    imagemFundo: await carregarFundo(modelo.imagemFundo),
    titulo:
      certificado.tipo === "CARTA_ACEITE"
        ? `Carta de aceite — ${valores.titulo || ""}`
        : certificado.tipo === "DECLARACAO_MONITORIA"
          ? `Declaração de monitoria — ${valores.nome || ""}`
          : `Certificado — ${ROTULOS_TIPO[certificado.tipo]} — ${valores.nome || ""}`,
    pagina: paginaCertificado(certificado.tipo),
    // O critério vem do snapshot: o título acompanha a lista gravada no "Gerar".
    verso: await versoDoCertificado(
      certificado.tipo,
      modelo,
      valores,
      certificado.dados?.atividades,
      certificado.dados?.criterioAtividades
    ),
  });
  const prefixo = PREFIXO_ARQUIVO[certificado.tipo] || "certificado";
  return { buffer, nomeArquivo: `${prefixo}-${valores.codigo}.pdf` };
}

// Admin baixa qualquer um (inclusive revogado ou ainda não liberado), pra
// conferência.
async function pdfAdmin(edicaoId, id, tipos) {
  const certificado = await buscarDaEdicao(edicaoId, id, tipos);
  return montarPdf(certificado, await modeloDoTipo(edicaoId, slotDe(certificado.tipo, certificado.categoriaId)));
}

// Até quantos PDFs vão num ZIP só (cada um é gerado na hora, em sequência).
const MAX_CERTIFICADOS_ZIP = 300;

const paraNomeDeArquivo = (texto) =>
  String(texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

// ZIP com o PDF de cada certificado selecionado (inclusive revogado ou não
// liberado, como pdfAdmin), escrito direto na resposta — os PDFs são gerados
// um a um e saem conforme ficam prontos, sem juntar tudo em memória. Valida
// antes de escrever qualquer coisa; depois dos cabeçalhos, uma falha derruba a
// conexão (o ZIP incompleto não abre, em vez de parecer completo).
async function zipAdmin(edicaoId, ids, res, tipos = TIPOS_TELA_CERTIFICADOS) {
  if (ids.length > MAX_CERTIFICADOS_ZIP) {
    throw new ErroHttp(400, `Selecione no máximo ${MAX_CERTIFICADOS_ZIP} certificados por ZIP.`);
  }
  const certificados = await prisma.certificado.findMany({
    where: { edicaoId, id: { in: ids }, tipo: { in: tipos } },
    include: { categoria: { select: { nome: true } } },
    orderBy: { emitidoEm: "asc" },
  });
  if (certificados.length === 0) throw new ErroHttp(404, "Certificados não encontrados.");

  res.set({
    "Content-Type": "application/zip",
    "Content-Disposition": 'attachment; filename="certificados.zip"',
    "Cache-Control": "no-store",
  });
  const arquivo = archiver("zip", { store: true });
  arquivo.pipe(res);

  try {
    const modelos = new Map();
    const usados = new Set();
    for (const certificado of certificados) {
      const slot = slotDe(certificado.tipo, certificado.categoriaId);
      if (!modelos.has(slot)) modelos.set(slot, await modeloDoTipo(edicaoId, slot));
      const { buffer } = await montarPdf(certificado, modelos.get(slot));
      const base = [paraNomeDeArquivo(certificado.dados?.nome), paraNomeDeArquivo(rotuloDe(certificado))]
        .filter(Boolean)
        .join("_");
      let nome = `${base || "certificado"}.pdf`;
      // Mesma pessoa e tipo em duas atividades: o código desempata.
      if (usados.has(nome)) nome = `${base || "certificado"}_${certificado.codigo}.pdf`;
      usados.add(nome);
      const gravada = new Promise((resolve) => arquivo.once("entry", resolve));
      arquivo.append(buffer, { name: nome });
      await gravada;
    }
    await arquivo.finalize();
  } catch (erro) {
    console.error("[certificados] Falha ao montar o ZIP:", erro);
    arquivo.abort();
    res.destroy(erro);
  }
}

// ---------------------------------------------------------------------------
// Participante
// ---------------------------------------------------------------------------

// Do participante: ligado à conta direto ou pela autoria (coautor que criou a
// conta depois da geração).
function filtroDoUsuario(usuarioId) {
  return {
    revogadoEm: null,
    OR: [
      { usuarioId },
      { submissaoAutor: { usuarioId } },
      { atividadePessoa: { usuarioId } },
      { membroEquipe: { usuarioId } },
    ],
  };
}

// Modelos liberados por edição/tipo ("<edicaoId>:<tipo>"). Os tipos liberados
// por um marco da edição entram quando o marco já aconteceu, com modelo
// salvo ou não (aí vale o modelo padrão).
async function modelosLiberados(edicaoIds) {
  const [modelos, edicoes, linhasLayout] = await Promise.all([
    prisma.modeloCertificado.findMany({
      where: {
        edicaoId: { in: edicaoIds },
        OR: [{ liberadoEm: { not: null } }, { tipo: { in: TIPOS_LIBERADOS_COM_RESULTADO } }],
      },
    }),
    prisma.edicao.findMany({
      where: { id: { in: edicaoIds } },
      select: { id: true, resultadoDivulgadoEm: true, resultadoMonitoriaDivulgadoEm: true },
    }),
    prisma.layoutCertificado.findMany({ where: { edicaoId: { in: edicaoIds } } }),
  ]);
  const layoutsPorEdicao = agruparLayouts(linhasLayout);
  const layoutsDaEdicao = (id) => layoutsPorEdicao.get(id) || { PAISAGEM: null, RETRATO: null };
  const mapa = new Map(
    modelos
      .filter((m) => !liberadoComResultado(m.tipo))
      .map((m) => [`${m.edicaoId}:${slotDe(m.tipo, m.categoriaId)}`, comLayoutPadrao(m, layoutsDaEdicao(m.edicaoId))])
  );
  for (const edicao of edicoes) {
    for (const tipo of TIPOS_LIBERADOS_COM_RESULTADO) {
      if (!marcoLiberacao(edicao, tipo)) continue;
      const salvo = modelos.find((m) => m.edicaoId === edicao.id && m.tipo === tipo && !m.categoriaId);
      const base = salvo || { ...modeloPadraoDaEdicao(tipo, false, layoutsDaEdicao(edicao.id)), edicaoId: edicao.id };
      mapa.set(`${edicao.id}:${tipo}`, comLiberacaoDaEdicao(comLayoutPadrao(base, layoutsDaEdicao(edicao.id)), edicao));
    }
  }
  return mapa;
}

async function listarDoParticipante(usuarioId) {
  // A carta de aceite fica em Minhas submissões, junto do trabalho.
  const certificados = await prisma.certificado.findMany({
    where: { ...filtroDoUsuario(usuarioId), tipo: { notIn: TIPOS_LIBERADOS_COM_RESULTADO } },
    select: {
      id: true,
      tipo: true,
      categoriaId: true,
      categoria: { select: { nome: true } },
      codigo: true,
      dados: true,
      emitidoEm: true,
      edicaoId: true,
      edicao: { select: { id: true, nome: true, numero: true } },
    },
    orderBy: { emitidoEm: "asc" },
  });
  const liberados = await modelosLiberados([...new Set(certificados.map((c) => c.edicaoId))]);

  return certificados
    .filter((c) => liberados.has(`${c.edicaoId}:${slotDe(c.tipo, c.categoriaId)}`))
    .map((c) => ({
      id: c.id,
      tipo: c.tipo,
      rotuloTipo: rotuloDe(c),
      codigo: formatarCodigo(c.codigo),
      referencia: referenciaDe(c),
      cargaHoraria: cargaHorariaDe(liberados.get(`${c.edicaoId}:${slotDe(c.tipo, c.categoriaId)}`), c.dados),
      emitidoEm: c.emitidoEm,
      edicao: c.edicao,
    }))
    .sort((a, b) => b.edicao.numero - a.edicao.numero || TIPOS.indexOf(a.tipo) - TIPOS.indexOf(b.tipo));
}

async function pdfDoParticipante(usuarioId, id) {
  const certificado = await prisma.certificado.findFirst({ where: { id, ...filtroDoUsuario(usuarioId) } });
  if (!certificado) throw new ErroHttp(404, "Certificado não encontrado.");
  const modelo = (await modelosLiberados([certificado.edicaoId])).get(`${certificado.edicaoId}:${slotDe(certificado.tipo, certificado.categoriaId)}`);
  if (!modelo) throw new ErroHttp(404, "Certificado não encontrado.");
  return montarPdf(certificado, modelo);
}

// Carta de aceite do trabalho, baixada pelo autor principal em Minhas
// submissões. A regra é conferida na hora; a carta (código) é criada se ainda
// não existir e o snapshot atualizado (título corrigido, área trocada…).
async function pdfCartaAceite(usuarioId, submissaoId) {
  const submissao = await prisma.submissao.findFirst({
    where: { id: submissaoId, usuarioId },
    select: { id: true, edicaoId: true },
  });
  if (!submissao) throw new ErroHttp(404, "Submissão não encontrada.");

  const edicao = await buscarEdicao(submissao.edicaoId);
  const [item] = await listarElegiveis(prisma, edicao, "CARTA_ACEITE", { submissaoId: submissao.id });
  if (!item) throw new ErroHttp(409, "A carta de aceite ainda não está disponível para este trabalho.");

  try {
    await prisma.$transaction((tx) => aplicarElegiveis(tx, edicao.id, "CARTA_ACEITE", [item]));
  } catch (erro) {
    // Dois downloads ao mesmo tempo: o outro criou a carta primeiro.
    if (erro.code !== "P2002") throw erro;
  }
  const certificado = await prisma.certificado.findUnique({
    where: { edicaoId_tipo_chave: { edicaoId: edicao.id, tipo: "CARTA_ACEITE", chave: chaveCartaAceite(submissao.id) } },
  });
  if (certificado.revogadoEm) {
    throw new ErroHttp(409, "A carta de aceite deste trabalho foi revogada pela organização. Fale com a organização do evento.");
  }
  const modelo = (await modelosLiberados([edicao.id])).get(`${edicao.id}:CARTA_ACEITE`);
  return montarPdf(certificado, modelo);
}

// Declaração de monitoria, baixada pelo próprio monitor na tela de Monitoria
// da área do participante. A regra (situação SELECIONADO + resultado da
// monitoria divulgado) é conferida na hora; a declaração (código) é criada se
// ainda não existir e o snapshot atualizado (nome, atividades escolhidas…).
async function pdfDeclaracaoMonitoria(usuarioId, edicaoId) {
  const edicao = await buscarEdicao(edicaoId);
  const [item] = await listarElegiveis(prisma, edicao, "DECLARACAO_MONITORIA", { usuarioId });
  if (!item) throw new ErroHttp(409, "A declaração de monitoria ainda não está disponível.");

  try {
    await prisma.$transaction((tx) => aplicarElegiveis(tx, edicao.id, "DECLARACAO_MONITORIA", [item]));
  } catch (erro) {
    // Dois downloads ao mesmo tempo: o outro criou a declaração primeiro.
    if (erro.code !== "P2002") throw erro;
  }
  const certificado = await prisma.certificado.findUnique({
    where: {
      edicaoId_tipo_chave: { edicaoId: edicao.id, tipo: "DECLARACAO_MONITORIA", chave: chaveUsuario(usuarioId) },
    },
  });
  if (certificado.revogadoEm) {
    throw new ErroHttp(
      409,
      "A sua declaração de monitoria foi revogada pela organização. Fale com a Coordenação de Monitoria."
    );
  }
  const modelo = (await modelosLiberados([edicao.id])).get(`${edicao.id}:DECLARACAO_MONITORIA`);
  return montarPdf(certificado, modelo);
}

// ---------------------------------------------------------------------------
// Validação pública
// ---------------------------------------------------------------------------

// Sem documento nem e-mail. Certificado de tipo ainda não liberado conta como
// inexistente (não foi entregue a ninguém); revogado aparece como revogado.
async function validar(codigoDigitado) {
  const codigo = normalizarCodigo(codigoDigitado);
  if (codigo.length !== 12) throw new ErroHttp(404, "Não encontramos certificado com esse código.");

  const certificado = await prisma.certificado.findUnique({
    where: { codigo },
    include: { edicao: { select: { nome: true } }, categoria: { select: { nome: true } } },
  });
  if (!certificado) throw new ErroHttp(404, "Não encontramos certificado com esse código.");

  const modelo = (await modelosLiberados([certificado.edicaoId])).get(`${certificado.edicaoId}:${slotDe(certificado.tipo, certificado.categoriaId)}`);
  if (!modelo && !certificado.revogadoEm) {
    throw new ErroHttp(404, "Não encontramos certificado com esse código.");
  }

  return {
    codigo: formatarCodigo(certificado.codigo),
    situacao: certificado.revogadoEm ? "REVOGADO" : "VALIDO",
    tipo: certificado.tipo,
    rotuloTipo: rotuloDe(certificado),
    nome: certificado.dados?.nome || "",
    edicao: certificado.edicao.nome,
    referencia: referenciaDe(certificado),
    cargaHoraria: cargaHorariaDe(modelo, certificado.dados),
    emitidoEm: certificado.emitidoEm,
    revogadoEm: certificado.revogadoEm,
  };
}

// ---------------------------------------------------------------------------
// PDF pelo código (link do e-mail e botão da validação pública)
// ---------------------------------------------------------------------------

// Mesma regra da validação: só certificado válido de tipo liberado. O código
// já está impresso (e no QR) do próprio certificado, então o PDF não expõe
// nada além do que quem tem o código já tem em mãos.
async function pdfPublico(codigoDigitado) {
  const codigo = normalizarCodigo(codigoDigitado);
  const naoEncontrado = new ErroHttp(404, "Não encontramos certificado com esse código.");
  if (codigo.length !== 12) throw naoEncontrado;
  const certificado = await prisma.certificado.findUnique({ where: { codigo } });
  if (!certificado || certificado.revogadoEm) throw naoEncontrado;
  const modelo = (await modelosLiberados([certificado.edicaoId])).get(`${certificado.edicaoId}:${slotDe(certificado.tipo, certificado.categoriaId)}`);
  if (!modelo) throw naoEncontrado;
  return montarPdf(certificado, modelo);
}

// ---------------------------------------------------------------------------
// Carta de aceite — tela Submissões › Carta de aceite
// ---------------------------------------------------------------------------

const TIPOS_CARTA = ["CARTA_ACEITE"];

// Modelo, resumo e cartas emitidas da edição. Revogar/restaurar/PDF/e-mail
// usam as funções gerais com tipos = TIPOS_CARTA.
async function listarCartasAceite(edicaoId) {
  const edicao = await buscarEdicao(edicaoId);
  const [modeloSalvo, elegiveis, cartas] = await Promise.all([
    modeloDoTipo(edicaoId, "CARTA_ACEITE", prisma, false),
    listarElegiveis(prisma, edicao, "CARTA_ACEITE"),
    prisma.certificado.findMany({
      where: { edicaoId, tipo: "CARTA_ACEITE" },
      select: {
        id: true,
        chave: true,
        codigo: true,
        dados: true,
        revogadoEm: true,
        motivoRevogacao: true,
        emitidoEm: true,
        emailSolicitadoEm: true,
        emailEnviadoEm: true,
        emailErro: true,
        ...SELECT_DESTINO,
      },
      orderBy: { emitidoEm: "desc" },
    }),
  ]);
  const modelo = comLiberacaoDaEdicao(modeloSalvo, edicao);
  const chavesElegiveis = new Set(elegiveis.map((item) => item.chave));
  const chavesEmitidas = new Set(cartas.map((c) => c.chave));
  const validas = cartas.filter((c) => !c.revogadoEm);

  return {
    divulgadoEm: edicao.resultadoDivulgadoEm,
    criterio: criterioCartaDe(edicao),
    layouts: projetarLayouts(await layoutsDe(edicaoId)),
    modelo: projetarModelo(modelo),
    marcadores: MARCADORES_POR_TIPO.CARTA_ACEITE,
    exemplo: valoresExemplo(edicao, "CARTA_ACEITE", modelo),
    simulacoes: (await simulacoesDaEdicao(edicao.id, ["CARTA_ACEITE"])).CARTA_ACEITE,
    resumo: {
      elegiveis: chavesElegiveis.size,
      novas: [...chavesElegiveis].filter((chave) => !chavesEmitidas.has(chave)).length,
      emitidas: validas.length,
      revogadas: cartas.length - validas.length,
    },
    envioEmail: {
      enviando: enviosEmAndamento.has(edicaoId),
      pendentes: validas.filter((c) => situacaoEmail(c) === "PENDENTE").length,
      comErro: validas.filter((c) => situacaoEmail(c) === "ERRO").length,
    },
    cartas: cartas.map((c) => ({
      id: c.id,
      codigo: formatarCodigo(c.codigo),
      nome: c.dados?.nome || "",
      email: emailDestino(c),
      titulo: c.dados?.titulo || "",
      modalidade: c.dados?.modalidade || "",
      area: c.dados?.area || "",
      situacaoEmail: situacaoEmail(c),
      emailEnviadoEm: c.emailEnviadoEm,
      emailErro: c.emailErro,
      revogadoEm: c.revogadoEm,
      motivoRevogacao: c.motivoRevogacao,
      emitidoEm: c.emitidoEm,
      foraDaRegra: !c.revogadoEm && !chavesElegiveis.has(c.chave),
    })),
  };
}

// Quem tem direito à carta (decisões e correção concluída). Com o resultado
// já divulgado, cria na hora as cartas de quem passou a ter direito; as de
// quem deixou de ter continuam valendo até a organização revogar (aparecem
// como "Não atende mais").
async function salvarCriterioCartaAceite(edicaoId, { decisoes, exigirCorrecaoConcluida }) {
  await buscarEdicao(edicaoId);
  const edicao = await prisma.edicao.update({
    where: { id: edicaoId },
    data: { cartaAceiteDecisoes: decisoes, cartaAceiteExigirCorrecao: exigirCorrecaoConcluida },
    select: { cartaAceiteDecisoes: true, cartaAceiteExigirCorrecao: true },
  });
  await sincronizarComResultadoAgora(edicaoId, "CARTA_ACEITE");
  return criterioCartaDe(edicao);
}

// Quem recebe o certificado de presença em atividade
// (certificadosElegiveis.js#presencaAtividade). Só muda a regra: nada é
// criado nem revogado aqui — o "Gerar" cria os novos e, ao restringir, os já
// emitidos que deixaram de atender aparecem como "Não atende mais".
async function salvarCriterioPresenca(edicaoId, criterio) {
  await buscarEdicao(edicaoId);
  const edicao = await prisma.edicao.update({
    where: { id: edicaoId },
    data: { certificadoPresencaCriterio: criterio },
    select: { certificadoPresencaCriterio: true },
  });
  return edicao.certificadoPresencaCriterio;
}

// Mínimo de avaliações para o certificado de avaliador
// (certificadosElegiveis.js#avaliador). Como o critério de presença, só muda a
// regra: o "Gerar" cria os novos e, ao subir o mínimo, os já emitidos que
// deixaram de atender aparecem como "Não atende mais".
async function salvarMinimoAvaliacoes(edicaoId, minimo) {
  await buscarEdicao(edicaoId);
  const edicao = await prisma.edicao.update({
    where: { id: edicaoId },
    data: { certificadoAvaliadorMinimo: minimo },
    select: { certificadoAvaliadorMinimo: true },
  });
  return edicao.certificadoAvaliadorMinimo;
}

// ---------------------------------------------------------------------------
// Declaração de monitoria — aba Declaração da tela de Monitoria
// ---------------------------------------------------------------------------

const TIPOS_DECLARACAO_MONITORIA = ["DECLARACAO_MONITORIA"];

// Modelo, resumo e declarações emitidas da edição. Revogar/restaurar/PDF
// usam as funções gerais com tipos = TIPOS_DECLARACAO_MONITORIA. Não há
// envio por e-mail: a declaração é um documento que a pessoa pede e baixa.
async function listarDeclaracoesMonitoria(edicaoId) {
  const edicao = await buscarEdicao(edicaoId);
  const [modeloSalvo, elegiveis, declaracoes] = await Promise.all([
    modeloDoTipo(edicaoId, "DECLARACAO_MONITORIA", prisma, false),
    listarElegiveis(prisma, edicao, "DECLARACAO_MONITORIA"),
    prisma.certificado.findMany({
      where: { edicaoId, tipo: "DECLARACAO_MONITORIA" },
      select: {
        id: true,
        chave: true,
        codigo: true,
        dados: true,
        revogadoEm: true,
        motivoRevogacao: true,
        emitidoEm: true,
        ...SELECT_DESTINO,
      },
      orderBy: { emitidoEm: "desc" },
    }),
  ]);
  const modelo = comLiberacaoDaEdicao(modeloSalvo, edicao);
  const chavesElegiveis = new Set(elegiveis.map((item) => item.chave));
  const chavesEmitidas = new Set(declaracoes.map((c) => c.chave));
  const validas = declaracoes.filter((c) => !c.revogadoEm);

  return {
    divulgadoEm: edicao.resultadoMonitoriaDivulgadoEm,
    layouts: projetarLayouts(await layoutsDe(edicaoId)),
    modelo: projetarModelo(modelo),
    marcadores: MARCADORES_POR_TIPO.DECLARACAO_MONITORIA,
    exemplo: valoresExemplo(edicao, "DECLARACAO_MONITORIA", modelo),
    resumo: {
      elegiveis: chavesElegiveis.size,
      novas: [...chavesElegiveis].filter((chave) => !chavesEmitidas.has(chave)).length,
      emitidas: validas.length,
      revogadas: declaracoes.length - validas.length,
    },
    declaracoes: declaracoes.map((c) => ({
      id: c.id,
      codigo: formatarCodigo(c.codigo),
      nome: c.dados?.nome || "",
      email: emailDestino(c),
      funcoes: c.dados?.funcoes || "",
      revogadoEm: c.revogadoEm,
      motivoRevogacao: c.motivoRevogacao,
      emitidoEm: c.emitidoEm,
      foraDaRegra: !c.revogadoEm && !chavesElegiveis.has(c.chave),
    })),
  };
}

// ---------------------------------------------------------------------------
// Equipe do evento (MembroEquipe) e convidados das atividades
// (AtividadePessoa) — as pessoas dos certificados EQUIPE_EVENTO e
// ATUACAO_ATIVIDADE. E-mail sem conta fica solto; a conta é ligada quando
// existir (camposContaPorEmail e usuarios.service.js).
// ---------------------------------------------------------------------------

const SELECT_CONTA_VINCULADA = { select: { id: true, nome: true, email: true } };

async function listarEquipe(edicaoId) {
  return prisma.membroEquipe.findMany({
    where: { edicaoId },
    select: {
      id: true,
      nome: true,
      email: true,
      funcao: true,
      cargaHoraria: true,
      categoriaId: true,
      usuario: SELECT_CONTA_VINCULADA,
      _count: { select: { certificados: { where: { revogadoEm: null } } } },
    },
    orderBy: { nome: "asc" },
  });
}

async function camposMembro(dados) {
  if (dados.usuarioId) {
    const conta = await prisma.usuario.findUnique({ where: { id: dados.usuarioId } });
    if (!contaValida(conta)) throw new ErroHttp(404, "Conta não encontrada.");
    return { email: conta.email.toLowerCase(), usuarioId: conta.id };
  }
  return camposContaPorEmail(dados.email || null);
}

// Categoria de equipe da edição (null = equipe padrão); 404 se não for dela.
async function exigirCategoria(edicaoId, categoriaId) {
  if (!categoriaId) return null;
  const categoria = await prisma.categoriaCertificado.findFirst({ where: { id: categoriaId, edicaoId }, select: { id: true } });
  if (!categoria) throw new ErroHttp(404, "Categoria de certificado não encontrada.");
  return categoria.id;
}

async function salvarMembroEquipe(edicaoId, id, dados) {
  await buscarEdicao(edicaoId);
  const campos = {
    nome: dados.nome,
    // Só mexe na categoria se vier (null = equipe padrão).
    ...(dados.categoriaId !== undefined ? { categoriaId: await exigirCategoria(edicaoId, dados.categoriaId) } : {}),
    // Só mexe em função/carga se vierem (o formulário não as pede mais).
    ...(dados.funcao !== undefined ? { funcao: dados.funcao || null } : {}),
    ...(dados.cargaHoraria !== undefined ? { cargaHoraria: dados.cargaHoraria ?? null } : {}),
    ...(await camposMembro(dados)),
  };
  if (!id) return prisma.membroEquipe.create({ data: { ...campos, edicaoId } });

  const atual = await prisma.membroEquipe.findFirst({ where: { id, edicaoId } });
  if (!atual) throw new ErroHttp(404, "Membro da equipe não encontrado.");
  return prisma.membroEquipe.update({ where: { id }, data: campos });
}

// Administradores e organizadores (papel global, aba Equipe de Participantes)
// para o "Importar da equipe de gestão": o papel não é por edição, então nada
// entra sozinho — a organização escolhe quem vira membro desta edição.
async function candidatosEquipeGestao(edicaoId, categoriaIdEntrada = null) {
  await buscarEdicao(edicaoId);
  const categoriaId = await exigirCategoria(edicaoId, categoriaIdEntrada);
  const [contas, membros] = await Promise.all([
    prisma.usuario.findMany({
      where: { papeis: { hasSome: ["ADMIN", "ORGANIZADOR"] }, ativo: true, anonimizadoEm: null },
      select: { id: true, nome: true, email: true, papeis: true },
      orderBy: { nome: "asc" },
    }),
    prisma.membroEquipe.findMany({ where: { edicaoId, categoriaId }, select: { usuarioId: true, email: true } }),
  ]);
  const naEquipe = new Set(membros.map((m) => m.usuarioId).filter(Boolean));
  const emailsNaEquipe = new Set(membros.map((m) => m.email?.toLowerCase()).filter(Boolean));
  return contas.map((conta) => ({
    id: conta.id,
    nome: conta.nome,
    email: conta.email,
    papel: conta.papeis.includes("ADMIN") ? "ADMIN" : "ORGANIZADOR",
    naEquipe: naEquipe.has(conta.id) || emailsNaEquipe.has(conta.email.toLowerCase()),
  }));
}

// Inclui contas existentes na equipe desta edição de uma vez (importação da
// equipe de gestão e "Adicionar à equipe do evento" da aba Usuários), com o
// nome da conta. Quem já está na equipe — pela conta ou pelo e-mail — fica
// como está; contas inválidas são ignoradas.
async function importarMembrosEquipe(edicaoId, usuarioIds, categoriaIdEntrada = null) {
  await buscarEdicao(edicaoId);
  // "Já na equipe" vale dentro da mesma lista: a mesma pessoa pode estar na
  // equipe padrão e numa categoria extra (ex.: organizadora e intérprete).
  const categoriaId = await exigirCategoria(edicaoId, categoriaIdEntrada);
  const ids = [...new Set(usuarioIds)];
  const [contas, membros] = await Promise.all([
    prisma.usuario.findMany({
      where: { id: { in: ids } },
      select: { id: true, nome: true, email: true, ativo: true, anonimizadoEm: true },
    }),
    prisma.membroEquipe.findMany({ where: { edicaoId, categoriaId }, select: { usuarioId: true, email: true } }),
  ]);
  const naEquipe = new Set(membros.map((m) => m.usuarioId).filter(Boolean));
  const emailsNaEquipe = new Set(membros.map((m) => m.email?.toLowerCase()).filter(Boolean));
  const novas = contas.filter(
    (c) => contaValida(c) && !naEquipe.has(c.id) && !emailsNaEquipe.has(c.email.toLowerCase())
  );
  if (novas.length > 0) {
    await prisma.membroEquipe.createMany({
      data: novas.map((c) => ({ edicaoId, categoriaId, nome: c.nome, email: c.email.toLowerCase(), usuarioId: c.id })),
    });
  }
  return { incluidos: novas.length, jaNaEquipe: ids.length - novas.length };
}

// Bloqueado com certificado não revogado — revogue antes (o código já pode
// ter sido entregue).
async function excluirMembroEquipe(edicaoId, id) {
  const membro = await prisma.membroEquipe.findFirst({
    where: { id, edicaoId },
    select: { _count: { select: { certificados: { where: { revogadoEm: null } } } } },
  });
  if (!membro) throw new ErroHttp(404, "Membro da equipe não encontrado.");
  if (membro._count.certificados > 0) {
    throw new ErroHttp(409, "Essa pessoa tem certificado emitido. Revogue o certificado antes de removê-la da equipe.");
  }
  await prisma.membroEquipe.delete({ where: { id } });
}

// ---------------------------------------------------------------------------
// Categorias extras de certificado da equipe (ex.: "Intérprete de Libras")
// ---------------------------------------------------------------------------

const nomeCategoria = (nome) => String(nome || "").trim().replace(/\s+/g, " ");

async function conferirNomeCategoria(edicaoId, nome, ignorarId = null) {
  const outras = await prisma.categoriaCertificado.findMany({
    where: { edicaoId, ...(ignorarId ? { id: { not: ignorarId } } : {}) },
    select: { nome: true },
  });
  const normalizado = normalizarNome(nome);
  const reservados = new Set(Object.values(ROTULOS_TIPO).map(normalizarNome));
  if (reservados.has(normalizado) || outras.some((c) => normalizarNome(c.nome) === normalizado)) {
    throw new ErroHttp(409, "Já existe um certificado com esse nome nesta edição.");
  }
}

async function criarCategoria(edicaoId, { nome }) {
  await buscarEdicao(edicaoId);
  const limpo = nomeCategoria(nome);
  await conferirNomeCategoria(edicaoId, limpo);
  const ultima = await prisma.categoriaCertificado.aggregate({ where: { edicaoId }, _max: { ordem: true } });
  return prisma.categoriaCertificado.create({
    data: { edicaoId, nome: limpo, ordem: (ultima._max.ordem ?? -1) + 1 },
    select: { id: true, nome: true },
  });
}

async function renomearCategoria(edicaoId, id, { nome }) {
  const atual = await prisma.categoriaCertificado.findFirst({ where: { id, edicaoId } });
  if (!atual) throw new ErroHttp(404, "Categoria de certificado não encontrada.");
  const limpo = nomeCategoria(nome);
  await conferirNomeCategoria(edicaoId, limpo, id);
  return prisma.categoriaCertificado.update({ where: { id }, data: { nome: limpo }, select: { id: true, nome: true } });
}

// Bloqueada com pessoas na lista ou certificado emitido (mesmo revogado: o
// código já pode ter sido entregue). O modelo salvo vai junto.
async function excluirCategoria(edicaoId, id) {
  const categoria = await prisma.categoriaCertificado.findFirst({
    where: { id, edicaoId },
    select: { _count: { select: { membros: true, certificados: true } }, modelos: { select: { imagemFundo: true } } },
  });
  if (!categoria) throw new ErroHttp(404, "Categoria de certificado não encontrada.");
  if (categoria._count.membros > 0) {
    throw new ErroHttp(409, "Esta categoria ainda tem pessoas na lista. Remova-as antes de excluir.");
  }
  if (categoria._count.certificados > 0) {
    throw new ErroHttp(409, "Esta categoria já tem certificados emitidos e não pode ser excluída.");
  }
  await prisma.categoriaCertificado.delete({ where: { id } });
  for (const modelo of categoria.modelos) await removerFundoSeSemUso(modelo.imagemFundo);
}

async function listarConvidados(edicaoId) {
  const pessoas = await prisma.atividadePessoa.findMany({
    where: { atividade: { edicaoId } },
    select: {
      id: true,
      nome: true,
      email: true,
      usuario: SELECT_CONTA_VINCULADA,
      contasRecusadas: true,
      tipoParticipacao: { select: { nome: true } },
      atividade: { select: { id: true, nome: true, inicioAtividade: true } },
    },
    orderBy: [{ atividade: { inicioAtividade: "asc" } }, { ordem: "asc" }],
  });
  const sugestoes = await sugerirContasParaConvidados(pessoas.filter((p) => !p.usuario && !p.email));
  return pessoas.map(({ tipoParticipacao, contasRecusadas, ...pessoa }) => ({
    ...pessoa,
    funcao: tipoParticipacao?.nome || null,
    sugestoes: sugestoes.get(pessoa.id) || [],
  }));
}

const MAX_SUGESTOES_CONVIDADO = 3;

// Para quem ainda está sem conta e sem e-mail, até 3 contas de nome parecido
// (mesmo critério da regularização de cadastro: ao menos 2 palavras do nome
// casando, 60% ou mais) — só sugestão, quem decide é a organização. O que
// casa exatamente com uma única conta já foi ligado sozinho no "Gerar".
async function sugerirContasParaConvidados(pessoas) {
  const sugestoes = new Map();
  if (pessoas.length === 0) return sugestoes;
  const { palavrasDoNome, palavrasCasam } = require("./regularizacaoContas.service");
  const contas = await prisma.usuario.findMany({
    where: { ativo: true, anonimizadoEm: null },
    select: { id: true, nome: true, email: true },
  });
  const palavrasDasContas = contas.map((conta) => ({ conta, palavras: palavrasDoNome(conta.nome) }));
  const porNome = new Map();
  for (const pessoa of pessoas) {
    const chave = `${normalizarNome(pessoa.nome)}|${[...pessoa.contasRecusadas].sort().join(",")}`;
    if (!porNome.has(chave)) {
      const buscadas = palavrasDoNome(pessoa.nome);
      const achadas =
        buscadas.length < 2
          ? []
          : palavrasDasContas
              .map(({ conta, palavras }) => {
                const casadas = buscadas.filter((b) => palavras.some((d) => palavrasCasam(b, d))).length;
                return { conta, casadas, fracao: casadas / buscadas.length };
              })
              .filter((x) => x.casadas >= 2 && x.fracao >= 0.6 && !pessoa.contasRecusadas.includes(x.conta.id))
              .sort((a, b) => b.fracao - a.fracao || b.casadas - a.casadas)
              .slice(0, MAX_SUGESTOES_CONVIDADO)
              .map((x) => x.conta);
      porNome.set(chave, achadas);
    }
    sugestoes.set(pessoa.id, porNome.get(chave));
  }
  return sugestoes;
}

// Só e-mail/conta — nome, foto e tipo continuam sendo editados na atividade.
async function atualizarConvidado(edicaoId, id, dados) {
  const pessoa = await prisma.atividadePessoa.findFirst({ where: { id, atividade: { edicaoId } } });
  if (!pessoa) throw new ErroHttp(404, "Convidado não encontrado nesta edição.");
  return prisma.atividadePessoa.update({ where: { id }, data: await camposMembro(dados) });
}

// "Sim"/"Não" da conta sugerida para uma pessoa da atividade. Vale para todas
// as linhas da edição sem conta nem e-mail com o mesmo nome (a mesma pessoa
// em várias atividades): Sim liga todas à conta, Não registra a recusa em
// todas, e a conta deixa de ser sugerida.
async function decidirSugestaoConvidado(edicaoId, id, usuarioId, aceitar) {
  const pessoa = await prisma.atividadePessoa.findFirst({ where: { id, atividade: { edicaoId } }, select: { id: true, nome: true } });
  if (!pessoa) throw new ErroHttp(404, "Convidado não encontrado nesta edição.");
  const conta = await prisma.usuario.findUnique({ where: { id: usuarioId }, select: { id: true, email: true, ativo: true, anonimizadoEm: true } });
  if (!contaValida(conta)) throw new ErroHttp(404, "Conta não encontrada.");

  const chave = normalizarNome(pessoa.nome);
  const mesmas = (
    await prisma.atividadePessoa.findMany({
      where: { atividade: { edicaoId }, usuarioId: null, email: null },
      select: { id: true, nome: true, contasRecusadas: true },
    })
  ).filter((p) => p.id === id || normalizarNome(p.nome) === chave);

  await prisma.$transaction(
    mesmas.map((p) =>
      prisma.atividadePessoa.update({
        where: { id: p.id },
        data: aceitar
          ? { usuarioId: conta.id, email: conta.email.toLowerCase() }
          : { contasRecusadas: [...new Set([...p.contasRecusadas, conta.id])] },
      })
    )
  );
  return mesmas.length;
}

// ---------------------------------------------------------------------------
// Envio por e-mail
// ---------------------------------------------------------------------------

// Pedido pela organização na aba Emitidos (por tipo ou pelos selecionados) e
// feito em segundo plano, um por vez (~600 ms, limite do Resend), como os
// e-mails de resultado. Progresso em Certificado.email*; "Retomar pendentes"
// continua depois de falha ou restart. Só sai certificado válido de tipo
// liberado — o link leva à validação pública, que tem o botão do PDF.

const INTERVALO_ENVIO_MS = 600;
const enviosEmAndamento = new Set();

function esperar(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

function htmlEmailCartaAceite({ nome, titulo, edicao, codigo, comConta }) {
  const link = urlValidacao(codigo);
  const corpoHtml = `
    <p>Olá, ${escaparHtml(nome)}.</p>
    <p>A carta de aceite do trabalho <strong>${escaparHtml(titulo)}</strong> no ${escaparHtml(edicao)} está disponível.</p>
    ${emailService.botaoEmail(link, "Ver e baixar a carta de aceite")}
    <p>Código de validação: <strong>${escaparHtml(formatarCodigo(codigo))}</strong>. Qualquer pessoa pode conferir a autenticidade da carta por esse código, no site do evento.</p>
    ${
      comConta
        ? "<p>A carta também fica disponível em Minhas submissões, na sua área do participante.</p>"
        : ""
    }
  `;
  return emailService.layoutEmailPublico({ eyebrow: "Carta de aceite", titulo: escaparHtml(edicao), corpoHtml });
}

function htmlEmailCertificado({ nome, rotulo, referencia, edicao, codigo, comConta }) {
  const link = urlValidacao(codigo);
  const corpoHtml = `
    <p>Olá, ${escaparHtml(nome)}.</p>
    <p>O seu certificado de <strong>${escaparHtml(rotulo)}</strong>${
      referencia ? ` (${escaparHtml(referencia)})` : ""
    } do ${escaparHtml(edicao)} está disponível.</p>
    ${emailService.botaoEmail(link, "Ver e baixar o certificado")}
    <p>Código de validação: <strong>${escaparHtml(formatarCodigo(codigo))}</strong>. Qualquer pessoa pode conferir a autenticidade do certificado por esse código, no site do evento.</p>
    ${
      comConta
        ? "<p>O certificado também fica disponível em Meus certificados, na sua área do participante.</p>"
        : ""
    }
  `;
  return emailService.layoutEmailPublico({ eyebrow: "Certificado", titulo: escaparHtml(edicao), corpoHtml });
}

// tipos: envia todos os válidos desses tipos (sem tipos, os da tela de
// Certificados); ids: só esses certificados, dentro dos tipos.
// reenviar: inclui quem já recebeu (senão só quem ainda não recebeu).
async function solicitarEnvioEmail(edicaoId, { tipos, ids, reenviar }) {
  const edicao = await buscarEdicao(edicaoId);
  tipos = tipos ?? (await slotsDaTela(edicaoId));
  if (enviosEmAndamento.has(edicaoId)) {
    throw new ErroHttp(409, "Já há um envio de certificados em andamento. Aguarde terminar.");
  }

  const liberados = await modelosLiberados([edicaoId]);
  const tiposLiberados = tipos.filter((slot) => liberados.has(`${edicaoId}:${slot}`));
  if (tiposLiberados.length === 0) {
    throw new ErroHttp(
      409,
      tipos.every(liberadoComResultado)
        ? MARCO_PENDENTE[tipos[0]]
        : "Nenhum tipo de certificado está liberado. Libere o tipo antes de enviar por e-mail."
    );
  }

  const candidatos = await prisma.certificado.findMany({
    where: {
      edicaoId,
      revogadoEm: null,
      OR: filtroSlots(tiposLiberados),
      ...(ids ? { id: { in: ids } } : {}),
      ...(reenviar ? {} : { emailEnviadoEm: null }),
    },
    select: { id: true, ...SELECT_DESTINO },
  });
  const comEmail = candidatos.filter((c) => emailDestino(c));
  if (comEmail.length === 0) {
    throw new ErroHttp(409, "Nenhum certificado a enviar: todos já foram enviados, não estão liberados ou não têm e-mail.");
  }

  await prisma.certificado.updateMany({
    where: { id: { in: comEmail.map((c) => c.id) } },
    data: { emailSolicitadoEm: new Date(), emailEnviadoEm: null, emailErro: null },
  });
  iniciarEnvioEmSegundoPlano(edicaoId);
  return { solicitados: comEmail.length, semEmail: candidatos.length - comEmail.length, edicao: edicao.nome };
}

function iniciarEnvioEmSegundoPlano(edicaoId) {
  enviarEmailsPendentes(edicaoId).catch((erro) => {
    console.error(`[certificados] Falha no envio de e-mails da edição ${edicaoId}:`, erro);
  });
}

async function retomarEnvioEmail(edicaoId, tipos = null) {
  await buscarEdicao(edicaoId);
  tipos = tipos ?? (await slotsDaTela(edicaoId));
  if (enviosEmAndamento.has(edicaoId)) throw new ErroHttp(409, "O envio por e-mail já está em andamento.");
  // Falhas voltam pra fila.
  const { count } = await prisma.certificado.updateMany({
    where: { edicaoId, OR: filtroSlots(tipos), revogadoEm: null, emailSolicitadoEm: { not: null }, emailEnviadoEm: null },
    data: { emailErro: null },
  });
  if (count === 0) throw new ErroHttp(409, "Não há envios pendentes.");
  iniciarEnvioEmSegundoPlano(edicaoId);
  return count;
}

async function enviarEmailsPendentes(edicaoId) {
  if (enviosEmAndamento.has(edicaoId)) return;
  enviosEmAndamento.add(edicaoId);

  try {
    const edicao = await buscarEdicao(edicaoId);
    const pendentes = await prisma.certificado.findMany({
      where: { edicaoId, revogadoEm: null, emailSolicitadoEm: { not: null }, emailEnviadoEm: null, emailErro: null },
      select: {
        id: true,
        tipo: true,
        categoriaId: true,
        categoria: { select: { nome: true } },
        codigo: true,
        dados: true,
        usuarioId: true,
        ...SELECT_DESTINO,
      },
      orderBy: { emitidoEm: "asc" },
    });
    const liberados = await modelosLiberados([edicaoId]);

    for (const certificado of pendentes) {
      const email = emailDestino(certificado);
      try {
        if (!liberados.has(`${edicaoId}:${slotDe(certificado.tipo, certificado.categoriaId)}`)) throw new Error("Tipo de certificado não está liberado.");
        if (!email) throw new Error("Sem e-mail de destino.");
        const carta = certificado.tipo === "CARTA_ACEITE";
        await emailService.enviarEmail({
          para: email,
          assunto: carta ? `Carta de aceite — ${edicao.nome}` : `Seu certificado — ${edicao.nome}`,
          html: carta
            ? htmlEmailCartaAceite({
                nome: certificado.dados?.nome || "",
                titulo: certificado.dados?.titulo || "",
                edicao: edicao.nome,
                codigo: certificado.codigo,
                comConta: Boolean(certificado.usuarioId),
              })
            : htmlEmailCertificado({
                nome: certificado.dados?.nome || "",
                rotulo: rotuloDe(certificado),
                referencia: referenciaDe(certificado),
                edicao: edicao.nome,
                codigo: certificado.codigo,
                comConta: Boolean(certificado.usuarioId),
              }),
        });
        await prisma.certificado.update({
          where: { id: certificado.id },
          data: { emailEnviadoEm: new Date(), emailErro: null },
        });
      } catch (erro) {
        console.error(`[certificados] E-mail do certificado ${certificado.id} falhou:`, erro.message);
        await prisma.certificado.update({
          where: { id: certificado.id },
          data: { emailErro: String(erro.message).slice(0, 500) },
        });
      }
      await esperar(INTERVALO_ENVIO_MS);
    }
  } finally {
    enviosEmAndamento.delete(edicaoId);
  }
}

module.exports = {
  salvarCriterioPresenca,
  salvarMinimoAvaliacoes,
  TIPOS,
  ROTULOS_TIPO,
  listar,
  salvarModelo,
  previa,
  simulacoesDaEdicao,
  TIPOS_TELA_CERTIFICADOS,
  TIPOS_CARTA,
  TIPOS_DECLARACAO_MONITORIA,
  listarCartasAceite,
  listarDeclaracoesMonitoria,
  salvarCriterioCartaAceite,
  definirLiberacao,
  gerar,
  incluirManual,
  revogar,
  restaurar,
  revogarEmLote,
  pdfAdmin,
  listarDoParticipante,
  pdfDoParticipante,
  pdfCartaAceite,
  pdfDeclaracaoMonitoria,
  sincronizarCartasAceite,
  sincronizarDeclaracoesMonitoria,
  validar,
  pdfPublico,
  salvarLayout,
  previaLayout,
  zipAdmin,
  criarCategoria,
  renomearCategoria,
  excluirCategoria,
  salvarMembroEquipe,
  candidatosEquipeGestao,
  importarMembrosEquipe,
  excluirMembroEquipe,
  atualizarConvidado,
  decidirSugestaoConvidado,
  solicitarEnvioEmail,
  retomarEnvioEmail,
};
