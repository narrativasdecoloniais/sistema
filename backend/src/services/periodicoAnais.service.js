const prisma = require("../config/prisma");
const ErroHttp = require("../utils/erroHttp");
const { CONFIG_EDITAL, criarPurificador } = require("../utils/sanitizadorRichText");
const sanitizarApresentacaoAnais = require("../utils/sanitizarApresentacaoAnais");
const storageService = require("./storage.service");

// O periódico "Anais do Narrativas" (recurso contínuo do ISSN, página
// /anais) e os volumes publicados antes do sistema, que só existem em PDF
// (VolumeAnaisAnterior). Os Anais de cada edição do sistema seguem em
// anais.service.js; a página /anais junta os dois.

const { DOMPurify } = criarPurificador();

const ID_PERIODICO = "anais";
const PASTA_PDF = "anais-anteriores";
// Endereços que não podem virar slug de volume: rotas de /anais/<slug>/...
const SLUGS_RESERVADOS = new Set(["pdf"]);

const PERIODICO_PADRAO = {
  titulo: "Anais do Narrativas Interculturais, Decoloniais e Antirracistas em Educação",
  subtitulo: null,
  apresentacao: null,
  issn: null,
  editora: null,
  localPublicacao: null,
  periodicidade: "Anual",
};

// ---------------------------------------------------------------------------
// Periódico
// ---------------------------------------------------------------------------

async function obterPeriodico() {
  const registro = await prisma.periodicoAnais.findUnique({ where: { id: ID_PERIODICO } });
  return registro || { id: ID_PERIODICO, ...PERIODICO_PADRAO, updatedAt: null };
}

async function salvarPeriodico(dados) {
  const campos = {
    ...dados,
    apresentacao: dados.apresentacao ? sanitizarApresentacaoAnais(dados.apresentacao) || null : null,
  };
  return prisma.periodicoAnais.upsert({
    where: { id: ID_PERIODICO },
    create: { id: ID_PERIODICO, ...campos },
    update: campos,
  });
}

// O ISSN é do periódico, não de uma edição: a edição que não tem ISSN próprio
// herda o do periódico em tudo o que é publicado (páginas, citação, PDF/Word).
// O formulário da edição continua mostrando só o valor salvo nela.
async function issnDoPeriodico() {
  const registro = await prisma.periodicoAnais.findUnique({ where: { id: ID_PERIODICO }, select: { issn: true } });
  return registro?.issn || null;
}

function comIssnDoPeriodico(anais, issnPeriodico) {
  if (!anais || anais.issn || !issnPeriodico) return anais;
  return { ...anais, issn: issnPeriodico };
}

// Re-sanitiza na leitura pública (renderização no servidor, ver
// ConteudoRichText sanitizadoNoServidor).
function periodicoPublico(periodico) {
  return {
    titulo: periodico.titulo,
    subtitulo: periodico.subtitulo,
    apresentacao: periodico.apresentacao ? DOMPurify.sanitize(periodico.apresentacao, CONFIG_EDITAL) : null,
    issn: periodico.issn,
    editora: periodico.editora,
    localPublicacao: periodico.localPublicacao,
    periodicidade: periodico.periodicidade,
  };
}

// ---------------------------------------------------------------------------
// Volumes anteriores (admin)
// ---------------------------------------------------------------------------

async function listarVolumes() {
  return prisma.volumeAnaisAnterior.findMany({ orderBy: { numeroEdicao: "desc" } });
}

async function buscarVolume(id) {
  const volume = await prisma.volumeAnaisAnterior.findUnique({ where: { id } });
  if (!volume) throw new ErroHttp(404, "Volume não encontrado.");
  return volume;
}

// O slug divide /anais/<slug> com as edições do sistema; o número da edição
// não pode repetir o de uma edição que já tem Anais no sistema.
async function validarConflitos(dados, idAtual = null) {
  if (SLUGS_RESERVADOS.has(dados.slug)) {
    throw new ErroHttp(400, "Esse endereço é reservado. Escolha outro.");
  }
  const [edicaoComSlug, volumeComSlug, volumeComNumero, edicaoComAnais] = await Promise.all([
    prisma.edicao.findUnique({ where: { slug: dados.slug }, select: { id: true } }),
    prisma.volumeAnaisAnterior.findUnique({ where: { slug: dados.slug }, select: { id: true } }),
    prisma.volumeAnaisAnterior.findUnique({ where: { numeroEdicao: dados.numeroEdicao }, select: { id: true } }),
    prisma.edicao.findFirst({
      where: { numero: dados.numeroEdicao, anais: { isNot: null } },
      select: { id: true },
    }),
  ]);
  if (edicaoComSlug || (volumeComSlug && volumeComSlug.id !== idAtual)) {
    throw new ErroHttp(409, "Esse endereço já está em uso por outra edição dos Anais.");
  }
  if (volumeComNumero && volumeComNumero.id !== idAtual) {
    throw new ErroHttp(409, "Já existe um volume cadastrado para essa edição.");
  }
  if (edicaoComAnais) {
    throw new ErroHttp(409, "Essa edição já tem Anais no sistema — configure-os na tela de Anais da própria edição.");
  }
}

