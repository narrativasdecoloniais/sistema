const { z } = require("zod");
const asyncHandler = require("../utils/asyncHandler");
const {
  slotCertificadoSchema,
  orientacaoCertificadoSchema,
  layoutCertificadoSchema,
  categoriaCertificadoSchema,
  modeloCertificadoSchema,
  liberacaoSchema,
  criterioPresencaSchema,
  minimoAvaliacoesSchema,
  inclusaoManualSchema,
  revogacaoSchema,
  revogacaoEmLoteSchema,
  zipSchema,
  membroEquipeSchema,
  importacaoEquipeSchema,
  convidadoSchema,
  sugestaoConvidadoSchema,
  envioEmailSchema,
  simulacaoPreviaSchema,
  quantidadeVersoPreviaSchema,
} = require("../validators/certificados.validators");
const certificadosService = require("../services/certificados.service");
const ErroHttp = require("../utils/erroHttp");
const { separarSlot } = require("../utils/slotCertificado");

// A carta de aceite tem tela própria em Submissões › Carta de aceite
// (cartasAceite.controller.js), com a permissão da seção de Resultado.
function exigirTipoDestaTela(tipo) {
  if (!certificadosService.TIPOS_TELA_CERTIFICADOS.includes(tipo)) {
    throw new ErroHttp(404, "A carta de aceite fica em Submissões › Carta de aceite.");
  }
}

function enviarPdf(res, { buffer, nomeArquivo }, { inline = false } = {}) {
  res.set({
    "Content-Type": "application/pdf",
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${nomeArquivo}"`,
    "Cache-Control": "no-store",
  });
  return res.send(buffer);
}

const listar = asyncHandler(async (req, res) => {
  return res.json(await certificadosService.listar(req.params.edicaoId));
});

// O :tipo da URL é um slot: o tipo ou "EQUIPE_EVENTO:<categoriaId>".
function lerSlot(req) {
  const slot = slotCertificadoSchema.parse(req.params.tipo);
  const { tipo } = separarSlot(slot);
  exigirTipoDestaTela(tipo);
  return { slot, tipo };
}

const salvarModelo = asyncHandler(async (req, res) => {
  const { slot, tipo } = lerSlot(req);
  const dados = modeloCertificadoSchema(tipo).parse(req.body);
  const modelo = await certificadosService.salvarModelo(req.params.edicaoId, slot, dados);
  return res.json({ modelo, mensagem: "Modelo do certificado salvo." });
});

const previa = asyncHandler(async (req, res) => {
  const { slot, tipo } = lerSlot(req);
  const dados = modeloCertificadoSchema(tipo).parse(req.body);
  const simulacao = simulacaoPreviaSchema.parse(req.body.simulacao);
  const quantidade = quantidadeVersoPreviaSchema.parse(req.body.quantidadeAtividadesVerso);
  const buffer = await certificadosService.previa(req.params.edicaoId, slot, dados, simulacao, quantidade);
  return enviarPdf(res, { buffer, nomeArquivo: "previa-certificado.pdf" }, { inline: true });
});

const salvarLayout = asyncHandler(async (req, res) => {
  const orientacao = orientacaoCertificadoSchema.parse(req.params.orientacao);
  const dados = layoutCertificadoSchema(orientacao).parse(req.body);
  const layout = await certificadosService.salvarLayout(req.params.edicaoId, orientacao, dados);
  return res.json({ layout, mensagem: "Layout padrão salvo. Vale para os modelos que o usam." });
});

const previaLayout = asyncHandler(async (req, res) => {
  const orientacao = orientacaoCertificadoSchema.parse(req.params.orientacao);
  const dados = layoutCertificadoSchema(orientacao).parse(req.body);
  const buffer = await certificadosService.previaLayout(req.params.edicaoId, orientacao, dados);
  return enviarPdf(res, { buffer, nomeArquivo: "previa-layout-padrao.pdf" }, { inline: true });
});

const definirLiberacao = asyncHandler(async (req, res) => {
  const { slot } = lerSlot(req);
  const { liberado } = liberacaoSchema.parse(req.body);
  const modelo = await certificadosService.definirLiberacao(req.params.edicaoId, slot, liberado);
  return res.json({
    modelo,
    mensagem: liberado
      ? "Certificados liberados para download na área do participante."
      : "Certificados ocultados da área do participante.",
  });
});

