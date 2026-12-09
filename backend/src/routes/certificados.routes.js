const { Router } = require("express");
const certificadosController = require("../controllers/certificados.controller");
const autorizarSecao = require("../middlewares/autorizarSecao");

const router = Router({ mergeParams: true });

router.use(autorizarSecao("CERTIFICADOS"));

router.get("/", certificadosController.listar);
router.put("/modelos/:tipo", certificadosController.salvarModelo);
router.post("/modelos/:tipo/previa", certificadosController.previa);
router.post("/modelos/:tipo/gerar", certificadosController.gerar);
router.patch("/modelos/:tipo/liberacao", certificadosController.definirLiberacao);
router.put("/layout/:orientacao", certificadosController.salvarLayout);
router.post("/layout/:orientacao/previa", certificadosController.previaLayout);
router.put("/criterio-presenca", certificadosController.salvarCriterioPresenca);
router.put("/minimo-avaliacoes", certificadosController.salvarMinimoAvaliacoes);
router.post("/manual", certificadosController.incluirManual);
router.post("/categorias", certificadosController.criarCategoria);
router.put("/categorias/:id", certificadosController.renomearCategoria);
router.delete("/categorias/:id", certificadosController.excluirCategoria);
router.get("/equipe/candidatos-gestao", certificadosController.candidatosEquipeGestao);
router.post("/equipe/importacao", certificadosController.importarMembrosEquipe);
router.post("/equipe", certificadosController.salvarMembroEquipe);
router.put("/equipe/:id", certificadosController.salvarMembroEquipe);
router.delete("/equipe/:id", certificadosController.excluirMembroEquipe);
router.patch("/convidados/:id", certificadosController.atualizarConvidado);
router.post("/convidados/:id/sugestao", certificadosController.decidirSugestaoConvidado);
router.post("/envio-email", certificadosController.enviarPorEmail);
router.post("/envio-email/retomar", certificadosController.retomarEnvioEmail);
router.post("/zip", certificadosController.baixarZip);
router.post("/revogacao-em-lote", certificadosController.revogarEmLote);
router.post("/:id/revogar", certificadosController.revogar);
router.post("/:id/restaurar", certificadosController.restaurar);
router.get("/:id/pdf", certificadosController.pdf);

module.exports = router;
