const { Router } = require("express");
const atividadesController = require("../controllers/atividades.controller");
const autorizarSecao = require("../middlewares/autorizarSecao");

const router = Router({ mergeParams: true });

router.get("/", autorizarSecao("ATIVIDADES", "PROGRAMACAO"), atividadesController.listar);
router.get("/:id", autorizarSecao("ATIVIDADES", "PROGRAMACAO"), atividadesController.buscarPorId);
router.post("/", autorizarSecao("ATIVIDADES", "PROGRAMACAO"), atividadesController.criar);
router.patch("/:id", autorizarSecao("ATIVIDADES", "PROGRAMACAO"), atividadesController.atualizar);
router.get("/:id/aviso-mudanca", autorizarSecao("ATIVIDADES", "PROGRAMACAO"), atividadesController.resumoAvisoMudanca);
router.post("/:id/aviso-mudanca", autorizarSecao("ATIVIDADES", "PROGRAMACAO"), atividadesController.avisarMudanca);
router.patch("/:id/horario", autorizarSecao("ATIVIDADES", "PROGRAMACAO"), atividadesController.atualizarHorario);
router.post("/:id/duplicar", autorizarSecao("ATIVIDADES", "PROGRAMACAO"), atividadesController.duplicar);
// Mover inscritos mexe nas inscrições, então vale também para quem só tem essa
// seção; excluir a origem junto continua exigindo ATIVIDADES/PROGRAMACAO.
router.post(
  "/:id/transferir-inscritos/previa",
  autorizarSecao("ATIVIDADES", "PROGRAMACAO", "INSCRICOES_ATIVIDADES"),
  atividadesController.previaTransferirInscritos
);
router.post(
  "/:id/transferir-inscritos",
  autorizarSecao("ATIVIDADES", "PROGRAMACAO", "INSCRICOES_ATIVIDADES"),
  atividadesController.transferirInscritos
);
// Lista de espera: consultar quantos cabem e chamar (ex.: depois de aumentar
// as vagas). Mexe em inscrições, então vale também para quem só tem essa seção.
router.get(
  "/:id/lista-espera",
  autorizarSecao("ATIVIDADES", "PROGRAMACAO", "INSCRICOES_ATIVIDADES"),
  atividadesController.listaEsperaDaAtividade
);
router.post(
  "/:id/lista-espera/promover",
  autorizarSecao("ATIVIDADES", "PROGRAMACAO", "INSCRICOES_ATIVIDADES"),
  atividadesController.promoverListaEspera
);
router.delete("/:id", autorizarSecao("ATIVIDADES", "PROGRAMACAO"), atividadesController.excluir);

module.exports = router;
