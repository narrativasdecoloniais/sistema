const prisma = require("../config/prisma");
const inscricoesService = require("./inscricoes.service");
const { projetarOrdemApresentacao } = require("../utils/ordemApresentacao");

// Agenda de uma pessoa numa edição: inscrições em atividades (confirmadas e em
// lista de espera) + apresentações de trabalho. É o insumo de
// email.service.js#blocoAgendaHtml, usado no comprovante de inscrição e no
// e-mail do crachá.
//
// As regras de divulgação da apresentação ficam num lugar só: nada antes de
// Edicao.apresentacaoPublicadaEm, e a ordem só aparece com
// Edicao.apresentacaoComOrdem (projetarOrdemApresentacao).

const STATUS_NA_AGENDA = ["CONFIRMADA", "LISTA_ESPERA"];

const CAMPOS_ATIVIDADE_AGENDA = {
  id: true,
  nome: true,
  local: true,
  inicioAtividade: true,
  fimAtividade: true,
  destaque: true,
  destaqueLocais: true,
};

// Caminho de uma pessoa (comprovante de inscrição, envio de teste): reusa a
// consulta que a área do participante já faz.
async function montarAgendaDeUm(usuarioId, edicao) {
  if (!edicao) return { inscricoesAtividade: [], apresentacoes: [] };

  const [{ inscricoesAtividade }, apresentacoes] = await Promise.all([
    inscricoesService.buscarInscricaoCompleta(edicao.id, usuarioId),
    listarApresentacoesDe([usuarioId], edicao).then((mapa) => mapa.get(usuarioId) || []),
  ]);

  return {
    inscricoesAtividade: inscricoesAtividade.filter((inscricao) => STATUS_NA_AGENDA.includes(inscricao.status)),
    apresentacoes,
  };
}

// Apresentações de várias pessoas numa consulta. Um trabalho com vários autores
// entra na agenda de cada um deles, então o fan-out é por autores[].usuarioId.
async function listarApresentacoesDe(usuarioIds, edicao) {
  const porUsuario = new Map();
  if (!edicao?.apresentacaoPublicadaEm || usuarioIds.length === 0) return porUsuario;

  const submissoes = await prisma.submissao.findMany({
    where: {
      edicaoId: edicao.id,
      atividadeApresentacaoId: { not: null },
      autores: { some: { usuarioId: { in: usuarioIds } } },
    },
    select: {
      id: true,
      titulo: true,
      ordemApresentacao: true,
      atividadeApresentacao: {
        select: { nome: true, local: true, inicioAtividade: true, fimAtividade: true },
      },
      autores: { select: { usuarioId: true } },
    },
  });

  const interessados = new Set(usuarioIds);
  for (const submissao of submissoes) {
    const { autores, ...trabalho } = submissao;
    for (const autor of autores) {
      if (!autor.usuarioId || !interessados.has(autor.usuarioId)) continue;
      if (!porUsuario.has(autor.usuarioId)) porUsuario.set(autor.usuarioId, []);
      porUsuario.get(autor.usuarioId).push(trabalho);
    }
  }

  // A ordem (ou a ausência dela) é decidida por pessoa, depois do agrupamento.
  for (const [usuarioId, trabalhos] of porUsuario) {
    porUsuario.set(
      usuarioId,
      projetarOrdemApresentacao(trabalhos, edicao).sort(
        (a, b) =>
          new Date(a.atividadeApresentacao.inicioAtividade) - new Date(b.atividadeApresentacao.inicioAtividade) ||
          (a.ordemApresentacao ?? 0) - (b.ordemApresentacao ?? 0)
      )
    );
  }
  return porUsuario;
}

// Caminho do envio em massa: três consultas para a edição inteira, em vez de
// duas por destinatário. Devolve Map<usuarioId, { inscricoesAtividade, apresentacoes }>.
async function montarAgendasEmLote(usuarioIds, edicao) {
  const agendas = new Map();
  if (usuarioIds.length === 0) return agendas;
  for (const usuarioId of usuarioIds) agendas.set(usuarioId, { inscricoesAtividade: [], apresentacoes: [] });

  const [inscricoes, apresentacoes] = await Promise.all([
    prisma.inscricaoAtividade.findMany({
      where: {
        usuarioId: { in: usuarioIds },
        status: { in: STATUS_NA_AGENDA },
        atividade: { edicaoId: edicao.id },
      },
      include: { atividade: { select: CAMPOS_ATIVIDADE_AGENDA } },
      orderBy: { atividade: { inicioAtividade: "asc" } },
    }),
    listarApresentacoesDe(usuarioIds, edicao),
  ]);

  for (const inscricao of inscricoes) {
    agendas.get(inscricao.usuarioId)?.inscricoesAtividade.push(inscricao);
  }
  for (const [usuarioId, trabalhos] of apresentacoes) {
    const agenda = agendas.get(usuarioId);
    if (agenda) agenda.apresentacoes = trabalhos;
  }
  return agendas;
}

module.exports = { montarAgendaDeUm, montarAgendasEmLote, listarApresentacoesDe, CAMPOS_ATIVIDADE_AGENDA };
