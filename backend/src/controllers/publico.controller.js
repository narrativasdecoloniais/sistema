const asyncHandler = require("../utils/asyncHandler");
const ErroHttp = require("../utils/erroHttp");
const edicoesService = require("../services/edicoes.service");
const atividadesService = require("../services/atividades.service");
const modalidadesSubmissaoService = require("../services/modalidadesSubmissao.service");
const gruposConteudoService = require("../services/gruposConteudo.service");
const certificadosService = require("../services/certificados.service");
const prisma = require("../config/prisma");
const inscricoesAbertas = require("../utils/inscricoesAbertas");
const inscricoesMonitoriaAbertas = require("../utils/inscricoesMonitoriaAbertas");
const { enviarPdf } = require("./certificados.controller");
const { projetarOrdemApresentacao } = require("../utils/ordemApresentacao");

// Link "Anais" da navegação aponta para /anais/<slug> quando os Anais da
// edição estão publicados. Consulta à parte (e tolerante a falha) pra nunca
// derrubar a página da edição por causa dos Anais.
async function anaisPublicados(edicaoId) {
  try {
    const anais = await prisma.anaisEdicao.findUnique({ where: { edicaoId }, select: { publicadoEm: true } });
    return Boolean(anais?.publicadoEm);
  } catch (erro) {
    console.error("[publico] falha ao consultar os Anais da edição:", erro.message);
    return false;
  }
}

// Campos do registro de Edicao que não saem nas rotas públicas — mesma ideia
// do paraPublico de atividades.service.js, que já tira o tokenPresenca.
// O que importa é tokenCredenciamento, o segredo do QR geral de
// credenciamento (credenciamento.service.js): ele ia no payload de toda
// página pública, e quem o lesse podia se credenciar sem o cartaz impresso.
// Os outros três são configuração interna, sem uso nenhum no site —
// inscricoesEncerradasManualmente já chega resumido em inscricoesAbertas.
function paraPublico(edicao) {
  const {
    tokenCredenciamento,
    secoesMonitores,
    notificarAlteracoes,
    inscricoesEncerradasManualmente,
    ...publico
  } = edicao;
  return publico;
}

// Janelas calculadas no backend pra o site público mostrar/esconder os
// botões de inscrição sem repetir as regras. São calculadas a partir da
// edição inteira (inscricoesAbertas lê inscricoesEncerradasManualmente), e só
// depois o payload é filtrado.
async function comJanelas(edicao) {
  return {
    ...paraPublico(edicao),
    inscricoesAbertas: inscricoesAbertas(edicao),
    monitoriaAberta: inscricoesMonitoriaAbertas(edicao),
    anaisPublicados: await anaisPublicados(edicao.id),
  };
}

const buscarEdicaoAtual = asyncHandler(async (req, res) => {
  const edicao = await edicoesService.buscarEdicaoAtual();
  if (!edicao) throw new ErroHttp(404, "Nenhuma edição encontrada.");
  return res.json({ edicao: await comJanelas(edicao) });
});

const listarEdicoesAnteriores = asyncHandler(async (req, res) => {
  const atual = await edicoesService.buscarEdicaoAtual();
  const edicoes = atual ? await edicoesService.listarEdicoesAnteriores(atual.numero) : [];
  return res.json({ edicoes });
});

const buscarEdicaoPorSlug = asyncHandler(async (req, res) => {
  const edicao = await edicoesService.buscarPorSlug(req.params.slug);
  if (!edicao) throw new ErroHttp(404, "Edição não encontrada.");
  return res.json({ edicao: await comJanelas(edicao) });
});

const listarAtividadesPorEdicaoSlug = asyncHandler(async (req, res) => {
  const edicao = await edicoesService.buscarPorSlug(req.params.slug);
  if (!edicao) throw new ErroHttp(404, "Edição não encontrada.");
  const atividades = (await atividadesService.listarAtividades(edicao.id)).map(atividadesService.paraPublico);
  atividades.sort((a, b) => a.nome.localeCompare(b.nome));
  return res.json({ atividades });
});

