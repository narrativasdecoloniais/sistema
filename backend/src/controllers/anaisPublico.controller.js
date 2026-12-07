const asyncHandler = require("../utils/asyncHandler");
const ErroHttp = require("../utils/erroHttp");
const anaisService = require("../services/anais.service");
const geracaoAnaisService = require("../services/geracaoAnais.service");
const periodicoAnaisService = require("../services/periodicoAnais.service");
const { gerarSlug } = require("../utils/slug");

// Página do periódico (/anais): os dados do título (ISSN, apresentação) e
// todas as edições — as do sistema e os volumes anteriores, só em PDF.
const listarEdicoes = asyncHandler(async (req, res) => {
  const [periodico, edicoes, volumesAnteriores] = await Promise.all([
    periodicoAnaisService.obterPeriodico(),
    anaisService.listarEdicoesComAnais(),
    periodicoAnaisService.listarVolumesPublicos(),
  ]);
  return res.json({ periodico: periodicoAnaisService.periodicoPublico(periodico), edicoes, volumesAnteriores });
});

const sitemap = asyncHandler(async (req, res) => {
  const [edicoes, volumesAnteriores] = await Promise.all([
    anaisService.listarSitemap(),
    periodicoAnaisService.listarVolumesPublicos(),
  ]);
  return res.json({
    edicoes,
    volumesAnteriores: volumesAnteriores.map(({ slug, atualizadoEm }) => ({ slug, atualizadoEm })),
  });
});

// /anais/<slug>: uma edição do sistema ou, senão, um volume anterior.
const buscarAnais = asyncHandler(async (req, res) => {
  const dados = await anaisService.buscarAnaisPublicos(req.params.edicaoSlug);
  if (dados) return res.json({ tipo: "edicao", ...dados });
  const volume = await periodicoAnaisService.buscarVolumePublico(req.params.edicaoSlug);
  if (volume) return res.json({ tipo: "volume", volume });
  throw new ErroHttp(404, "Anais não encontrados.");
});

const buscarArtigo = asyncHandler(async (req, res) => {
  const dados = await anaisService.buscarArtigoPublico(req.params.edicaoSlug, req.params.slug);
  if (!dados) throw new ErroHttp(404, "Trabalho não encontrado nos Anais.");
  return res.json(dados);
});

// PDF individual do trabalho, gerado na hora com o mesmo layout dos Anais.
const baixarPdfArtigo = asyncHandler(async (req, res) => {
  const { edicaoSlug, slug } = req.params;
  const { buffer, artigoId } = await geracaoAnaisService.gerarPdfArtigo(edicaoSlug, slug);
  await anaisService.registrarDownload(artigoId);
  const nomeArquivo = `${gerarSlug(slug, 60) || "trabalho"}.pdf`;
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${nomeArquivo}"`);
  res.setHeader("Content-Length", buffer.length);
  res.setHeader("Cache-Control", "no-store");
  return res.end(buffer);
});

const registrarVisualizacao = asyncHandler(async (req, res) => {
  await anaisService.registrarVisualizacao(req.params.id);
  return res.status(204).end();
});

const listarComentarios = asyncHandler(async (req, res) => {
  return res.json({ comentarios: await anaisService.listarComentariosPublicos(req.params.id) });
});

module.exports = {
  listarEdicoes,
  sitemap,
  buscarAnais,
  buscarArtigo,
  baixarPdfArtigo,
  registrarVisualizacao,
  listarComentarios,
};
