-- Lista de presença dos monitores: local (centro + raio) por edição, entradas
-- registradas pelo monitor dentro do raio e conferência por monitor e dia.
ALTER TABLE "edicoes" ADD COLUMN "latitudePresencaMonitoria" DOUBLE PRECISION;
ALTER TABLE "edicoes" ADD COLUMN "longitudePresencaMonitoria" DOUBLE PRECISION;
ALTER TABLE "edicoes" ADD COLUMN "raioPresencaMonitoriaM" INTEGER;

CREATE TYPE "OrigemPresencaMonitoria" AS ENUM ('GEOLOCALIZACAO', 'EQUIPE');

CREATE TABLE "presencas_monitoria" (
    "id" TEXT NOT NULL,
    "inscricaoMonitoriaId" TEXT NOT NULL,
    "edicaoId" TEXT NOT NULL,
    "dia" TEXT NOT NULL,
    "registradoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "precisaoM" DOUBLE PRECISION,
    "distanciaM" DOUBLE PRECISION,
    "origem" "OrigemPresencaMonitoria" NOT NULL DEFAULT 'GEOLOCALIZACAO',
    "registradaPorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "presencas_monitoria_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "presencas_monitoria_inscricaoMonitoriaId_dia_idx" ON "presencas_monitoria"("inscricaoMonitoriaId", "dia");
CREATE INDEX "presencas_monitoria_edicaoId_dia_idx" ON "presencas_monitoria"("edicaoId", "dia");
ALTER TABLE "presencas_monitoria" ADD CONSTRAINT "presencas_monitoria_inscricaoMonitoriaId_fkey" FOREIGN KEY ("inscricaoMonitoriaId") REFERENCES "inscricoes_monitoria"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "presencas_monitoria" ADD CONSTRAINT "presencas_monitoria_edicaoId_fkey" FOREIGN KEY ("edicaoId") REFERENCES "edicoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "conferencias_presenca_monitoria" (
    "id" TEXT NOT NULL,
    "inscricaoMonitoriaId" TEXT NOT NULL,
    "edicaoId" TEXT NOT NULL,
    "dia" TEXT NOT NULL,
    "validado" BOOLEAN NOT NULL,
    "observacao" TEXT,
    "conferidoPorId" TEXT,
    "conferidoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "conferencias_presenca_monitoria_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "conferencias_presenca_monitoria_inscricaoMonitoriaId_dia_key" ON "conferencias_presenca_monitoria"("inscricaoMonitoriaId", "dia");
CREATE INDEX "conferencias_presenca_monitoria_edicaoId_dia_idx" ON "conferencias_presenca_monitoria"("edicaoId", "dia");
ALTER TABLE "conferencias_presenca_monitoria" ADD CONSTRAINT "conferencias_presenca_monitoria_inscricaoMonitoriaId_fkey" FOREIGN KEY ("inscricaoMonitoriaId") REFERENCES "inscricoes_monitoria"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "conferencias_presenca_monitoria" ADD CONSTRAINT "conferencias_presenca_monitoria_edicaoId_fkey" FOREIGN KEY ("edicaoId") REFERENCES "edicoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
