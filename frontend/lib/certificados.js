import { apiClient, salvarBlob } from "./apiClient";

// Certificados (backend/src/services/certificados.service.js): admin da
// edição, área do participante e validação pública.

// Quantos certificados cabem num ZIP — espelho de MAX_CERTIFICADOS_ZIP em
// backend/src/services/certificados.service.js.
export const MAX_CERTIFICADOS_ZIP = 300;

export const ROTULOS_TIPO_CERTIFICADO = {
  PARTICIPACAO_EVENTO: "Participação no evento",
  PRESENCA_ATIVIDADE: "Presença em atividade",
  APRESENTACAO_TRABALHO: "Apresentação de trabalho",
  AVALIADOR: "Avaliação de trabalhos",
  MONITOR: "Monitoria",
  ATUACAO_ATIVIDADE: "Atuação em atividade",
  EQUIPE_EVENTO: "Equipe do evento",
};

// Liberados por um marco da própria edição, sem o botão Liberar, e com tela
// própria no admin: a carta de aceite (Submissões › Carta de aceite, com a
// divulgação do resultado) e a declaração de monitoria (aba Declaração da
// Monitoria, com a divulgação do resultado da monitoria).
// Título padrão do verso do certificado de participação conforme "Quem
// recebe" (Edicao.certificadoPresencaCriterio) — espelho de
// tituloVersoPadrao em backend/src/services/certificados.service.js.
export function tituloVersoPadrao(criterio) {
  return criterio === "INSCRITOS_CREDENCIADOS" ? "Atividades inscritas" : "Atividades realizadas";
}

export const TIPOS_LIBERADOS_COM_RESULTADO = ["CARTA_ACEITE", "DECLARACAO_MONITORIA"];

// Página de cada tipo em mm — mesma base do gerador de PDF
// (backend/src/utils/paginaCertificado.js, mudou um, muda o outro): A4
// paisagem, retrato na carta de aceite e na declaração de monitoria.
// fundoRecomendado/fundoMinimo são a orientação de tamanho da imagem de
// fundo (300 e 150 dpi).
const PAISAGEM = {
  largura: 297,
  altura: 210,
  retrato: false,
  fundoRecomendado: { largura: 3508, altura: 2480 },
  fundoMinimo: { largura: 1754, altura: 1240 },
};
const RETRATO = {
  largura: 210,
  altura: 297,
  retrato: true,
  fundoRecomendado: { largura: 2480, altura: 3508 },
  fundoMinimo: { largura: 1240, altura: 1754 },
};

const TIPOS_RETRATO = ["CARTA_ACEITE", "DECLARACAO_MONITORIA"];

export function paginaCertificado(tipo) {
  return TIPOS_RETRATO.includes(tipo) ? RETRATO : PAISAGEM;
}

// Como cada tipo é chamado na interface: a carta de aceite e a declaração de
// monitoria não são "certificado" para quem recebe, e são femininas nas
// frases. Usado no editor de modelo e na validação pública.
const NOMES_DOCUMENTO = {
  CARTA_ACEITE: {
    titulo: "Carta de aceite",
    nome: "carta de aceite",
    curto: "carta",
    plural: "cartas",
    arquivo: "carta",
    dado: "do trabalho na carta",
    feminino: true,
    timbrado: true,
  },
  DECLARACAO_MONITORIA: {
    titulo: "Declaração de monitoria",
    nome: "declaração de monitoria",
    curto: "declaração",
    plural: "declarações",
    arquivo: "declaracao",
    dado: "da pessoa na declaração",
    feminino: true,
    timbrado: true,
  },
};

const DOCUMENTO_CERTIFICADO = {
  titulo: "Certificado",
  nome: "certificado",
  curto: "certificado",
  plural: "certificados",
  arquivo: "certificado",
  dado: "da pessoa no certificado",
  feminino: false,
  timbrado: false,
};

export function documentoDoTipo(tipo) {
  return NOMES_DOCUMENTO[tipo] || DOCUMENTO_CERTIFICADO;
}

