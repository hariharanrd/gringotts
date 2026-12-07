-- Support effective-dated (versioned) master budget templates so creating a new master
-- for current/future months does not retroactively alter past months' budget calculations.

ALTER TABLE public.budget
    ADD COLUMN IF NOT EXISTS effective_month INT,
    ADD COLUMN IF NOT EXISTS effective_year INT;

-- Backfill existing master budgets to a baseline date so historical months continue resolving to them
UPDATE public.budget
SET effective_year = 2000,
    effective_month = 1
WHERE is_master = true
  AND (effective_year IS NULL OR effective_month IS NULL);

-- Replace single-master-per-user unique index with per-(user, effective_year, effective_month) unique index
DROP INDEX IF EXISTS public.budget_user_master_unique;

CREATE UNIQUE INDEX IF NOT EXISTS budget_user_master_effective_unique
    ON public.budget (user_id, effective_year, effective_month)
    WHERE is_master = true;

ALTER TABLE public.budget
    ADD CONSTRAINT chk_budget_period_fields CHECK (
        (is_master = true AND effective_month BETWEEN 1 AND 12 AND effective_year IS NOT NULL)
        OR
        (is_master = false AND month BETWEEN 1 AND 12 AND year IS NOT NULL)
    );
