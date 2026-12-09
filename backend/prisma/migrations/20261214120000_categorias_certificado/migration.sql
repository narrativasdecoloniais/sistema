-- Categorias extras de certificado da equipe (ex.: "Intérprete de Libras"):
-- um certificado EQUIPE_EVENTO com modelo e lista próprios. Só aditiva — os
-- modelos, membros e certificados existentes ficam sem categoria.

CREATE TABLE "categorias_certificado" (
    "id" TEXT NOT NULL,
    "edicaoId" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "ordem" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "categorias_certificado_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "categorias_certificado_edicaoId_idx" ON "categorias_certificado"("edicaoId");

ALTER TABLE "categorias_certificado" ADD CONSTRAINT "categorias_certificado_edicaoId_fkey" FOREIGN KEY ("edicaoId") REFERENCES "edicoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "membros_equipe" ADD COLUMN "categoriaId" TEXT;
ALTER TABLE "certificados" ADD COLUMN "categoriaId" TEXT;
ALTER TABLE "modelos_certificado" ADD COLUMN "categoriaId" TEXT;
ALTER TABLE "modelos_certificado" ADD COLUMN "categoriaChave" TEXT NOT NULL DEFAULT '';

CREATE INDEX "membros_equipe_categoriaId_idx" ON "membros_equipe"("categoriaId");
CREATE INDEX "certificados_categoriaId_idx" ON "certificados"("categoriaId");

ALTER TABLE "membros_equipe" ADD CONSTRAINT "membros_equipe_categoriaId_fkey" FOREIGN KEY ("categoriaId") REFERENCES "categorias_certificado"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "certificados" ADD CONSTRAINT "certificados_categoriaId_fkey" FOREIGN KEY ("categoriaId") REFERENCES "categorias_certificado"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "modelos_certificado" ADD CONSTRAINT "modelos_certificado_categoriaId_fkey" FOREIGN KEY ("categoriaId") REFERENCES "categorias_certificado"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A unicidade do modelo passa a incluir a categoria ("" = sem categoria, o
-- que mantém um modelo por edição e tipo para todos os registros atuais).
DROP INDEX "modelos_certificado_edicaoId_tipo_key";
CREATE UNIQUE INDEX "modelos_certificado_edicaoId_tipo_categoriaChave_key" ON "modelos_certificado"("edicaoId", "tipo", "categoriaChave");