// QR code em posição livre — espelha faixaCodigoQr/ESPACO_CODIGO_QR_MM de
// backend/src/utils/paginaCertificado.js (mudou um, muda o outro).
export const TAMANHO_CODIGO_QR_PT = 7;
export const ESPACO_CODIGO_QR_MM = 7;
const LARGURA_MIN_CODIGO_QR_MM = 42.5;

export function faixaCodigoQr({ esquerdaQr, tamanhoQr, alinhamentoCodigoQr }, pagina) {
  const largura = Math.max(tamanhoQr, LARGURA_MIN_CODIGO_QR_MM);
  let esquerda = esquerdaQr;
  if (alinhamentoCodigoQr === "DIREITA") esquerda = esquerdaQr + tamanhoQr - largura;
  else if (alinhamentoCodigoQr === "CENTRO") esquerda = esquerdaQr + (tamanhoQr - largura) / 2;
  esquerda = Math.min(Math.max(0, esquerda), pagina.largura - largura);
  return { esquerda, largura };
}

// Maior distância da esquerda/do topo em que o QR (e o código embaixo) ainda
// cabe na página.
export function limitesPosicaoQr(pagina, tamanhoQr) {
  return {
    esquerda: Math.max(0, pagina.largura - tamanhoQr),
    topo: Math.max(0, pagina.altura - tamanhoQr - ESPACO_CODIGO_QR_MM),
  };
}

// Avisos (não bloqueantes) sobre a imagem de fundo escolhida.
export function avisosFundo(dimensoes, pagina) {
  if (!dimensoes?.largura || !dimensoes?.altura) return [];
  const avisos = [];
  const orientacao = pagina.retrato ? "retrato" : "paisagem";
  const proporcaoA4 = pagina.largura / pagina.altura;
  const proporcao = dimensoes.largura / dimensoes.altura;
  if (Math.abs(proporcao - proporcaoA4) / proporcaoA4 > 0.02) {
    const outraOrientacao = pagina.retrato ? dimensoes.largura > dimensoes.altura : dimensoes.altura > dimensoes.largura;
    avisos.push(
      outraOrientacao
        ? `A imagem está em ${pagina.retrato ? "paisagem" : "retrato"}. Este documento é A4 ${orientacao}, então as bordas ${pagina.retrato ? "laterais" : "de cima e de baixo"} serão cortadas.`
        : `A proporção da imagem é diferente do A4 ${orientacao} (${pagina.largura} × ${pagina.altura}). Ela vai preencher a página, mas as bordas serão cortadas.`
    );
  }
  const { fundoMinimo } = pagina;
  if (dimensoes.largura < fundoMinimo.largura || dimensoes.altura < fundoMinimo.altura) {
    avisos.push(
      `A resolução está abaixo do mínimo (${fundoMinimo.largura} × ${fundoMinimo.altura} px) e pode sair pixelada na impressão.`
    );
  }
  return avisos;
}

const base = (edicaoId) => `/edicoes/${edicaoId}/certificados`;

