require("dotenv").config();

function obrigatoria(nome) {
  const valor = process.env[nome];
  if (!valor) {
    throw new Error(`Variável de ambiente ausente: ${nome}`);
  }
  return valor;
}

module.exports = {
  porta: process.env.PORT || 4000,
  frontendUrl: process.env.FRONTEND_URL || "http://localhost:3000",
  databaseUrl: obrigatoria("DATABASE_URL"),
  jwtAccessSecret: obrigatoria("JWT_ACCESS_SECRET"),
  jwtRefreshSecret: obrigatoria("JWT_REFRESH_SECRET"),
  accessTokenExpiresIn: process.env.ACCESS_TOKEN_EXPIRES_IN || "15m",
  refreshTokenExpiresIn: process.env.REFRESH_TOKEN_EXPIRES_IN || "7d",
  resendApiKey: process.env.RESEND_API_KEY || "",
  cookieDomain: process.env.COOKIE_DOMAIN || undefined,
  emailFrom: process.env.EMAIL_FROM || "Narrativas <nao-responda@narrativasdecoloniais.com.br>",
  // Endereço de resposta real. O remetente é um "nao-responda@", e e-mail sem
  // Reply-To para onde responder conta contra a reputação do domínio (além de
  // engolir a resposta de quem tenta falar com a organização). Em branco: o
  // cabeçalho não vai.
  emailReplyTo: process.env.EMAIL_REPLY_TO || "",
  // Endereço do List-Unsubscribe dos e-mails em massa. Em branco cai no
  // emailReplyTo; sem nenhum dos dois o cabeçalho não vai.
  emailDescadastro: process.env.EMAIL_DESCADASTRO || "",
  // Cota mensal do plano do Resend — só informativo na tela de E-mails.
  emailLimiteMensal: Number(process.env.EMAIL_LIMITE_MENSAL) || 10000,
  producao: process.env.NODE_ENV === "production",
  gcsProjectId: obrigatoria("GCS_PROJECT_ID"),
  gcsBucketPublico: obrigatoria("GCS_BUCKET_PUBLICO"),
  gcsBucketPrivado: obrigatoria("GCS_BUCKET_PRIVADO"),
  gcsCredentials: JSON.parse(obrigatoria("GCS_CREDENTIALS_JSON")),
};
