const asyncHandler = require("../utils/asyncHandler");
const monitoriaService = require("../services/monitoria.service");
const presencaMonitoriaService = require("../services/presencaMonitoria.service");
const certificadosService = require("../services/certificados.service");
const { enviarPdf } = require("./certificados.controller");

const presenca = asyncHandler(async (req, res) => {
  return res.json(await presencaMonitoriaService.minhaPresenca(req.usuario.id, req.params.edicaoId));
});

const registrarPresenca = asyncHandler(async (req, res) => {
  const resultado = await presencaMonitoriaService.registrar(req.usuario.id, req.params.edicaoId, req.body);
  return res.status(201).json({ ...resultado, mensagem: "Entrada registrada." });
});

const buscar = asyncHandler(async (req, res) => {
  const estado = await monitoriaService.buscarMinha(req.usuario.id, req.params.edicaoId);
  return res.json(estado);
});

// A validação depende da edição (catálogo de funções, data do evento), por
// isso o corpo vai cru pro service, que monta o schema.
const salvar = asyncHandler(async (req, res) => {
  const { inscricao, criada } = await monitoriaService.salvar(req.usuario.id, req.params.edicaoId, req.body);
  return res.status(criada ? 201 : 200).json({ inscricao });
});

const cancelar = asyncHandler(async (req, res) => {
  const inscricao = await monitoriaService.cancelar(req.usuario.id, req.params.edicaoId);
  return res.json({ inscricao });
});

// Declaração de que a pessoa foi selecionada como monitora, para ela
// apresentar onde precisar. Criada na hora do download, se ainda não
// existir (certificados.service.js).
const declaracao = asyncHandler(async (req, res) => {
  const pdf = await certificadosService.pdfDeclaracaoMonitoria(req.usuario.id, req.params.edicaoId);
  return enviarPdf(res, pdf);
});

module.exports = { presenca, registrarPresenca, buscar, salvar, cancelar, declaracao };
