const asyncHandler = require("../utils/asyncHandler");
const ErroHttp = require("../utils/erroHttp");
const {
  atividadeSchema,
  atividadeHorarioSchema,
  transferirInscritosPreviaSchema,
  transferirInscritosSchema,
  promoverListaEsperaSchema,
  avisoMudancaSchema,
} = require("../validators/atividades.validators");
const transferenciaInscritosService = require("../services/transferenciaInscritos.service");
const promocaoListaEsperaService = require("../services/promocaoListaEspera.service");
const atividadesService = require("../services/atividades.service");
const avisoMudancaService = require("../services/avisoMudancaAtividade.service");
const edicoesService = require("../services/edicoes.service");
const tiposAtividadeService = require("../services/tiposAtividade.service");
const tiposParticipacaoService = require("../services/tiposParticipacao.service");

async function garantirEdicao(edicaoId) {
  const edicao = await edicoesService.buscarPorId(edicaoId);
  if (!edicao) throw new ErroHttp(404, "Edição não encontrada.");
}

async function garantirTipoAtividade(tipoAtividadeId) {
  const tipoAtividade = await tiposAtividadeService.buscarPorId(tipoAtividadeId);
  if (!tipoAtividade) throw new ErroHttp(404, "Tipo de atividade não encontrado.");
}

async function garantirTiposParticipacao(pessoas = []) {
  for (const pessoa of pessoas) {
    if (!pessoa.tipoParticipacaoId) continue;
    const tipoParticipacao = await tiposParticipacaoService.buscarPorId(pessoa.tipoParticipacaoId);
    if (!tipoParticipacao) throw new ErroHttp(404, "Tipo de participação não encontrado.");
  }
}

const listar = asyncHandler(async (req, res) => {
  await garantirEdicao(req.params.edicaoId);
  const atividades = await atividadesService.listarAtividades(req.params.edicaoId);
  return res.json({ atividades });
});

const buscarPorId = asyncHandler(async (req, res) => {
  await garantirEdicao(req.params.edicaoId);
  const atividade = await atividadesService.buscarPorId(req.params.edicaoId, req.params.id);
  if (!atividade) throw new ErroHttp(404, "Atividade não encontrada.");
  return res.json({ atividade });
});

const criar = asyncHandler(async (req, res) => {
  await garantirEdicao(req.params.edicaoId);
  const dados = atividadeSchema.parse(req.body);
  await garantirTipoAtividade(dados.tipoAtividadeId);
  await garantirTiposParticipacao(dados.pessoas);
  const atividade = await atividadesService.criarAtividade(req.params.edicaoId, dados);
  return res.status(201).json({ atividade });
});

const atualizar = asyncHandler(async (req, res) => {
  await garantirEdicao(req.params.edicaoId);
  const existente = await atividadesService.buscarPorId(req.params.edicaoId, req.params.id);
  if (!existente) throw new ErroHttp(404, "Atividade não encontrada.");
  const dados = atividadeSchema.parse(req.body);
  await garantirTipoAtividade(dados.tipoAtividadeId);
  await garantirTiposParticipacao(dados.pessoas);
  const atividade = await atividadesService.atualizarAtividade(req.params.id, dados);
  return res.json({ atividade });
});

const atualizarHorario = asyncHandler(async (req, res) => {
  await garantirEdicao(req.params.edicaoId);
  const existente = await atividadesService.buscarPorId(req.params.edicaoId, req.params.id);
  if (!existente) throw new ErroHttp(404, "Atividade não encontrada.");
  const dados = atividadeHorarioSchema.parse(req.body);
  const atividade = await atividadesService.atualizarHorario(req.params.id, dados);
  return res.json({ atividade });
});

const excluir = asyncHandler(async (req, res) => {
  await garantirEdicao(req.params.edicaoId);
  const existente = await atividadesService.buscarPorId(req.params.edicaoId, req.params.id);
  if (!existente) throw new ErroHttp(404, "Atividade não encontrada.");
  await atividadesService.excluirAtividade(req.params.id);
  return res.json({ mensagem: "Atividade excluída com sucesso." });
});

const duplicar = asyncHandler(async (req, res) => {
  await garantirEdicao(req.params.edicaoId);
  const existente = await atividadesService.buscarPorId(req.params.edicaoId, req.params.id);
  if (!existente) throw new ErroHttp(404, "Atividade não encontrada.");
  const dados = atividadeHorarioSchema.parse(req.body);
  const atividade = await atividadesService.duplicarAtividade(req.params.edicaoId, existente, dados);
  return res.status(201).json({ atividade });
});

const previaTransferirInscritos = asyncHandler(async (req, res) => {
  await garantirEdicao(req.params.edicaoId);
  const { destinoId, inscricaoIds } = transferirInscritosPreviaSchema.parse(req.body);
  const previa = await transferenciaInscritosService.previa(
    req.params.edicaoId,
    req.params.id,
    destinoId,
    inscricaoIds
  );
  return res.json({ previa });
});

const transferirInscritos = asyncHandler(async (req, res) => {
  await garantirEdicao(req.params.edicaoId);
  const { destinoId, ...opcoes } = transferirInscritosSchema.parse(req.body);
  if (opcoes.excluirOrigem) {
    // A rota também libera quem só tem "Inscrições em atividades"; excluir a
    // atividade continua exigindo a permissão de Atividades/Programação.
    const { papeis = [], acessoCompleto, secoesPermitidas = [] } = req.usuario || {};
    const podeExcluir =
      papeis.includes("ADMIN") ||
      (papeis.includes("ORGANIZADOR") &&
        (acessoCompleto || ["ATIVIDADES", "PROGRAMACAO"].some((secao) => secoesPermitidas.includes(secao))));
    if (!podeExcluir) throw new ErroHttp(403, "Você não tem permissão para excluir atividades.");
  }
  const resultado = await transferenciaInscritosService.transferir(
    req.params.edicaoId,
    req.params.id,
    destinoId,
    opcoes
  );
  return res.json({ resultado });
});

const listaEsperaDaAtividade = asyncHandler(async (req, res) => {
  await garantirEdicao(req.params.edicaoId);
  const resumo = await promocaoListaEsperaService.resumoDaAtividade(req.params.edicaoId, req.params.id);
  return res.json({ listaEspera: resumo });
});

const promoverListaEspera = asyncHandler(async (req, res) => {
  await garantirEdicao(req.params.edicaoId);
  const opcoes = promoverListaEsperaSchema.parse(req.body);
  const resultado = await promocaoListaEsperaService.promoverDaAtividade(
    req.params.edicaoId,
    req.params.id,
    opcoes
  );
  return res.json({ resultado });
});

const resumoAvisoMudanca = asyncHandler(async (req, res) => {
  await garantirEdicao(req.params.edicaoId);
  const resumo = await avisoMudancaService.resumo(req.params.edicaoId, req.params.id);
  return res.json({ resumo });
});

const avisarMudanca = asyncHandler(async (req, res) => {
  await garantirEdicao(req.params.edicaoId);
  const dados = avisoMudancaSchema.parse(req.body);
  const resultado = await avisoMudancaService.enviar(req.params.edicaoId, req.params.id, dados);
  return res.json({ resultado });
});

module.exports = {
  resumoAvisoMudanca,
  avisarMudanca,
  listaEsperaDaAtividade,
  promoverListaEspera,
  listar,
  buscarPorId,
  criar,
  atualizar,
  atualizarHorario,
  duplicar,
  excluir,
  previaTransferirInscritos,
  transferirInscritos,
};
