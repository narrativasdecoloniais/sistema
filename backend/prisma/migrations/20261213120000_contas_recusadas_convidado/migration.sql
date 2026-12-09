-- Contas sugeridas que a organização recusou para a pessoa da atividade.
ALTER TABLE "atividade_pessoas" ADD COLUMN "contasRecusadas" TEXT[] DEFAULT ARRAY[]::TEXT[];
