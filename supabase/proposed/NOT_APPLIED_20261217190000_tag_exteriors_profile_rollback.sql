-- =============================================================================
-- NOT APPLIED. Rollback for NOT_APPLIED_20261217190000_tag_exteriors_profile.sql
-- Verified on HGI Portal Dev. Website, phone and ZIP are already correct.
-- Recheck this exact row before approval. Do not overwrite subsequent edits.
update public.dealers
set company_name = 'Tag Exterior', updated_at = now()
where id = '63a30db7-9ac6-4d73-87bb-ed2e1906467b'
  and slug = 'tag-exteriors'
  and company_name = 'TAG Exteriors'
  and website = 'https://tagexteriors.com/'
  and phone = '(317) 757-5005'
  and zip = '46227';