export const certificadosAdmin = {
  listar: (edicaoId) => apiClient.get(base(edicaoId)),
  salvarModelo: (edicaoId, tipo, modelo) => apiClient.put(`${base(edicaoId)}/modelos/${tipo}`, modelo),
  previa: (edicaoId, tipo, modelo) =>
    apiClient.blob(`${base(edicaoId)}/modelos/${tipo}/previa`, { method: "POST", body: modelo }),
  // Layout padrão da edição por orientação ("PAISAGEM" | "RETRATO"): fundo,
  // área do texto, tipografia e QR dos modelos que o usam.
  salvarLayout: (edicaoId, orientacao, layout) => apiClient.put(`${base(edicaoId)}/layout/${orientacao}`, layout),
  previaLayout: (edicaoId, orientacao, layout) =>
    apiClient.blob(`${base(edicaoId)}/layout/${orientacao}/previa`, { method: "POST", body: layout }),
  gerar: (edicaoId, tipo) => apiClient.post(`${base(edicaoId)}/modelos/${tipo}/gerar`),
  definirLiberacao: (edicaoId, tipo, liberado) =>
    apiClient.patch(`${base(edicaoId)}/modelos/${tipo}/liberacao`, { liberado }),
  // criterio: PRESENCA_NA_ATIVIDADE | INSCRITOS_CREDENCIADOS
  salvarCriterioPresenca: (edicaoId, criterio) =>
    apiClient.put(`${base(edicaoId)}/criterio-presenca`, { criterio }),
  // 0 = todo avaliador cadastrado na edição
  salvarMinimoAvaliacoes: (edicaoId, minimo) =>
    apiClient.put(`${base(edicaoId)}/minimo-avaliacoes`, { minimo }),
  incluirManual: (edicaoId, dados) => apiClient.post(`${base(edicaoId)}/manual`, dados),
  revogar: (edicaoId, id, motivo) => apiClient.post(`${base(edicaoId)}/${id}/revogar`, { motivo }),
  restaurar: (edicaoId, id) => apiClient.post(`${base(edicaoId)}/${id}/restaurar`),
  revogarEmLote: (edicaoId, ids, motivo) => apiClient.post(`${base(edicaoId)}/revogacao-em-lote`, { ids, motivo }),
  // ZIP com o PDF de cada certificado selecionado (máx. MAX_CERTIFICADOS_ZIP).
  baixarZip: async (edicaoId, ids) => {
    const blob = await apiClient.blob(`${base(edicaoId)}/zip`, { method: "POST", body: { ids } });
    salvarBlob(blob, "certificados.zip");
  },
  // { tipos } ou { ids }, + reenviar (inclui quem já recebeu).
  enviarPorEmail: (edicaoId, dados) => apiClient.post(`${base(edicaoId)}/envio-email`, dados),
  retomarEnvioEmail: (edicaoId) => apiClient.post(`${base(edicaoId)}/envio-email/retomar`),
  salvarMembroEquipe: (edicaoId, id, dados) =>
    id ? apiClient.put(`${base(edicaoId)}/equipe/${id}`, dados) : apiClient.post(`${base(edicaoId)}/equipe`, dados),
  excluirMembroEquipe: (edicaoId, id) => apiClient.delete(`${base(edicaoId)}/equipe/${id}`),
  // Administradores e organizadores, com naEquipe para quem já está na lista.
  candidatosEquipeGestao: (edicaoId, categoriaId = null) =>
    apiClient.get(`${base(edicaoId)}/equipe/candidatos-gestao${categoriaId ? `?categoriaId=${categoriaId}` : ""}`),
  // Categorias extras da equipe (ex.: "Intérprete de Libras"): modelo e lista próprios.
  criarCategoria: (edicaoId, dados) => apiClient.post(`${base(edicaoId)}/categorias`, dados),
  renomearCategoria: (edicaoId, id, dados) => apiClient.put(`${base(edicaoId)}/categorias/${id}`, dados),
  excluirCategoria: (edicaoId, id) => apiClient.delete(`${base(edicaoId)}/categorias/${id}`),
  // Contas existentes de uma vez, com o nome da conta (já na equipe = ignorada).
  importarMembrosEquipe: (edicaoId, usuarioIds, categoriaId = null) =>
    apiClient.post(`${base(edicaoId)}/equipe/importacao`, { usuarioIds, categoriaId }),
  atualizarConvidado: (edicaoId, id, dados) => apiClient.patch(`${base(edicaoId)}/convidados/${id}`, dados),
  // Sim/Não à conta sugerida; vale para a mesma pessoa em todas as atividades da edição.
  decidirSugestaoConvidado: (edicaoId, id, usuarioId, aceitar) =>
    apiClient.post(`${base(edicaoId)}/convidados/${id}/sugestao`, { usuarioId, aceitar }),
  async baixar(edicaoId, certificado) {
    const blob = await apiClient.blob(`${base(edicaoId)}/${certificado.id}/pdf`);
    salvarBlob(blob, `certificado-${certificado.codigo}.pdf`);
  },
};