const salvarCriterioPresenca = asyncHandler(async (req, res) => {
  const { criterio } = criterioPresencaSchema.parse(req.body);
  const salvo = await certificadosService.salvarCriterioPresenca(req.params.edicaoId, criterio);
  return res.json({ criterio: salvo, mensagem: "Critério salvo. Use \"Gerar\" em Presença em atividade e em Participação no evento para aplicar." });
});

const salvarMinimoAvaliacoes = asyncHandler(async (req, res) => {
  const { minimo } = minimoAvaliacoesSchema.parse(req.body);
  const salvo = await certificadosService.salvarMinimoAvaliacoes(req.params.edicaoId, minimo);
  return res.json({
    minimo: salvo,
    mensagem: 'Mínimo de avaliações salvo. Use "Gerar" em Avaliação de trabalhos para aplicar.',
  });
});

const gerar = asyncHandler(async (req, res) => {
  const { slot } = lerSlot(req);
  const { criados, atualizados, vinculados = [], ambiguos = [] } = await certificadosService.gerar(req.params.edicaoId, slot);
  const partes = [
    `${criados} ${criados === 1 ? "certificado criado" : "certificados criados"}`,
    ...(atualizados > 0 ? [`${atualizados} ${atualizados === 1 ? "atualizado" : "atualizados"}`] : []),
    ...(vinculados.length > 0
      ? [`${vinculados.length} ${vinculados.length === 1 ? "convidado ligado" : "convidados ligados"} a contas pelo nome`]
      : []),
  ];
  const aviso =
    ambiguos.length > 0
      ? ` ${ambiguos.length} ${ambiguos.length === 1 ? "pessoa tem" : "pessoas têm"} mais de uma conta com o mesmo nome e ${ambiguos.length === 1 ? "precisa" : "precisam"} ser ${ambiguos.length === 1 ? "ligada" : "ligadas"} em Convidados das atividades.`
      : "";
  return res.json({ criados, atualizados, vinculados, ambiguos, mensagem: `${partes.join(", ")}.${aviso}` });
});

const incluirManual = asyncHandler(async (req, res) => {
  const dados = inclusaoManualSchema.parse(req.body);
  await certificadosService.incluirManual(req.params.edicaoId, dados);
  return res.status(201).json({ mensagem: "Certificado incluído." });
});

const revogar = asyncHandler(async (req, res) => {
  const { motivo } = revogacaoSchema.parse(req.body || {});
  await certificadosService.revogar(req.params.edicaoId, req.params.id, motivo);
  return res.json({ mensagem: "Certificado revogado." });
});

const restaurar = asyncHandler(async (req, res) => {
  await certificadosService.restaurar(req.params.edicaoId, req.params.id);
  return res.json({ mensagem: "Certificado restaurado." });
});

const revogarEmLote = asyncHandler(async (req, res) => {
  const { ids, motivo } = revogacaoEmLoteSchema.parse(req.body);
  const total = await certificadosService.revogarEmLote(req.params.edicaoId, ids, motivo);
  return res.json({ mensagem: `${total} ${total === 1 ? "certificado revogado" : "certificados revogados"}.` });
});

const baixarZip = asyncHandler(async (req, res) => {
  const { ids } = zipSchema.parse(req.body);
  await certificadosService.zipAdmin(req.params.edicaoId, ids, res);
});

const pdf = asyncHandler(async (req, res) => {
  return enviarPdf(res, await certificadosService.pdfAdmin(req.params.edicaoId, req.params.id));
});

const salvarMembroEquipe = asyncHandler(async (req, res) => {
  const dados = membroEquipeSchema.parse(req.body);
  const membro = await certificadosService.salvarMembroEquipe(req.params.edicaoId, req.params.id || null, dados);
  return res.status(req.params.id ? 200 : 201).json({
    membro,
    mensagem: req.params.id ? "Membro da equipe atualizado." : "Membro da equipe incluído.",
  });
});

const criarCategoria = asyncHandler(async (req, res) => {
  const dados = categoriaCertificadoSchema.parse(req.body);
  const categoria = await certificadosService.criarCategoria(req.params.edicaoId, dados);
  return res.status(201).json({ categoria, mensagem: "Certificado criado. Escreva o modelo e inclua as pessoas." });
});

