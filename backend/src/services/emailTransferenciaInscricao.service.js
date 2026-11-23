const env = require("../config/env");
const escaparHtml = require("../utils/escaparHtml");
const { layoutEmailPublico, botaoEmail, formatarPeriodoAtividade } = require("./email.service");

const PARAGRAFO = 'style="margin: 0 0 14px; font-size: 15px; line-height: 1.6;"';

// Texto fixo avisando que a inscrição em uma atividade foi levada para outra
// (ex.: sessões unificadas). Todo valor interpolado passa por escaparHtml.
function renderizar({ nome, edicaoId, origem, destino, status, origemExcluida }) {
  const motivo = origemExcluida
    ? `A atividade <strong>${escaparHtml(origem.nome)}</strong> foi unificada com outra e deixou de existir.`
    : `A organização transferiu a sua inscrição da atividade <strong>${escaparHtml(origem.nome)}</strong> para outra.`;

  const situacao =
    status === "LISTA_ESPERA"
      ? "As vagas desta atividade estão esgotadas, então você ficou na <strong>lista de espera</strong> e poderá ser chamado(a) conforme surgirem vagas."
      : "Sua inscrição está <strong>confirmada</strong>.";

  const linhas = [
    `<strong>${escaparHtml(destino.nome)}</strong>`,
    formatarPeriodoAtividade(destino.inicioAtividade, destino.fimAtividade),
    destino.local ? escaparHtml(destino.local) : null,
  ]
    .filter(Boolean)
    .join("<br />");

  const corpoHtml = `
    <p ${PARAGRAFO}>Olá, ${escaparHtml(nome)}.</p>
    <p ${PARAGRAFO}>${motivo} Você não precisa fazer nada: já inscrevemos você na atividade abaixo.</p>
    <p ${PARAGRAFO}>${linhas}</p>
    <p ${PARAGRAFO}>${situacao}</p>
    <p ${PARAGRAFO}>Se não puder participar, você pode cancelar ou alterar a inscrição na área do participante:</p>
    ${botaoEmail(`${env.frontendUrl}/participante/inscricoes/${edicaoId}`, "Ver minha inscrição")}
  `;

  return {
    assunto: `Sua inscrição foi transferida — ${destino.nome}`,
    html: layoutEmailPublico({ eyebrow: "Inscrição", titulo: "Sua inscrição foi transferida", corpoHtml }),
  };
}

module.exports = { renderizar };
