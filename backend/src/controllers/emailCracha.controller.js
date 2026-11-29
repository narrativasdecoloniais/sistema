const asyncHandler = require("../utils/asyncHandler");
const prisma = require("../config/prisma");
const envioCrachaService = require("../services/envioCracha.service");
const emailCrachaService = require("../services/emailCracha.service");
const { modeloEmailCrachaSchema, envioCrachaSchema } = require("../validators/emailCracha.validators");

const situacao = asyncHandler(async (req, res) => {
  return res.json(await envioCrachaService.situacao(req.params.edicaoId));
});

const solicitar = asyncHandler(async (req, res) => {
  const dados = envioCrachaSchema.parse(req.body ?? {});
  const { total } = await envioCrachaService.solicitar(req.params.edicaoId, dados);
  return res.status(202).json({
    total,
    mensagem: `Envio iniciado para ${total} ${total === 1 ? "pessoa" : "pessoas"}.`,
  });
});

const retomar = asyncHandler(async (req, res) => {
  const { pendentes } = await envioCrachaService.retomar(req.params.edicaoId);
  return res.status(202).json({ pendentes, mensagem: "Envio retomado." });
});

// edicao.nome alimenta a pré-visualização no admin.
const buscarModelo = asyncHandler(async (req, res) => {
  const [modelo, edicao] = await Promise.all([
    emailCrachaService.buscarModelo(req.params.edicaoId),
    prisma.edicao.findUnique({ where: { id: req.params.edicaoId }, select: { nome: true } }),
  ]);
  return res.json({ modelo, edicao, marcadores: emailCrachaService.MARCADORES });
});

const salvarModelo = asyncHandler(async (req, res) => {
  const dados = modeloEmailCrachaSchema.parse(req.body);
  const modelo = await emailCrachaService.salvarModelo(req.params.edicaoId, dados);
  return res.json({ modelo, mensagem: "Texto do e-mail salvo." });
});

const restaurarModelo = asyncHandler(async (req, res) => {
  const modelo = await emailCrachaService.restaurarPadrao(req.params.edicaoId);
  return res.json({ modelo, mensagem: "Texto padrão restaurado." });
});

const enviarTeste = asyncHandler(async (req, res) => {
  const usuario = await prisma.usuario.findUnique({
    where: { id: req.usuario.id },
    select: { id: true, nome: true, email: true, cpf: true, documentoEstrangeiro: true, pais: true },
  });
  const { agendaDeExemplo } = await envioCrachaService.enviarTeste(req.params.edicaoId, usuario);
  return res.json({
    mensagem: agendaDeExemplo
      ? `E-mail de teste enviado para ${usuario.email}. Como você não tem atividades nesta edição, a agenda do teste é de exemplo.`
      : `E-mail de teste enviado para ${usuario.email}.`,
  });
});

module.exports = { situacao, solicitar, retomar, buscarModelo, salvarModelo, restaurarModelo, enviarTeste };
