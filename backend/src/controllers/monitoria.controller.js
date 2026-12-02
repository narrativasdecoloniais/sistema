const asyncHandler = require("../utils/asyncHandler");
const {
  configuracaoMonitoriaSchema,
  acessoMonitoresSchema,
  decisaoMonitoriaSchema,
  decisaoEmLoteSchema,
} = require("../validators/monitoria.validators");
const monitoriaService = require("../services/monitoria.service");
const presencaMonitoriaService = require("../services/presencaMonitoria.service");
const { conferenciaPresencaSchema, presencaManualSchema } = require("../validators/monitoria.validators");

const listar = asyncHandler(async (req, res) => {
  const dados = await monitoriaService.listar(req.params.edicaoId);
  return res.json(dados);
});

const definirAcessoMonitores = asyncHandler(async (req, res) => {
  const { secoes } = acessoMonitoresSchema.parse(req.body);
  const edicao = await monitoriaService.definirAcessoMonitores(req.params.edicaoId, secoes);
  console.log(`[monitoria] ${req.usuario.id} definiu o acesso dos monitores da edição ${req.params.edicaoId}: ${secoes.join(",") || "nenhum"}`);
  return res.json({ edicao });
});

const atualizarConfiguracao = asyncHandler(async (req, res) => {
  const dados = configuracaoMonitoriaSchema.parse(req.body);
  const edicao = await monitoriaService.atualizarConfiguracao(req.params.edicaoId, dados);
  return res.json({ edicao, mensagem: "Configurações da monitoria salvas." });
});

const definirStatus = asyncHandler(async (req, res) => {
  const dados = decisaoMonitoriaSchema.parse(req.body);
  const inscricao = await monitoriaService.definirStatus(req.params.edicaoId, req.params.id, dados);
  return res.json({ inscricao, mensagem: "Situação atualizada." });
});

const definirStatusEmLote = asyncHandler(async (req, res) => {
  const { ids, status } = decisaoEmLoteSchema.parse(req.body);
  const total = await monitoriaService.definirStatusEmLote(req.params.edicaoId, ids, status);
  return res.json({ mensagem: `${total} ${total === 1 ? "inscrição atualizada" : "inscrições atualizadas"}.` });
});

const incluir = asyncHandler(async (req, res) => {
  const inscricao = await monitoriaService.incluir(req.params.edicaoId, req.body, req.usuario.id);
  return res.status(201).json({ inscricao, mensagem: "Monitor(a) incluído(a)." });
});

const urlAutorizacao = asyncHandler(async (req, res) => {
  const url = await monitoriaService.urlAutorizacao(req.params.edicaoId, req.params.id);
  return res.json({ url });
});

const divulgar = asyncHandler(async (req, res) => {
  await monitoriaService.divulgar(req.params.edicaoId);
  return res.json({ mensagem: "Resultado divulgado. Os e-mails estão sendo enviados em segundo plano." });
});

const reenviarPendentes = asyncHandler(async (req, res) => {
  await monitoriaService.reenviarPendentes(req.params.edicaoId);
  return res.json({ mensagem: "Envio dos e-mails pendentes iniciado." });
});

const listarPresenca = asyncHandler(async (req, res) => {
  return res.json(await presencaMonitoriaService.listar(req.params.edicaoId));
});

const conferirPresenca = asyncHandler(async (req, res) => {
  const { itens, validado, observacao } = conferenciaPresencaSchema.parse(req.body);
  await presencaMonitoriaService.conferir(req.params.edicaoId, itens, validado, observacao, req.usuario.id);
  return res.json({ mensagem: validado ? "Presença validada." : "Presença marcada como não validada." });
});

const registrarPresencaManual = asyncHandler(async (req, res) => {
  const dados = presencaManualSchema.parse(req.body);
  await presencaMonitoriaService.registrarManual(req.params.edicaoId, dados, req.usuario.id);
  return res.status(201).json({ mensagem: "Entrada registrada." });
});

const removerPresenca = asyncHandler(async (req, res) => {
  await presencaMonitoriaService.remover(req.params.edicaoId, req.params.id);
  return res.json({ mensagem: "Entrada removida." });
});

module.exports = {
  listarPresenca,
  conferirPresenca,
  registrarPresencaManual,
  removerPresenca,
  listar,
  atualizarConfiguracao,
  definirAcessoMonitores,
  definirStatus,
  definirStatusEmLote,
  incluir,
  urlAutorizacao,
  divulgar,
  reenviarPendentes,
};
