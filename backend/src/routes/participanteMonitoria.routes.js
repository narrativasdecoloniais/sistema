const { Router } = require("express");
const participanteMonitoriaController = require("../controllers/participanteMonitoria.controller");
const { limitadorPorUsuario } = require("../middlewares/rateLimiter");

const router = Router();

router.get("/:edicaoId", participanteMonitoriaController.buscar);
router.put("/:edicaoId", participanteMonitoriaController.salvar);
router.delete("/:edicaoId", participanteMonitoriaController.cancelar);
// Declaração de seleção na monitoria (PDF gerado na hora).
router.get("/:edicaoId/declaracao", limitadorPorUsuario, participanteMonitoriaController.declaracao);

module.exports = router;