// Trabalhos apresentados na atividade — só depois que a organização divulga
// a distribuição da edição ao público (liberar só para os autores não basta).
// Autores só com nome (sem e-mail).
async function anexarTrabalhosApresentados(atividade, edicao) {
  if (!edicao?.apresentacaoPublicaEm) return { ...atividade, trabalhos: [] };
  const trabalhos = await prisma.submissao.findMany({
    where: { atividadeApresentacaoId: atividade.id },
    select: {
      id: true,
      titulo: true,
      resumo: true,
      referenciaBibliografica: true,
      ordemApresentacao: true,
      modalidadeSubmissao: { select: { id: true, nome: true } },
      areaSubmissao: { select: { id: true, titulo: true } },
      autores: { select: { nome: true, principal: true }, orderBy: { ordem: "asc" } },
    },
    orderBy: [{ ordemApresentacao: "asc" }, { titulo: "asc" }],
  });
  return { ...atividade, trabalhos: projetarOrdemApresentacao(trabalhos, edicao) };
}

const buscarAtividadePorEdicaoSlug = asyncHandler(async (req, res) => {
  const edicao = await edicoesService.buscarPorSlug(req.params.edicaoSlug);
  if (!edicao) throw new ErroHttp(404, "Edição não encontrada.");

  const atividade = atividadesService.paraPublico(
    await atividadesService.buscarPorSlug(edicao.id, req.params.atividadeSlug)
  );
  if (!atividade) throw new ErroHttp(404, "Atividade não encontrada.");
  return res.json({ atividade: await anexarTrabalhosApresentados(atividade, edicao) });
});

const listarAtividades = asyncHandler(async (req, res) => {
  const edicao = await edicoesService.buscarEdicaoAtual();
  if (!edicao) throw new ErroHttp(404, "Nenhuma edição encontrada.");

  const atividades = (await atividadesService.listarAtividades(edicao.id)).map(atividadesService.paraPublico);
  atividades.sort((a, b) => a.nome.localeCompare(b.nome));
  return res.json({ atividades });
});

const buscarAtividadePorSlug = asyncHandler(async (req, res) => {
  const edicao = await edicoesService.buscarEdicaoAtual();
  if (!edicao) throw new ErroHttp(404, "Nenhuma edição encontrada.");

  const atividade = atividadesService.paraPublico(await atividadesService.buscarPorSlug(edicao.id, req.params.slug));
  if (!atividade) throw new ErroHttp(404, "Atividade não encontrada.");
  return res.json({ atividade: await anexarTrabalhosApresentados(atividade, edicao) });
});

const listarModalidadesSubmissao = asyncHandler(async (req, res) => {
  const edicao = await edicoesService.buscarEdicaoAtual();
  if (!edicao) throw new ErroHttp(404, "Nenhuma edição encontrada.");

  const modalidades = await modalidadesSubmissaoService.listarModalidades(edicao.id);
  return res.json({ modalidades });
});

const buscarModalidadeSubmissaoPorSlug = asyncHandler(async (req, res) => {
  const edicao = await edicoesService.buscarEdicaoAtual();
  if (!edicao) throw new ErroHttp(404, "Nenhuma edição encontrada.");

  const modalidade = await modalidadesSubmissaoService.buscarPorSlug(edicao.id, req.params.slug);
  if (!modalidade) throw new ErroHttp(404, "Modalidade de submissão não encontrada.");
  return res.json({ modalidade });
});

const listarGruposConteudo = asyncHandler(async (req, res) => {
  const edicao = await edicoesService.buscarEdicaoAtual();
  if (!edicao) throw new ErroHttp(404, "Nenhuma edição encontrada.");

  const grupos = await gruposConteudoService.listarGrupos(edicao.id);
  return res.json({ grupos });
});

const validarCertificado = asyncHandler(async (req, res) => {
  const certificado = await certificadosService.validar(req.params.codigo);
  return res.json({ certificado });
});

// PDF pelo código (botão da validação pública, link do e-mail do certificado).
const baixarCertificadoPublico = asyncHandler(async (req, res) => {
  return enviarPdf(res, await certificadosService.pdfPublico(req.params.codigo));
});

module.exports = {
  validarCertificado,
  baixarCertificadoPublico,
  buscarEdicaoAtual,
  listarEdicoesAnteriores,
  buscarEdicaoPorSlug,
  listarAtividadesPorEdicaoSlug,
  buscarAtividadePorEdicaoSlug,
  listarAtividades,
  buscarAtividadePorSlug,
  listarModalidadesSubmissao,
  buscarModalidadeSubmissaoPorSlug,
  listarGruposConteudo,
};
