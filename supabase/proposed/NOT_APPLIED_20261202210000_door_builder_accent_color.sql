-- NOT APPLIED. Needs Trisha's approval.
-- Dealer Accent Color: allow one more key, "accentColor", inside dealers.door_builder_appearance.
-- Missing / "" / "primary" = Match Button Color (every dealer today). A HEX value = a custom accent.
-- Same value rules as every other key ('primary', 'secondary' or #RRGGBB) and the same 8000-byte limit.
-- Changes no table, column, row, grant, policy or RLS. The save function update_my_dealer_door_builder_appearance
-- (auth.uid() + dealer_admin of that dealer) is NOT changed; it already calls this validator.
-- Apply this one file by name with Supabase MCP apply_migration on HGI Portal Dev (udbcnpjtwhmjzpjjhoph) only.
-- Do not run supabase db push. Rollback: NOT_APPLIED_20261202210000_door_builder_accent_color_rollback.sql

create or replace function public.door_builder_appearance_is_valid(config jsonb)
returns boolean
language sql
immutable
set search_path = pg_catalog
as $$
  select
    config is null
    or (
      jsonb_typeof(config) = 'object'
      and octet_length(config::text) <= 8000
      and not exists (
        select 1
        from jsonb_each(config) as entry(key, value)
        where entry.key not in (
          'headerBackground', 'headerText', 'headerIcon', 'headerButtonBackground', 'headerButtonText', 'headerButtonBorder', 'headerAccent',
          'bodyBackground', 'headingText', 'bodyText', 'sectionDivider', 'stepNavBackground', 'stepNavText', 'activeStep',
          'cardBackground', 'cardTitle', 'cardDescription', 'cardBorder', 'cardSelectedBorder', 'cardHoverAccent',
          'previewBackground', 'previewText', 'previewLabel', 'previewDivider', 'previewControlsBackground', 'previewControlsText',
          'primaryButtonBackground', 'primaryButtonText', 'primaryButtonBorder', 'primaryButtonHover',
          'secondaryButtonBackground', 'secondaryButtonText', 'secondaryButtonBorder', 'secondaryButtonHover',
          'footerBackground', 'footerText', 'footerLink', 'footerIcon', 'footerAccent', 'accentColor'
        )
        or jsonb_typeof(entry.value) is distinct from 'string'
        or (
          (entry.value #>> '{}') not in ('primary', 'secondary')
          and (entry.value #>> '{}') !~ '^#[0-9a-fA-F]{6}$'
        )
      )
    );
$$;
