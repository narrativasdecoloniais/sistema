const {
  formatarPeriodo,
  romano,
  juntarLista,
  formatarDocumento,
  formatarDataLongaBrasilia,
} = require("../utils/marcadoresCertificado");
const presencaMonitoriaService = require("./presencaMonitoria.service");
const { SELECT_CRITERIO_CARTA, filtroCartaAceite } = require("../utils/criterioCartaAceite");

// Quem tem direito a cada tipo de certificado numa edição, e o snapshot dos
// marcadores (Certificado.dados) de cada um. Cada item devolvido tem a chave
// que identifica o certificado entre uma geração e outra (ver
// Certificado.chave no schema).

const CAMPOS_EDICAO = {
  id: true,
  nome: true,
  numero: true,
  dataInicio: true,
  dataFim: true,
  local: true,
  cidade: true,
  estado: true,
  cargaHorariaTotal: true,
  resultadoDivulgadoEm: true,
  resultadoMonitoriaDivulgadoEm: true,
  certificadoPresencaCriterio: true,
  certificadoAvaliadorMinimo: true,
  ...SELECT_CRITERIO_CARTA,
};

const CAMPOS_USUARIO = {
  id: true,
  nome: true,
  cpf: true,
  documentoEstrangeiro: true,
  pais: true,
  ativo: true,
  anonimizadoEm: true,
};

// Mesmo critério da lista pública de aprovados (publico.controller.js):
// ressalvas/formatação só com a correção concluída.
const FILTRO_APROVADO = [
  { decisaoFinal: "APROVADO" },
  { decisaoFinal: { in: ["APROVADO_COM_RESSALVAS", "APROVADO_FORMATACAO"] }, statusCorrecao: "CONCLUIDA" },
];

const chaveUsuario = (usuarioId) => `u:${usuarioId}`;
const chavePresenca = (usuarioId, atividadeId) => `u:${usuarioId}:a:${atividadeId}`;
const chaveAutoria = (submissaoAutorId) => `sa:${submissaoAutorId}`;
const chaveAtuacao = (atividadePessoaId) => `ap:${atividadePessoaId}`;
const chaveEquipe = (membroEquipeId) => `me:${membroEquipeId}`;
const chaveCartaAceite = (submissaoId) => `s:${submissaoId}`;

function contaValida(usuario) {
  return Boolean(usuario && usuario.ativo && !usuario.anonimizadoEm);
}

function dadosEdicao(edicao) {
  return {
    edicao: edicao.nome,
    numeroEdicao: romano(edicao.numero),
    periodoEvento: formatarPeriodo(edicao.dataInicio, edicao.dataFim),
    local: edicao.local || "",
    cidade: [edicao.cidade, edicao.estado].filter(Boolean).join("/"),
  };
}

function dadosPessoa(usuario, nomeAlternativo = "") {
  return { nome: usuario?.nome || nomeAlternativo, documento: formatarDocumento(usuario) };
}

function dadosAtividade(atividade) {
  return {
    atividade: atividade.nome,
    tipoAtividade: atividade.tipoAtividade?.nome || "",
    dataAtividade: formatarPeriodo(atividade.inicioAtividade, atividade.fimAtividade),
  };
}

const INCLUDE_ATIVIDADE = {
  select: { id: true, nome: true, cargaHoraria: true, inicioAtividade: true, fimAtividade: true, tipoAtividade: { select: { nome: true } } },
};

// ---------------------------------------------------------------------------
// Por tipo
// ---------------------------------------------------------------------------

async function participacaoEvento(db, edicao) {
  const inscricoes = await db.inscricaoEdicao.findMany({
    where: { edicaoId: edicao.id, credenciadoEm: { not: null } },
    select: { usuario: { select: CAMPOS_USUARIO } },
  });
  const validas = inscricoes.filter((i) => contaValida(i.usuario));
  const atividades = await atividadesDoVerso(db, edicao);
  return validas.map(({ usuario }) => itemParticipacao(edicao, usuario, atividades.get(usuario.id)));
}

