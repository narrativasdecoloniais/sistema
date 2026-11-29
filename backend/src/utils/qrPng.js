const QRCode = require("qrcode");

// PNG do QR code como Buffer, pronto para virar anexo inline de e-mail
// (email.service.js#enviarEmail, campo `anexos`).
//
// Diferente do QR do certificado (pdfCertificado.service.js), o fundo é BRANCO
// OPACO em vez de transparente: no modo escuro do Gmail um QR transparente fica
// com os módulos escuros sobre fundo escuro e nenhum leitor consegue ler.
async function qrPngBuffer(texto, { tamanho = 512, margem = 2 } = {}) {
  return QRCode.toBuffer(texto, {
    type: "png",
    width: tamanho,
    margin: margem,
    errorCorrectionLevel: "M",
    color: { dark: "#201914", light: "#ffffff" },
  });
}

module.exports = { qrPngBuffer };
