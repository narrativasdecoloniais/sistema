-- Envio em massa do crachá virtual (QR code) + agenda do participante por
-- e-mail. O progresso fica na inscrição geral, no molde de
-- Submissao.emailResultado*: solicitado e sem enviadoEm = pendente na fila,
-- que por isso sobrevive a um restart do servidor.
ALTER TABLE "inscricoes_edicao" ADD COLUMN "emailCrachaSolicitadoEm" TIMESTAMP(3);
ALTER TABLE "inscricoes_edicao" ADD COLUMN "emailCrachaEnviadoEm" TIMESTAMP(3);
ALTER TABLE "inscricoes_edicao" ADD COLUMN "emailCrachaErro" TEXT;

CREATE INDEX "inscricoes_edicao_edicaoId_emailCrachaSolicitadoEm_idx"
  ON "inscricoes_edicao"("edicaoId", "emailCrachaSolicitadoEm");

-- Texto do e-mail do crachá, editável pela organização, um por edição.
CREATE TABLE "modelos_email_cracha" (
    "id" TEXT NOT NULL,
    "edicaoId" TEXT NOT NULL,
    "assunto" TEXT NOT NULL,
    "corpo" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "modelos_email_cracha_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "modelos_email_cracha_edicaoId_key" ON "modelos_email_cracha"("edicaoId");

ALTER TABLE "modelos_email_cracha"
  ADD CONSTRAINT "modelos_email_cracha_edicaoId_fkey"
  FOREIGN KEY ("edicaoId") REFERENCES "edicoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
