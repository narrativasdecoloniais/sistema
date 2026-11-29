const { Router } = require("express");
const edicoesController = require("../controllers/edicoes.controller");
const atividadesRoutes = require("./atividades.routes");
const gruposConteudoRoutes = require("./gruposConteudo.routes");
const inscricoesEdicaoRoutes = require("./inscricoesEdicao.routes");
const inscricoesAtividadeRoutes = require("./inscricoesAtividade.routes");
const modalidadesSubmissaoRoutes = require("./modalidadesSubmissao.routes");
const submissoesAdminRoutes = require("./submissoesAdmin.routes");
const coautoresAdminRoutes = require("./coautoresAdmin.routes");
const avaliacoesAdminRoutes = require("./avaliacoesAdmin.routes");
const resultadoSubmissoesRoutes = require("./resultadoSubmissoes.routes");
const apresentacaoSubmissoesRoutes = require("./apresentacaoSubmissoes.routes");
const usuariosEdicaoRoutes = require("./usuariosEdicao.routes");
const monitoriaRoutes = require("./monitoria.routes");
const declaracoesMonitoriaRoutes = require("./declaracoesMonitoria.routes");
const credenciamentoRoutes = require("./credenciamento.routes");
const emailCrachaRoutes = require("./emailCracha.routes");
const anaisRoutes = require("./anais.routes");
const certificadosRoutes = require("./certificados.routes");
const cartasAceiteRoutes = require("./cartasAceite.routes");
const autenticar = require("../middlewares/autenticar");
const autorizar = require("../middlewares/autorizar");
const autorizarSecao = require("../middlewares/autorizarSecao");

const router = Router();

router.use(autenticar);

// GET não tem seção única: é a base do dashboard "Início" e pré-requisito
// de qualquer sub-tela da edição — fica aberto a qualquer ADMIN/ORGANIZADOR e,
// só da edição deles, a monitores com alguma seção liberada (o controller
// filtra a lista e esconde o token de credenciamento).
router.get("/", edicoesController.listar);
router.get("/:id", edicoesController.buscarPorId);
router.post("/", autorizar("ADMIN"), edicoesController.criar);
// Atende duas telas do menu (Configurações > Evento e Página do evento),
// ambas salvando no mesmo PATCH /edicoes/:id.
router.patch("/:id", autorizarSecao("CONFIGURACOES_EVENTO", "PAGINA_EVENTO"), edicoesController.atualizar);
router.delete("/:id", autorizar("ADMIN"), edicoesController.excluir);

router.use("/:edicaoId/atividades", atividadesRoutes);
router.use("/:edicaoId/grupos-conteudo", gruposConteudoRoutes);
router.use("/:edicaoId/inscricoes-gerais", inscricoesEdicaoRoutes);
router.use("/:edicaoId/inscricoes-atividades", inscricoesAtividadeRoutes);
router.use("/:edicaoId/modalidades-submissao", modalidadesSubmissaoRoutes);
router.use("/:edicaoId/submissoes", submissoesAdminRoutes);
router.use("/:edicaoId/coautores", coautoresAdminRoutes);
router.use("/:edicaoId/avaliacoes", avaliacoesAdminRoutes);
router.use("/:edicaoId/resultado", resultadoSubmissoesRoutes);
router.use("/:edicaoId/apresentacao", apresentacaoSubmissoesRoutes);
router.use("/:edicaoId/usuarios", usuariosEdicaoRoutes);
router.use("/:edicaoId/monitoria", monitoriaRoutes);
router.use("/:edicaoId/declaracoes-monitoria", declaracoesMonitoriaRoutes);
router.use("/:edicaoId/credenciamento", credenciamentoRoutes);
router.use("/:edicaoId/emails-cracha", emailCrachaRoutes);
router.use("/:edicaoId/anais", anaisRoutes);
router.use("/:edicaoId/certificados", certificadosRoutes);
router.use("/:edicaoId/cartas-aceite", cartasAceiteRoutes);

module.exports = router;