// Verso do certificado de participação: as atividades em que a pessoa tem
// direito ao certificado de presença, pelo mesmo critério da edição
// (filtroPresencaAtividade), em ordem cronológica. usuarioId restringe a uma
// pessoa (inclusão manual). Devolve Map usuarioId → lista.
async function atividadesDoVerso(db, edicao, usuarioId = null) {
  const inscricoes = await db.inscricaoAtividade.findMany({
    where: {
      atividade: { edicaoId: edicao.id },
      ...(usuarioId ? { usuarioId } : {}),
      ...filtroPresencaAtividade(edicao),
    },
    select: { usuarioId: true, atividade: INCLUDE_ATIVIDADE },
    orderBy: [{ atividade: { inicioAtividade: "asc" } }, { atividade: { nome: "asc" } }],
  });
  const porUsuario = new Map();
  for (const { usuarioId: id, atividade } of inscricoes) {
    if (!porUsuario.has(id)) porUsuario.set(id, []);
    porUsuario.get(id).push({ ...dadosAtividade(atividade), cargaHoraria: atividade.cargaHoraria ?? null });
  }
  return porUsuario;
}

function itemParticipacao(edicao, usuario, atividades = []) {
  return {
    chave: chaveUsuario(usuario.id),
    usuarioId: usuario.id,
    dados: {
      ...dadosEdicao(edicao),
      ...dadosPessoa(usuario),
      cargaHoraria: edicao.cargaHorariaTotal ?? null,
      atividades,
      // "Quem recebe" com que as atividades foram escolhidas (título do verso).
      criterioAtividades: edicao.certificadoPresencaCriterio,
    },
  };
}

// Critério da edição (Edicao.certificadoPresencaCriterio): só quem teve a
// presença registrada na atividade, ou todo inscrito nela — confirmado ou em
// lista de espera — que se credenciou no evento (quem tem presença registrada
// entra nos dois, porque a presença também credencia).
const CRITERIOS_PRESENCA = ["PRESENCA_NA_ATIVIDADE", "INSCRITOS_CREDENCIADOS"];

function filtroPresencaAtividade(edicao) {
  if (edicao.certificadoPresencaCriterio !== "INSCRITOS_CREDENCIADOS") return { presencaEm: { not: null } };
  return {
    OR: [
      { presencaEm: { not: null } },
      { usuario: { inscricoesEdicao: { some: { edicaoId: edicao.id, credenciadoEm: { not: null } } } } },
    ],
  };
}

async function presencaAtividade(db, edicao) {
  const inscricoes = await db.inscricaoAtividade.findMany({
    where: { atividade: { edicaoId: edicao.id }, ...filtroPresencaAtividade(edicao) },
    select: { usuario: { select: CAMPOS_USUARIO }, atividade: INCLUDE_ATIVIDADE },
  });
  return inscricoes
    .filter((i) => contaValida(i.usuario))
    .map(({ usuario, atividade }) => itemPresenca(edicao, usuario, atividade));
}

function itemPresenca(edicao, usuario, atividade) {
  return {
    chave: chavePresenca(usuario.id, atividade.id),
    usuarioId: usuario.id,
    atividadeId: atividade.id,
    dados: {
      ...dadosEdicao(edicao),
      ...dadosPessoa(usuario),
      ...dadosAtividade(atividade),
      cargaHoraria: atividade.cargaHoraria ?? null,
    },
  };
}

// Um certificado por autor/coautor de trabalho aprovado e já vinculado a uma
// atividade de apresentação — inclusive quem não tem conta (fica sem
// usuarioId até se cadastrar; a autoria é associada pelo e-mail).
async function apresentacaoTrabalho(db, edicao) {
  const submissoes = await db.submissao.findMany({
    where: { edicaoId: edicao.id, atividadeApresentacaoId: { not: null }, OR: FILTRO_APROVADO },
    select: {
      titulo: true,
      modalidadeSubmissao: { select: { nome: true } },
      areaSubmissao: { select: { titulo: true } },
      atividadeApresentacao: INCLUDE_ATIVIDADE,
      autores: {
        select: { id: true, nome: true, usuario: { select: CAMPOS_USUARIO } },
        orderBy: { ordem: "asc" },
      },
    },
  });

  const itens = [];
  for (const submissao of submissoes) {
    const autores = juntarLista(submissao.autores.map((a) => (contaValida(a.usuario) ? a.usuario.nome : a.nome)));
    for (const autor of submissao.autores) {
      if (autor.usuario && !contaValida(autor.usuario)) continue;
      const usuario = autor.usuario || null;
      itens.push({
        chave: chaveAutoria(autor.id),
        usuarioId: usuario?.id || null,
        submissaoAutorId: autor.id,
        atividadeId: submissao.atividadeApresentacao.id,
        dados: {
          ...dadosEdicao(edicao),
          ...dadosPessoa(usuario, autor.nome),
          titulo: submissao.titulo,
          autores,
          modalidade: submissao.modalidadeSubmissao?.nome || "",
          area: submissao.areaSubmissao?.titulo || "",
          atividade: submissao.atividadeApresentacao.nome,
          cargaHoraria: submissao.atividadeApresentacao.cargaHoraria ?? null,
        },
      });
    }
  }
  return itens;
}