function camposVolume(dados) {
  return {
    ...dados,
    apresentacao: dados.apresentacao ? sanitizarApresentacaoAnais(dados.apresentacao) || null : null,
  };
}

async function criarVolume(dados) {
  await validarConflitos(dados);
  return prisma.volumeAnaisAnterior.create({ data: camposVolume(dados) });
}

async function atualizarVolume(id, dados) {
  await buscarVolume(id);
  await validarConflitos(dados, id);
  return prisma.volumeAnaisAnterior.update({ where: { id }, data: camposVolume(dados) });
}

async function excluirVolume(id) {
  const volume = await buscarVolume(id);
  await prisma.volumeAnaisAnterior.delete({ where: { id } });
  await storageService.removerImagemPublica(volume.pdfUrl).catch(() => {});
}

// PDF do volume, recebido como corpo binário (express.raw) — 16 MB+ não cabe
// bem num data URI dentro do JSON. Confere a assinatura %PDF- em vez de
// confiar no Content-Type.
async function salvarPdf(id, buffer) {
  const volume = await buscarVolume(id);
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new ErroHttp(400, "Envie o arquivo PDF.");
  }
  if (buffer.subarray(0, 5).toString("latin1") !== "%PDF-") {
    throw new ErroHttp(400, "O arquivo enviado não é um PDF.");
  }
  const pdfUrl = await storageService.salvarBufferPublico(buffer, "application/pdf", "pdf", PASTA_PDF, {
    nomeDownload: `anais-${volume.slug}.pdf`,
  });
  let atualizado;
  try {
    atualizado = await prisma.volumeAnaisAnterior.update({
      where: { id },
      data: { pdfUrl, pdfTamanho: buffer.length, pdfEnviadoEm: new Date() },
    });
  } catch (erro) {
    await storageService.removerImagemPublica(pdfUrl).catch(() => {});
    throw erro;
  }
  // O arquivo antigo sai do bucket só depois que o novo já está salvo.
  if (volume.pdfUrl) await storageService.removerImagemPublica(volume.pdfUrl).catch(() => {});
  return atualizado;
}

// ---------------------------------------------------------------------------
// Público
// ---------------------------------------------------------------------------

function volumePublico(volume) {
  return {
    numeroEdicao: volume.numeroEdicao,
    slug: volume.slug,
    titulo: volume.titulo,
    subtitulo: volume.subtitulo,
    anoEvento: volume.anoEvento,
    anoPublicacao: volume.anoPublicacao,
    localPublicacao: volume.localPublicacao,
    editora: volume.editora,
    organizadores: volume.organizadores,
    isbn: volume.isbn,
    licenca: volume.licenca,
    apresentacao: volume.apresentacao ? DOMPurify.sanitize(volume.apresentacao, CONFIG_EDITAL) : null,
    pdfUrl: volume.pdfUrl,
    pdfTamanho: volume.pdfTamanho,
    atualizadoEm: volume.updatedAt,
  };
}

// Só os que já têm PDF aparecem no site.
async function listarVolumesPublicos() {
  const volumes = await prisma.volumeAnaisAnterior.findMany({
    where: { pdfUrl: { not: null } },
    orderBy: { numeroEdicao: "desc" },
  });
  return volumes.map(volumePublico);
}

async function buscarVolumePublico(slug) {
  const volume = await prisma.volumeAnaisAnterior.findUnique({ where: { slug } });
  if (!volume?.pdfUrl) return null;
  return volumePublico(volume);
}

module.exports = {
  SLUGS_RESERVADOS,
  obterPeriodico,
  salvarPeriodico,
  issnDoPeriodico,
  comIssnDoPeriodico,
  periodicoPublico,
  listarVolumes,
  criarVolume,
  atualizarVolume,
  excluirVolume,
  salvarPdf,
  listarVolumesPublicos,
  buscarVolumePublico,
};
