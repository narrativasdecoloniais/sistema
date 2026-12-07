const express = require("express");
const periodicoAnaisController = require("../controllers/periodicoAnais.controller");
const autenticar = require("../middlewares/autenticar");
const autorizarSecao = require("../middlewares/autorizarSecao");

const router = express.Router();

// Periódico dos Anais e volumes anteriores: vale para todas as edições, então
// a rota não é de uma edição — quem tem a seção Publicação (admin ou
// organizador); monitores não, porque o acesso deles é sempre por edição.
router.use(autenticar, autorizarSecao("SUBMISSOES_PUBLICACAO"));

router.get("/", periodicoAnaisController.painel);
router.put("/", periodicoAnaisController.salvarPeriodico);
router.post("/volumes", periodicoAnaisController.criarVolume);
router.put("/volumes/:id", periodicoAnaisController.atualizarVolume);
router.delete("/volumes/:id", periodicoAnaisController.excluirVolume);
// Corpo binário: o PDF inteiro (os Anais antigos passam de 15 MB).
router.put(
  "/volumes/:id/pdf",
  express.raw({ type: "application/pdf", limit: "100mb" }),
  periodicoAnaisController.enviarPdf
);

module.exports = router;