// Quem tem ao menos Edicao.certificadoAvaliadorMinimo decisões registradas
// (0 = todo avaliador cadastrado na edição). A inclusão manual (usuarioId)
// ignora o mínimo.
async function avaliador(db, edicao, { usuarioId } = {}) {
  const minimo = edicao.certificadoAvaliadorMinimo ?? 1;
  const avaliadores = await db.avaliadorEdicao.findMany({
    where: { edicaoId: edicao.id, ...(usuarioId ? { usuarioId } : {}) },
    select: {
      usuario: { select: CAMPOS_USUARIO },
      areas: { select: { titulo: true }, orderBy: { ordem: "asc" } },
      _count: { select: { atribuicoes: { where: { decisao: { not: null } } } } },
    },
  });
  return avaliadores
    .filter((a) => contaValida(a.usuario) && (usuarioId || a._count.atribuicoes >= minimo))
    .map((a) => itemAvaliador(edicao, a.usuario, a));
}

function itemAvaliador(edicao, usuario, vinculo) {
  return {
    chave: chaveUsuario(usuario.id),
    usuarioId: usuario.id,
    dados: {
      ...dadosEdicao(edicao),
      ...dadosPessoa(usuario),
      trabalhosAvaliados: String(vinculo?._count?.atribuicoes ?? 0),
      areas: juntarLista((vinculo?.areas || []).map((a) => a.titulo)),
      cargaHoraria: null,
    },
  };
}

// Com a presença configurada na edição, vale a decisão da coordenação por
// monitor (InscricaoMonitoria.presencaCumprida): "cumpriu" entra, "não
// cumpriu" fica de fora e, ainda a decidir, entra quem tem ao menos um dia
// validado (a regra de antes da decisão). Os dias validados vão no marcador
// {{diasPresenca}} — aprovado sem nenhum dia validado, valem todos os dias do
// evento. Sem configuração vale a regra antiga (todo SELECIONADO).
async function monitor(db, edicao) {
  const config = await db.edicao.findUnique({
    where: { id: edicao.id },
    select: {
      dataInicio: true,
      dataFim: true,
      latitudePresencaMonitoria: true,
      longitudePresencaMonitoria: true,
      raioPresencaMonitoriaM: true,
    },
  });
  const comPresenca = presencaMonitoriaService.presencaConfigurada(config || {});
  const inscricoes = await db.inscricaoMonitoria.findMany({
    where: {
      edicaoId: edicao.id,
      status: "SELECIONADO",
      ...(comPresenca
        ? {
            OR: [
              { presencaCumprida: true },
              { presencaCumprida: null, conferenciasPresenca: { some: { validado: true } } },
            ],
          }
        : {}),
    },
    select: {
      funcoes: true,
      usuario: { select: CAMPOS_USUARIO },
      ...(comPresenca ? { conferenciasPresenca: { where: { validado: true }, select: { dia: true } } } : {}),
    },
  });
  return inscricoes
    .filter((i) => contaValida(i.usuario))
    .map((i) => {
      const item = itemMonitor(edicao, i.usuario, i.funcoes);
      if (comPresenca) {
        let dias = i.conferenciasPresenca.map((c) => c.dia);
        if (dias.length === 0) dias = presencaMonitoriaService.diasDoEvento(config);
        item.dados.diasPresenca = presencaMonitoriaService.formatarDiasValidados(dias);
        item.dados.quantidadeDiasPresenca = String(dias.length);
      }
      return item;
    });
}

function itemMonitor(edicao, usuario, funcoes) {
  return {
    chave: chaveUsuario(usuario.id),
    usuarioId: usuario.id,
    dados: { ...dadosEdicao(edicao), ...dadosPessoa(usuario), funcoes: juntarLista(funcoes || []), cargaHoraria: null },
  };
}