const renomearCategoria = asyncHandler(async (req, res) => {
  const dados = categoriaCertificadoSchema.parse(req.body);
  const categoria = await certificadosService.renomearCategoria(req.params.edicaoId, req.params.id, dados);
  return res.json({ categoria, mensagem: "Certificado renomeado." });
});

const excluirCategoria = asyncHandler(async (req, res) => {
  await certificadosService.excluirCategoria(req.params.edicaoId, req.params.id);
  return res.json({ mensagem: "Certificado excluído." });
});

const candidatosEquipeGestao = asyncHandler(async (req, res) => {
  const candidatos = await certificadosService.candidatosEquipeGestao(
    req.params.edicaoId,
    z.string().uuid().safeParse(req.query.categoriaId).data ?? null
  );
  return res.json({ candidatos });
});

const importarMembrosEquipe = asyncHandler(async (req, res) => {
  const { usuarioIds, categoriaId } = importacaoEquipeSchema.parse(req.body);
  const { incluidos, jaNaEquipe } = await certificadosService.importarMembrosEquipe(
    req.params.edicaoId,
    usuarioIds,
    categoriaId ?? null
  );
  const partes = [
    incluidos === 1 ? "1 pessoa incluída na equipe do evento" : `${incluidos} pessoas incluídas na equipe do evento`,
  ];
  if (jaNaEquipe > 0) partes.push(jaNaEquipe === 1 ? "1 já estava na equipe" : `${jaNaEquipe} já estavam na equipe`);
  return res.status(201).json({ incluidos, jaNaEquipe, mensagem: `${partes.join("; ")}.` });
});

const excluirMembroEquipe = asyncHandler(async (req, res) => {
  await certificadosService.excluirMembroEquipe(req.params.edicaoId, req.params.id);
  return res.json({ mensagem: "Membro removido da equipe." });
});

const decidirSugestaoConvidado = asyncHandler(async (req, res) => {
  const { usuarioId, aceitar } = sugestaoConvidadoSchema.parse(req.body);
  const total = await certificadosService.decidirSugestaoConvidado(req.params.edicaoId, req.params.id, usuarioId, aceitar);
  const plural = total > 1 ? ` (${total} atividades)` : "";
  return res.json({ mensagem: aceitar ? `Conta ligada${plural}.` : `Sugestão recusada${plural}.` });
});

const atualizarConvidado = asyncHandler(async (req, res) => {
  const dados = convidadoSchema.parse(req.body);
  const convidado = await certificadosService.atualizarConvidado(req.params.edicaoId, req.params.id, dados);
  return res.json({ convidado, mensagem: "E-mail do convidado atualizado." });
});

const enviarPorEmail = asyncHandler(async (req, res) => {
  const dados = envioEmailSchema.parse(req.body);
  dados.tipos?.forEach((slot) => exigirTipoDestaTela(separarSlot(slot).tipo));
  const { solicitados, semEmail } = await certificadosService.solicitarEnvioEmail(req.params.edicaoId, dados);
  const partes = [
    `${solicitados} ${solicitados === 1 ? "certificado será enviado" : "certificados serão enviados"} por e-mail em segundo plano`,
    ...(semEmail > 0 ? [`${semEmail} sem e-mail ${semEmail === 1 ? "ficou" : "ficaram"} de fora`] : []),
  ];
  return res.json({ solicitados, semEmail, mensagem: `${partes.join("; ")}.` });
});

const retomarEnvioEmail = asyncHandler(async (req, res) => {
  const total = await certificadosService.retomarEnvioEmail(req.params.edicaoId);
  return res.json({ mensagem: `Envio retomado: ${total} ${total === 1 ? "certificado pendente" : "certificados pendentes"}.` });
});

module.exports = {
  salvarLayout,
  previaLayout,
  criarCategoria,
  renomearCategoria,
  excluirCategoria,
  salvarMembroEquipe,
  candidatosEquipeGestao,
  importarMembrosEquipe,
  excluirMembroEquipe,
  atualizarConvidado,
  decidirSugestaoConvidado,
  enviarPorEmail,
  retomarEnvioEmail,
  enviarPdf,
  listar,
  salvarModelo,
  previa,
  definirLiberacao,
  salvarCriterioPresenca,
  salvarMinimoAvaliacoes,
  gerar,
  incluirManual,
  revogar,
  restaurar,
  revogarEmLote,
  baixarZip,
  pdf,
};
