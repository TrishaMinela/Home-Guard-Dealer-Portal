-- =============================================================================
-- NOT APPLIED. Do not run this against production or development.
-- Data correction for TAG Exteriors only. No other dealer is updated.
-- Logo files and logo columns are not changed.
--
-- Confirmed from https://tagexteriors.com/ on December 17, 2026:
--   the public site shows (317) 757-5005 and ZIP 46227.
-- Official company name: TAG Exteriors.
-- Verified on HGI Portal Dev. Website, phone and ZIP are already correct.
-- Recheck this exact row before approval. Do not overwrite subsequent edits.
update public.dealers
set company_name = 'TAG Exteriors', updated_at = now()
where id = '63a30db7-9ac6-4d73-87bb-ed2e1906467b'
  and slug = 'tag-exteriors'
  and company_name = 'Tag Exterior'
  and website = 'https://tagexteriors.com/'
  and phone = '(317) 757-5005'
  and zip = '46227';
