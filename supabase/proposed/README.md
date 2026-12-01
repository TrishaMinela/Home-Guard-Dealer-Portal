# Proposed SQL status

These files were written for review before they were run. The first four forward files below are now live on HGI Portal Dev (`udbcnpjtwhmjzpjjhoph`). The filenames still start with `NOT_APPLIED_` so the original paths stay in git history, in the tests, and in the rollback comments. Do not run a forward file again.

Each live version is also stored in `supabase/migrations` under the version already recorded in `supabase_migrations.schema_migrations`. A database push matches on that version and will not run it a second time on HGI Portal Dev.

The rollback files are not in `supabase/migrations`. They are only for recovery.

| File | Live version | Applied (EST) | Status | Rollback |
| --- | --- | --- | --- | --- |
| `NOT_APPLIED_20261127000000_block_inactive_dealer_portal_access.sql` | `20261130160548` | November 30, 2026, 11:05:48 AM | Applied on HGI Portal Dev. Do not reapply. | `NOT_APPLIED_20261127000000_block_inactive_dealer_portal_access_rollback.sql` |
| `NOT_APPLIED_20261130000000_dealer_logo_permissions.sql` | `20261130160618` | November 30, 2026, 11:06:18 AM | Applied on HGI Portal Dev. Do not reapply. | `NOT_APPLIED_20261130000000_dealer_logo_permissions_rollback.sql` |
| `NOT_APPLIED_20261130010000_dealer_onboarding_checklist.sql` | `20261130173253` | November 30, 2026, 12:32 PM | Applied on HGI Portal Dev. Do not reapply. | `NOT_APPLIED_20261130010000_dealer_onboarding_checklist_rollback.sql` |
| `NOT_APPLIED_20261130180500_dealer_onboarding_checklist_tighten_grants.sql` | `20261130181759` | November 30, 2026, 1:17:59 PM | Applied on HGI Portal Dev. Do not reapply. | `NOT_APPLIED_20261130180500_dealer_onboarding_checklist_tighten_grants_rollback.sql` |
| `NOT_APPLIED_20261201180000_add_dealer_logo_widths.sql` | None | Not applied | **Not applied. Needs Trisha's approval.** Apply this one file by name on HGI Portal Dev only. Do not run a database push. | `NOT_APPLIED_20261201180000_add_dealer_logo_widths_rollback.sql` |

The tighter-grants file that was applied has sha256 `f39d669437fe16686712bf20ced4a0e80b9adfbace8b8b4d89b0d085d8663718`. Its rollback has sha256 `cff88fc3ed0836c1991e7350b9b7c042f227ba10a5d65d9a9fb70468f9d151c8`.

The logo-width file adds six optional columns to `dealers`, all null: four logo widths and the Header and Hero logo choices (`logo_header_choice`, `logo_hero_choice`: Logo 1, Logo 2, both, or none). Nothing on the website changes until a dealer saves. It also adds one function for Dealer Admins, `update_my_dealer_logo_layout`, which saves the Header and Hero logo choices, Logo 2 display, homepage spot, variations and widths in a single update (all or nothing), writes only the keys it is sent, returns nothing, and cannot be run by signed-out (anon) users. The Portal and Door Builder work with or without it: before it is applied, the Portal keeps the current homepage spot and Logo 2 controls with the width controls turned off, and the Door Builder shows every logo where and how it does today. Rollback: run the rollback file by name (never a database push) after the Portal and Door Builder builds that tolerate the missing columns are live; it drops the function, two checks and six columns, so saved widths and choices are lost and every dealer goes back to the spot and Logo 2 display they had.
