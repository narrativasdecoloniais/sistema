const asyncHandler = require("../utils/asyncHandler");
const periodicoAnaisService = require("../services/periodicoAnais.service");
const { periodicoAnaisSchema, volumeAnaisAnteriorSchema } = require("../validators/periodicoAnais.validators");

const painel = asyncHandler(async (req, res) => {
  const [periodico, volumes] = await Promise.all([
    periodicoAnaisService.obterPeriodico(),
    periodicoAnaisService.listarVolumes(),
  ]);
  return res.json({ periodico, volumes });
});

const salvarPeriodico = asyncHandler(async (req, res) => {
  const dados = periodicoAnaisSchema.parse(req.body);
  const periodico = await periodicoAnaisService.salvarPeriodico(dados);
  return res.json({ periodico, mensagem: "Dados do periódico salvos." });
});

const criarVolume = asyncHandler(async (req, res) => {
  const dados = volumeAnaisAnteriorSchema.parse(req.body);
  const volume = await periodicoAnaisService.criarVolume(dados);
  return res.status(201).json({ volume, mensagem: "Volume cadastrado. Envie o PDF para ele aparecer no site." });
});

const atualizarVolume = asyncHandler(async (req, res) => {
  const dados = volumeAnaisAnteriorSchema.parse(req.body);
  const volume = await periodicoAnaisService.atualizarVolume(req.params.id, dados);
  return res.json({ volume, mensagem: "Volume salvo." });
});

const excluirVolume = asyncHandler(async (req, res) => {
  await periodicoAnaisService.excluirVolume(req.params.id);
  return res.json({ mensagem: "Volume excluído." });
});

const enviarPdf = asyncHandler(async (req, res) => {
  const volume = await periodicoAnaisService.salvarPdf(req.params.id, req.body);
  return res.json({ volume, mensagem: "PDF enviado. O volume já aparece no site." });
});

module.exports = { painel, salvarPeriodico, criarVolume, atualizarVolume, excluirVolume, enviarPdf };
