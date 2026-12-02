-- Rollback for NOT_APPLIED_20261202210000_door_builder_accent_color.sql. Run by name only.
-- Restores the previous validator exactly (39 keys, search_path = pg_catalog).
-- First remove any saved accent so the dealers check still passes (only touches rows that have the key):
--   update public.dealers set door_builder_appearance = nullif(door_builder_appearance - 'accentColor', '{}'::jsonb)
--   where door_builder_appearance ? 'accentColor';
-- Those dealers then follow their Button color again.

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
          'footerBackground', 'footerText', 'footerLink', 'footerIcon', 'footerAccent'
        )
        or jsonb_typeof(entry.value) is distinct from 'string'
        or (
          (entry.value #>> '{}') not in ('primary', 'secondary')
          and (entry.value #>> '{}') !~ '^#[0-9a-fA-F]{6}$'
        )
      )
    );
$$;
