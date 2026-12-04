const env = require("../config/env");
const escaparHtml = require("../utils/escaparHtml");
const { layoutEmailPublico, botaoEmail, formatarPeriodoAtividade } = require("./email.service");

const PARAGRAFO = 'style="margin: 0 0 14px; font-size: 15px; line-height: 1.6;"';

function oQueMudou(anterior, atividade) {
  const horario =
    new Date(anterior.inicioAtividade).getTime() !== atividade.inicioAtividade.getTime() ||
    new Date(anterior.fimAtividade).getTime() !== atividade.fimAtividade.getTime();
  const local = (anterior.local || "").trim() !== (atividade.local || "").trim();
  return { horario, local };
}

// Texto fixo avisando que a atividade mudou de horário e/ou de local, com o
// antes e o depois. `conflitos` são as outras inscrições da pessoa que passaram
// a coincidir com o novo horário: ninguém é desinscrito, a escolha é dela.
// Todo valor interpolado passa por escaparHtml.
function renderizar({ nome, status, edicaoId, atividade, anterior, conflitos, observacao }) {
  const mudou = oQueMudou(anterior, atividade);
  const rotulo = [mudou.horario && "horário", mudou.local && "local"].filter(Boolean).join(" e ");

  const linhas = [
    mudou.horario
      ? `<strong>Novo horário:</strong> ${formatarPeriodoAtividade(atividade.inicioAtividade, atividade.fimAtividade)}<br />
         Antes: ${formatarPeriodoAtividade(anterior.inicioAtividade, anterior.fimAtividade)}`
      : `<strong>Horário (não mudou):</strong> ${formatarPeriodoAtividade(atividade.inicioAtividade, atividade.fimAtividade)}`,
    mudou.local
      ? `<strong>Novo local:</strong> ${escaparHtml(atividade.local || "a definir")}<br />
         Antes: ${escaparHtml(anterior.local || "não informado")}`
      : atividade.local && `<strong>Local (não mudou):</strong> ${escaparHtml(atividade.local)}`,
  ]
    .filter(Boolean)
    .map((linha) => `<p ${PARAGRAFO}>${linha}</p>`)
    .join("");

  const blocoConflitos = conflitos.length
    ? `
    <p ${PARAGRAFO}><strong>Atenção: o novo horário coincide com outra atividade em que você está inscrito(a):</strong></p>
    <ul>${conflitos
      .map(
        (conflito) =>
          `<li><strong>${escaparHtml(conflito.atividade.nome)}</strong> — ${formatarPeriodoAtividade(
            conflito.atividade.inicioAtividade,
            conflito.atividade.fimAtividade
          )}${conflito.atividade.local ? `, ${escaparHtml(conflito.atividade.local)}` : ""}${
            conflito.status === "LISTA_ESPERA" ? " (lista de espera)" : ""
          }</li>`
      )
      .join("")}</ul>
    <p ${PARAGRAFO}>Nenhuma inscrição sua foi cancelada. Escolha de qual atividade vai participar e
      cancele a outra na área do participante, para liberar a vaga.</p>`
    : "";

  const corpoHtml = `
    <p ${PARAGRAFO}>Olá, ${escaparHtml(nome)}.</p>
    <p ${PARAGRAFO}>A atividade <strong>${escaparHtml(atividade.nome)}</strong> mudou de ${rotulo}.
      ${status === "LISTA_ESPERA" ? "Sua posição na lista de espera continua a mesma." : "Sua inscrição continua confirmada."}</p>
    ${linhas}
    ${observacao ? `<p ${PARAGRAFO}>${escaparHtml(observacao).replace(/\n/g, "<br />")}</p>` : ""}
    ${blocoConflitos}
    ${botaoEmail(
      `${env.frontendUrl}/participante/inscricoes/${edicaoId}`,
      conflitos.length ? "Escolher minha atividade" : "Ver minha inscrição"
    )}
  `;

  return {
    assunto: `Mudança de ${rotulo} — ${atividade.nome}`,
    html: layoutEmailPublico({
      eyebrow: "Programação",
      titulo: `Mudança de ${rotulo}`,
      corpoHtml,
    }),
  };
}

module.exports = { renderizar, oQueMudou };
