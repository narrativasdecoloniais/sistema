const asyncHandler = require("../utils/asyncHandler");
const {
  modeloCertificadoSchema,
  revogacaoSchema,
  revogacaoEmLoteSchema,
} = require("../validators/certificados.validators");
const certificadosService = require("../services/certificados.service");
const { enviarPdf } = require("./certificados.controller");

// Aba Declaração da tela de Monitoria (seção MONITORIA): a declaração é o
// tipo DECLARACAO_MONITORIA dos certificados (certificados.service.js), então
// tudo aqui reusa as funções gerais limitadas a esse tipo. Sem envio por
// e-mail — o próprio monitor baixa a declaração na área do participante.

const TIPOS = certificadosService.TIPOS_DECLARACAO_MONITORIA;
const TIPO = "DECLARACAO_MONITORIA";

const plural = (total, singular, pluralTexto) => `${total} ${total === 1 ? singular : pluralTexto}`;

const listar = asyncHandler(async (req, res) => {
  return res.json(await certificadosService.listarDeclaracoesMonitoria(req.params.edicaoId));
});

const salvarModelo = asyncHandler(async (req, res) => {
  const dados = modeloCertificadoSchema(TIPO).parse(req.body);
  const modelo = await certificadosService.salvarModelo(req.params.edicaoId, TIPO, dados);
  return res.json({ modelo, mensagem: "Modelo da declaração de monitoria salvo." });
});

const previa = asyncHandler(async (req, res) => {
  const dados = modeloCertificadoSchema(TIPO).parse(req.body);
  const buffer = await certificadosService.previa(req.params.edicaoId, TIPO, dados);
  return enviarPdf(res, { buffer, nomeArquivo: "previa-declaracao-de-monitoria.pdf" }, { inline: true });
});

const gerar = asyncHandler(async (req, res) => {
  const { criados, atualizados } = await certificadosService.gerar(req.params.edicaoId, TIPO);
  const partes = [
    plural(criados, "declaração criada", "declarações criadas"),
    ...(atualizados > 0 ? [plural(atualizados, "atualizada", "atualizadas")] : []),
  ];
  return res.json({ criados, atualizados, mensagem: `${partes.join(", ")}.` });
});

const revogar = asyncHandler(async (req, res) => {
  const { motivo } = revogacaoSchema.parse(req.body || {});
  await certificadosService.revogar(req.params.edicaoId, req.params.id, motivo, TIPOS);
  return res.json({ mensagem: "Declaração de monitoria revogada." });
});

const restaurar = asyncHandler(async (req, res) => {
  await certificadosService.restaurar(req.params.edicaoId, req.params.id, TIPOS);
  return res.json({ mensagem: "Declaração de monitoria restaurada." });
});

const revogarEmLote = asyncHandler(async (req, res) => {
  const { ids, motivo } = revogacaoEmLoteSchema.parse(req.body);
  const total = await certificadosService.revogarEmLote(req.params.edicaoId, ids, motivo, TIPOS);
  return res.json({ mensagem: `${plural(total, "declaração revogada", "declarações revogadas")}.` });
});

const pdf = asyncHandler(async (req, res) => {
  return enviarPdf(res, await certificadosService.pdfAdmin(req.params.edicaoId, req.params.id, TIPOS));
});

module.exports = { listar, salvarModelo, previa, gerar, revogar, restaurar, revogarEmLote, pdf };
