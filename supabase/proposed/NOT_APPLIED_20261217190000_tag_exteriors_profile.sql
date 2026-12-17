-- =============================================================================
-- NOT APPLIED. Do not run this against production or development.
-- Data correction for TAG Exteriors only. No other dealer is updated.
-- Logo files and logo columns are not changed.
--
-- Confirmed from https://tagexteriors.com/ on December 17, 2026:
--   the public site shows (317) 757-5005 and ZIP 46227.
-- Official company name: TAG Exteriors.
-- The live row currently stores company_name "Tag Exterior", phone null, zip null.
-- Rollback: NOT_APPLIED_20261217190000_tag_exteriors_profile_rollback.sql
-- =============================================================================

update public.dealers
set company_name = 'TAG Exteriors',
    phone = '(317) 757-5005',
    zip = '46227',
    updated_at = now()
where id = '63a30db7-9ac6-4d73-87bb-ed2e1906467b'
  and slug = 'tag-exteriors';
