const { Router } = require("express");
const controller = require("../controllers/emailCracha.controller");
const autorizarSecao = require("../middlewares/autorizarSecao");

const router = Router({ mergeParams: true });

// O crachá virtual e o seu QR pertencem ao Credenciamento — mesma seção da
// tela onde o envio é disparado.
router.use(autorizarSecao("CREDENCIAMENTO"));

router.get("/", controller.situacao);
router.post("/envios", controller.solicitar);
router.post("/retomar", controller.retomar);
router.get("/modelo", controller.buscarModelo);
router.put("/modelo", controller.salvarModelo);
router.delete("/modelo", controller.restaurarModelo);
router.post("/modelo/teste", controller.enviarTeste);

module.exports = router;
