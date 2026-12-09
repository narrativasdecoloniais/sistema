-- Layout padrão da edição por orientação (A4 paisagem / retrato), usado pelos
-- modelos de certificado que optarem por ele. Só aditiva: os modelos atuais
-- entram com usarLayoutPadrao = false, então nenhum certificado muda.

CREATE TYPE "OrientacaoCertificado" AS ENUM ('PAISAGEM', 'RETRATO');

CREATE TABLE "layouts_certificado" (
    "id" TEXT NOT NULL,
    "edicaoId" TEXT NOT NULL,
    "orientacao" "OrientacaoCertificado" NOT NULL,
    "imagemFundo" TEXT,
    "larguraFundo" INTEGER,
    "alturaFundo" INTEGER,
    "margemSuperior" DOUBLE PRECISION NOT NULL,
    "margemInferior" DOUBLE PRECISION NOT NULL,
    "margemEsquerda" DOUBLE PRECISION NOT NULL,
    "margemDireita" DOUBLE PRECISION NOT NULL,
    "alinhamento" "AlinhamentoCertificado" NOT NULL DEFAULT 'CENTRO',
    "alinhamentoVertical" "AlinhamentoVerticalCertificado" NOT NULL DEFAULT 'CENTRO',
    "fonte" "FonteCertificado" NOT NULL DEFAULT 'ARCHIVO',
    "tamanhoFonte" DOUBLE PRECISION NOT NULL DEFAULT 16,
    "entrelinha" DOUBLE PRECISION NOT NULL DEFAULT 1.4,
    "corTexto" TEXT NOT NULL DEFAULT '#2B2622',
    "esquerdaQr" DOUBLE PRECISION NOT NULL,
    "topoQr" DOUBLE PRECISION NOT NULL,
    "tamanhoQr" DOUBLE PRECISION NOT NULL DEFAULT 24,
    "alinhamentoCodigoQr" "AlinhamentoCertificado" NOT NULL DEFAULT 'CENTRO',
    "corQr" TEXT NOT NULL DEFAULT '#000000',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "layouts_certificado_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "layouts_certificado_edicaoId_orientacao_key" ON "layouts_certificado"("edicaoId", "orientacao");

ALTER TABLE "layouts_certificado" ADD CONSTRAINT "layouts_certificado_edicaoId_fkey" FOREIGN KEY ("edicaoId") REFERENCES "edicoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "modelos_certificado" ADD COLUMN "usarLayoutPadrao" BOOLEAN NOT NULL DEFAULT false;
