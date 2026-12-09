-- Decisão da coordenação sobre a presença de cada monitor no evento.
ALTER TABLE "inscricoes_monitoria" ADD COLUMN "presencaCumprida" BOOLEAN;
ALTER TABLE "inscricoes_monitoria" ADD COLUMN "presencaDecididaEm" TIMESTAMP(3);
ALTER TABLE "inscricoes_monitoria" ADD COLUMN "presencaDecididaPorId" TEXT;
