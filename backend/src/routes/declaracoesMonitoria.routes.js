const { Router } = require("express");
const declaracoesMonitoriaController = require("../controllers/declaracoesMonitoria.controller");
const autorizarSecao = require("../middlewares/autorizarSecao");

const router = Router({ mergeParams: true });

// Mesma permissão da Monitoria — a declaração sai da seleção dos monitores.
router.use(autorizarSecao("MONITORIA"));

router.get("/", declaracoesMonitoriaController.listar);
router.put("/modelo", declaracoesMonitoriaController.salvarModelo);
router.post("/modelo/previa", declaracoesMonitoriaController.previa);
router.post("/gerar", declaracoesMonitoriaController.gerar);
router.post("/revogacao-em-lote", declaracoesMonitoriaController.revogarEmLote);
router.post("/:id/revogar", declaracoesMonitoriaController.revogar);
router.post("/:id/restaurar", declaracoesMonitoriaController.restaurar);
router.get("/:id/pdf", declaracoesMonitoriaController.pdf);

module.exports = router;
