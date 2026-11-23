-- Seções do admin liberadas, por edição, aos monitores selecionados.
ALTER TABLE "edicoes" ADD COLUMN "secoesMonitores" "SecaoAdmin"[] DEFAULT ARRAY[]::"SecaoAdmin"[];