// Declaração de seleção na monitoria: uma por monitor(a) SELECIONADO, a
// partir da divulgação do resultado da monitoria, para a pessoa apresentar
// onde precisar (escola, trabalho, universidade). Não depende de atuação
// nenhuma — o período declarado é o do evento. usuarioId restringe a uma
// pessoa (o download pelo próprio monitor).
async function declaracaoMonitoria(db, edicao, { usuarioId } = {}) {
  if (!edicao.resultadoMonitoriaDivulgadoEm) return [];
  const inscricoes = await db.inscricaoMonitoria.findMany({
    where: { edicaoId: edicao.id, status: "SELECIONADO", ...(usuarioId ? { usuarioId } : {}) },
    select: { funcoes: true, usuario: { select: CAMPOS_USUARIO } },
  });
  return inscricoes
    .filter((i) => contaValida(i.usuario))
    .map((i) => ({
      chave: chaveUsuario(i.usuario.id),
      usuarioId: i.usuario.id,
      dados: {
        ...dadosEdicao(edicao),
        ...dadosPessoa(i.usuario),
        funcoes: juntarLista(i.funcoes || []),
        dataResultado: formatarDataLongaBrasilia(edicao.resultadoMonitoriaDivulgadoEm),
        cargaHoraria: null,
      },
    }));
}

// Pessoas envolvidas nas atividades (palestrante, mediador…): um certificado
// por pessoa por atividade, com ou sem conta — sem conta fica sem usuarioId
// até alguém se cadastrar com o e-mail informado (como as autorias). O nome é
// o cadastrado na atividade (é o que a organização revisou), o documento vem
// da conta, quando houver.
async function atuacaoAtividade(db, edicao) {
  const pessoas = await db.atividadePessoa.findMany({
    where: { atividade: { edicaoId: edicao.id } },
    select: {
      id: true,
      nome: true,
      usuario: { select: CAMPOS_USUARIO },
      tipoParticipacao: { select: { nome: true } },
      atividade: INCLUDE_ATIVIDADE,
    },
    orderBy: [{ atividade: { inicioAtividade: "asc" } }, { ordem: "asc" }],
  });
  return pessoas
    .filter((p) => !p.usuario || contaValida(p.usuario))
    .map((p) => ({
      chave: chaveAtuacao(p.id),
      usuarioId: p.usuario?.id || null,
      atividadePessoaId: p.id,
      atividadeId: p.atividade.id,
      dados: {
        ...dadosEdicao(edicao),
        nome: p.nome,
        documento: formatarDocumento(p.usuario),
        ...dadosAtividade(p.atividade),
        funcao: p.tipoParticipacao?.nome || "",
        cargaHoraria: p.atividade.cargaHoraria ?? null,
      },
    }));
}

// Equipe do evento (MembroEquipe), cadastrada na tela de Certificados. Sem
// categoriaId, a equipe padrão; com ele, a lista de uma categoria extra (ex.:
// "Intérprete de Libras"), cuja função padrão é o nome da categoria.
async function equipeEvento(db, edicao, opcoes) {
  const categoriaId = opcoes?.categoriaId ?? null;
  const [membros, categoria] = await Promise.all([
    db.membroEquipe.findMany({
      where: { edicaoId: edicao.id, categoriaId },
      select: { id: true, nome: true, funcao: true, cargaHoraria: true, usuario: { select: CAMPOS_USUARIO } },
      orderBy: { nome: "asc" },
    }),
    categoriaId ? db.categoriaCertificado.findUnique({ where: { id: categoriaId }, select: { nome: true } }) : null,
  ]);
  return membros
    .filter((m) => !m.usuario || contaValida(m.usuario))
    .map((m) => ({
      chave: chaveEquipe(m.id),
      usuarioId: m.usuario?.id || null,
      membroEquipeId: m.id,
      categoriaId,
      dados: {
        ...dadosEdicao(edicao),
        nome: m.nome,
        documento: formatarDocumento(m.usuario),
        funcao: m.funcao || categoria?.nome || "",
        cargaHoraria: m.cargaHoraria ?? null,
      },
    }));
}

