-- =============================================================================
-- NOT APPLIED. Rollback for NOT_APPLIED_20261217190000_tag_exteriors_profile.sql
-- Restores the TAG Exteriors row to the December 17, 2026 snapshot:
--   company_name "Tag Exterior", phone null, zip null.
-- Logo files and logo columns are not changed.
-- =============================================================================

update public.dealers
set company_name = 'Tag Exterior',
    phone = null,
    zip = null,
    updated_at = now()
where id = '63a30db7-9ac6-4d73-87bb-ed2e1906467b'
  and slug = 'tag-exteriors';
