-- Verso do certificado de participação no evento com as atividades da pessoa.
ALTER TABLE "modelos_certificado"
  ADD COLUMN "versoAtividades" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "tituloVerso" TEXT,
  ADD COLUMN "imagemFundoVerso" TEXT,
  ADD COLUMN "margemVersoHorizontal" DOUBLE PRECISION NOT NULL DEFAULT 25,
  ADD COLUMN "margemVersoVertical" DOUBLE PRECISION NOT NULL DEFAULT 22,
  ADD COLUMN "corDestaqueVerso" TEXT NOT NULL DEFAULT '#8A4B2A';
