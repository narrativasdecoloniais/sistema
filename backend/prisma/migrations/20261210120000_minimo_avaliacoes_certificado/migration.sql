-- Quantas decisões registradas o avaliador precisa ter para receber o
-- certificado de avaliação. 1 = regra antiga; 0 = todo avaliador cadastrado
-- na edição (ex.: avaliação feita fora do sistema, no Even3).
ALTER TABLE "edicoes" ADD COLUMN "certificadoAvaliadorMinimo" INTEGER NOT NULL DEFAULT 1;