// Carta de aceite: uma por trabalho que atende o critério da edição
// (utils/criterioCartaAceite.js), em nome do autor principal, a partir da
// divulgação do resultado. submissaoId restringe a um trabalho (download pelo autor e
// sincronização depois de uma correção).
async function cartaAceite(db, edicao, { submissaoId } = {}) {
  if (!edicao.resultadoDivulgadoEm) return [];
  const submissoes = await db.submissao.findMany({
    where: { edicaoId: edicao.id, ...filtroCartaAceite(edicao), ...(submissaoId ? { id: submissaoId } : {}) },
    select: {
      id: true,
      titulo: true,
      modalidadeSubmissao: { select: { nome: true } },
      areaSubmissao: { select: { titulo: true } },
      autores: {
        select: { id: true, nome: true, principal: true, usuario: { select: CAMPOS_USUARIO } },
        orderBy: { ordem: "asc" },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  const itens = [];
  for (const submissao of submissoes) {
    const principal = submissao.autores.find((a) => a.principal) || submissao.autores[0];
    if (!principal || (principal.usuario && !contaValida(principal.usuario))) continue;
    const usuario = principal.usuario || null;
    itens.push({
      chave: chaveCartaAceite(submissao.id),
      usuarioId: usuario?.id || null,
      submissaoAutorId: principal.id,
      dados: {
        ...dadosEdicao(edicao),
        ...dadosPessoa(usuario, principal.nome),
        titulo: submissao.titulo,
        autores: juntarLista(submissao.autores.map((a) => (contaValida(a.usuario) ? a.usuario.nome : a.nome))),
        modalidade: submissao.modalidadeSubmissao?.nome || "",
        area: submissao.areaSubmissao?.titulo || "",
        dataResultado: formatarDataLongaBrasilia(edicao.resultadoDivulgadoEm),
        cargaHoraria: null,
      },
    });
  }
  return itens;
}

const POR_TIPO = {
  PARTICIPACAO_EVENTO: participacaoEvento,
  PRESENCA_ATIVIDADE: presencaAtividade,
  APRESENTACAO_TRABALHO: apresentacaoTrabalho,
  AVALIADOR: avaliador,
  MONITOR: monitor,
  DECLARACAO_MONITORIA: declaracaoMonitoria,
  ATUACAO_ATIVIDADE: atuacaoAtividade,
  EQUIPE_EVENTO: equipeEvento,
  CARTA_ACEITE: cartaAceite,
};

// tipo aceita também o "slot" de uma categoria de equipe
// ("EQUIPE_EVENTO:<categoriaId>").
async function listarElegiveis(db, edicao, tipo, opcoes) {
  const [tipoBase, categoriaId] = String(tipo).split(":");
  if (categoriaId) return POR_TIPO[tipoBase](db, edicao, { ...opcoes, categoriaId });
  return POR_TIPO[tipoBase](db, edicao, opcoes);
}

// Inclusão manual pela organização (fora da regra): monta o mesmo snapshot
// com o que houver de dado — ex. avaliador sem decisão registrada.
async function montarItemManual(db, edicao, tipo, usuario, atividade) {
  switch (tipo) {
    case "PARTICIPACAO_EVENTO": {
      const atividades = await atividadesDoVerso(db, edicao, usuario.id);
      return itemParticipacao(edicao, usuario, atividades.get(usuario.id));
    }
    case "PRESENCA_ATIVIDADE":
      return itemPresenca(edicao, usuario, atividade);
    case "AVALIADOR": {
      const [existente] = await avaliador(db, edicao, { usuarioId: usuario.id });
      return existente || itemAvaliador(edicao, usuario, null);
    }
    case "MONITOR": {
      const inscricao = await db.inscricaoMonitoria.findUnique({
        where: { usuarioId_edicaoId: { usuarioId: usuario.id, edicaoId: edicao.id } },
        select: { funcoes: true },
      });
      return itemMonitor(edicao, usuario, inscricao?.funcoes);
    }
    default:
      return null;
  }
}

module.exports = {
  CAMPOS_EDICAO,
  CRITERIOS_PRESENCA,
  CAMPOS_USUARIO,
  INCLUDE_ATIVIDADE,
  dadosAtividade,
  listarElegiveis,
  montarItemManual,
  contaValida,
  dadosEdicao,
  chaveUsuario,
  chavePresenca,
  chaveCartaAceite,
};
