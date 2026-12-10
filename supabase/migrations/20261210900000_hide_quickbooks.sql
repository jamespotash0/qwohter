-- QuickBooks was removed from the app; its functions are gone. Hide the cards, keep the rows and data.
UPDATE public.available_integrations SET is_enabled = false WHERE integration_type LIKE 'quickbooks%';
