-- Day of the month an obligation is due. Existing ones (the rent) are due on the 1st.
ALTER TABLE "FinanceObligation" ADD COLUMN "dueDay" INTEGER NOT NULL DEFAULT 1;
