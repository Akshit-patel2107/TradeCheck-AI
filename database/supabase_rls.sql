-- ==============================================================================
-- TRADECHECK AI — POSTGRESQL & SUPABASE ROW LEVEL SECURITY (RLS) POLICIES
-- ==============================================================================
-- Apply this file on Supabase / PostgreSQL after Alembic migrations.
-- Ensures strict organisation-level tenant isolation across all 18 multi-tenant tables.
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Helper function (SECURITY INVOKER) verifying active membership in target organisation
CREATE OR REPLACE FUNCTION public.is_org_member(target_org_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organisation_members om
    WHERE om.organisation_id = target_org_id
      AND om.user_id = COALESCE(
        NULLIF(current_setting('app.current_user_id', true), ''),
        auth.uid()::text
      )
      AND om.status = 'active'
  );
$$;

-- Enable RLS across all multi-tenant tables
ALTER TABLE organisations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organisation_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE trade_parties ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE extracted_fields ENABLE ROW LEVEL SECURITY;
ALTER TABLE extraction_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE verification_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE discrepancy_findings ENABLE ROW LEVEL SECURITY;
ALTER TABLE correction_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE lc_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE compliance_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE counterparties ENABLE ROW LEVEL SECURITY;
ALTER TABLE counterparty_quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE market_research_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE trade_opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE shipments ENABLE ROW LEVEL SECURITY;
ALTER TABLE shipment_milestones ENABLE ROW LEVEL SECURITY;
ALTER TABLE receivable_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE currency_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE transaction_costs ENABLE ROW LEVEL SECURITY;
ALTER TABLE operational_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE approval_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE risk_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE insurance_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE insurance_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE musafir_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE musafir_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage_records ENABLE ROW LEVEL SECURITY;

-- Organisations & Memberships
CREATE POLICY "org_members_select_organisations" ON organisations
  FOR SELECT TO authenticated USING (public.is_org_member(id));

CREATE POLICY "org_members_select_memberships" ON organisation_members
  FOR SELECT TO authenticated USING (
    user_id = COALESCE(NULLIF(current_setting('app.current_user_id', true), ''), auth.uid()::text)
    OR public.is_org_member(organisation_id)
  );

-- Transactions (SELECT / INSERT / UPDATE / DELETE)
CREATE POLICY "org_members_select_transactions" ON transactions
  FOR SELECT TO authenticated USING (public.is_org_member(organisation_id));
CREATE POLICY "org_members_insert_transactions" ON transactions
  FOR INSERT TO authenticated WITH CHECK (public.is_org_member(organisation_id));
CREATE POLICY "org_members_update_transactions" ON transactions
  FOR UPDATE TO authenticated USING (public.is_org_member(organisation_id)) WITH CHECK (public.is_org_member(organisation_id));
CREATE POLICY "org_members_delete_transactions" ON transactions
  FOR DELETE TO authenticated USING (public.is_org_member(organisation_id));

-- Documents (SELECT / INSERT / UPDATE / DELETE)
CREATE POLICY "org_members_select_documents" ON documents
  FOR SELECT TO authenticated USING (public.is_org_member(organisation_id));
CREATE POLICY "org_members_insert_documents" ON documents
  FOR INSERT TO authenticated WITH CHECK (public.is_org_member(organisation_id));
CREATE POLICY "org_members_update_documents" ON documents
  FOR UPDATE TO authenticated USING (public.is_org_member(organisation_id)) WITH CHECK (public.is_org_member(organisation_id));
CREATE POLICY "org_members_delete_documents" ON documents
  FOR DELETE TO authenticated USING (public.is_org_member(organisation_id));

-- Scoped full access across remaining organisation tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'trade_parties',
    'document_pages',
    'extracted_fields',
    'extraction_jobs',
    'verification_jobs',
    'discrepancy_findings',
    'correction_tasks',
    'lc_records',
    'compliance_checks',
    'reports',
    'comments',
    'notifications',
    'audit_logs',
    'usage_records',
    'counterparties',
    'counterparty_quotes',
    'product_catalog',
    'market_research_notes',
    'trade_opportunities',
    'shipments',
    'shipment_milestones',
    'receivable_invoices',
    'payment_records',
    'currency_rates',
    'transaction_costs',
    'operational_tasks',
    'approval_requests',
    'risk_alerts',
    'insurance_policies',
    'insurance_claims',
    'musafir_conversations',
    'musafir_messages'
  ]
  LOOP
    EXECUTE format('CREATE POLICY "org_members_select_%I" ON %I FOR SELECT TO authenticated USING (public.is_org_member(organisation_id));', tbl, tbl);
    EXECUTE format('CREATE POLICY "org_members_insert_%I" ON %I FOR INSERT TO authenticated WITH CHECK (public.is_org_member(organisation_id));', tbl, tbl);
    EXECUTE format('CREATE POLICY "org_members_update_%I" ON %I FOR UPDATE TO authenticated USING (public.is_org_member(organisation_id)) WITH CHECK (public.is_org_member(organisation_id));', tbl, tbl);
    EXECUTE format('CREATE POLICY "org_members_delete_%I" ON %I FOR DELETE TO authenticated USING (public.is_org_member(organisation_id));', tbl, tbl);
  END LOOP;
END $$;