// Tela Submissões › Carta de aceite (backend: cartasAceite.controller.js).
// salvarModelo/previa com a mesma assinatura de certificadosAdmin, pro
// ModeloCertificadoForm.
const baseCartas = (edicaoId) => `/edicoes/${edicaoId}/cartas-aceite`;
export const cartasAceiteAdmin = {
  listar: (edicaoId) => apiClient.get(baseCartas(edicaoId)),
  salvarModelo: (edicaoId, _tipo, modelo) => apiClient.put(`${baseCartas(edicaoId)}/modelo`, modelo),
  previa: (edicaoId, _tipo, modelo) =>
    apiClient.blob(`${baseCartas(edicaoId)}/modelo/previa`, { method: "POST", body: modelo }),
  salvarCriterio: (edicaoId, criterio) => apiClient.put(`${baseCartas(edicaoId)}/criterio`, criterio),
  gerar: (edicaoId) => apiClient.post(`${baseCartas(edicaoId)}/gerar`),
  // { ids? , reenviar }
  enviarPorEmail: (edicaoId, dados) => apiClient.post(`${baseCartas(edicaoId)}/envio-email`, dados),
  retomarEnvioEmail: (edicaoId) => apiClient.post(`${baseCartas(edicaoId)}/envio-email/retomar`),
  revogar: (edicaoId, id) => apiClient.post(`${baseCartas(edicaoId)}/${id}/revogar`, {}),
  restaurar: (edicaoId, id) => apiClient.post(`${baseCartas(edicaoId)}/${id}/restaurar`),
  revogarEmLote: (edicaoId, ids) => apiClient.post(`${baseCartas(edicaoId)}/revogacao-em-lote`, { ids }),
  async baixar(edicaoId, carta) {
    const blob = await apiClient.blob(`${baseCartas(edicaoId)}/${carta.id}/pdf`);
    salvarBlob(blob, `carta-de-aceite-${carta.codigo}.pdf`);
  },
};

// Aba Declaração da tela de Monitoria (backend:
// declaracoesMonitoria.controller.js). Sem envio por e-mail: o próprio
// monitor baixa a declaração na área do participante.
const baseDeclaracoes = (edicaoId) => `/edicoes/${edicaoId}/declaracoes-monitoria`;
export const declaracoesMonitoriaAdmin = {
  listar: (edicaoId) => apiClient.get(baseDeclaracoes(edicaoId)),
  salvarModelo: (edicaoId, _tipo, modelo) => apiClient.put(`${baseDeclaracoes(edicaoId)}/modelo`, modelo),
  previa: (edicaoId, _tipo, modelo) =>
    apiClient.blob(`${baseDeclaracoes(edicaoId)}/modelo/previa`, { method: "POST", body: modelo }),
  gerar: (edicaoId) => apiClient.post(`${baseDeclaracoes(edicaoId)}/gerar`),
  revogar: (edicaoId, id) => apiClient.post(`${baseDeclaracoes(edicaoId)}/${id}/revogar`, {}),
  restaurar: (edicaoId, id) => apiClient.post(`${baseDeclaracoes(edicaoId)}/${id}/restaurar`),
  revogarEmLote: (edicaoId, ids) => apiClient.post(`${baseDeclaracoes(edicaoId)}/revogacao-em-lote`, { ids }),
  async baixar(edicaoId, declaracao) {
    const blob = await apiClient.blob(`${baseDeclaracoes(edicaoId)}/${declaracao.id}/pdf`);
    salvarBlob(blob, `declaracao-de-monitoria-${declaracao.codigo}.pdf`);
  },
};

export const certificadosParticipante = {
  listar: () => apiClient.get("/participante/certificados"),
  async baixar(certificado) {
    const blob = await apiClient.blob(`/participante/certificados/${certificado.id}/pdf`);
    salvarBlob(blob, `certificado-${certificado.codigo}.pdf`);
  },
};

// Download direto do PDF pelo código (validação pública e link do e-mail).
export function urlPdfCertificadoPublico(codigo) {
  const api = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
  return `${api}/publico/certificados/${encodeURIComponent(codigo)}/pdf`;
}

// "abcd efgh-jkmn" -> "ABCD-EFGH-JKMN" (o backend aceita com ou sem hífen).
export function normalizarCodigoCertificado(entrada) {
  const limpo = String(entrada || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  return limpo.match(/.{1,4}/g)?.join("-") || "";
}
