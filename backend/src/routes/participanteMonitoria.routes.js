const { Router } = require("express");
const participanteMonitoriaController = require("../controllers/participanteMonitoria.controller");
const { limitadorPorUsuario } = require("../middlewares/rateLimiter");

const router = Router();

// Presença dos monitores: coordenadas validadas no servidor, limite por usuário
// (no evento todos compartilham a mesma rede, então nada por IP).
router.get("/:edicaoId/presenca", participanteMonitoriaController.presenca);
router.post("/:edicaoId/presenca", limitadorPorUsuario, participanteMonitoriaController.registrarPresenca);
router.get("/:edicaoId", participanteMonitoriaController.buscar);
router.put("/:edicaoId", participanteMonitoriaController.salvar);
router.delete("/:edicaoId", participanteMonitoriaController.cancelar);
// Declaração de seleção na monitoria (PDF gerado na hora).
router.get("/:edicaoId/declaracao", limitadorPorUsuario, participanteMonitoriaController.declaracao);

module.exports = router;
