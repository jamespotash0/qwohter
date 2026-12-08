import { useState } from "react";
import { InlineError } from "@/components/common/InlineError";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PhoneInput } from "@/components/ui/phone-input";
import MapboxInput from "@/components/common/inputs/MapboxInput";
import { validators } from "@/utils/validation";
import { IndustrySelector } from "@/components/auth/IndustrySelector";
import { FoundViaSelector } from "@/components/auth/FoundViaSelector";
import { AuthButton, SupportLine } from "@/components/auth/AuthShell";

interface CompanyInfoSetupFormProps {
  phone: string;
  fax: string;
  address: string;
  website: string;
  industry: string;
  foundVia: string;
  loading: boolean;
  onPhoneChange: (phone: string) => void;
  onFaxChange: (fax: string) => void;
  onAddressChange: (address: string) => void;
  onWebsiteChange: (website: string) => void;
  onIndustryChange: (industry: string) => void;
  onFoundViaChange: (foundVia: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  error?: string | null;
}

export const CompanyInfoSetupForm: React.FC<CompanyInfoSetupFormProps> = ({
  phone,
  fax,
  address,
  website,
  industry,
  foundVia,
  loading,
  onPhoneChange,
  onFaxChange,
  onAddressChange,
  onWebsiteChange,
  onIndustryChange,
  onFoundViaChange,
  onSubmit,
  error,
}) => {
  const [validationErrors, setValidationErrors] = useState<{[key: string]: string}>({});
  const [touched, setTouched] = useState<{[key: string]: boolean}>({});

  const validateField = (field: string, value: string) => {
    let validation: { isValid: boolean; error?: string } = { isValid: true, error: undefined };

    switch (field) {
      case 'phone':
        validation = validators.phoneNumber(value);
        break;
      case 'fax':
        if (value) validation = validators.phoneNumber(value);
        break;
      case 'website':
        validation = validators.website(value);
        break;
      default:
        break;
    }

    setValidationErrors(prev => ({
      ...prev,
      [field]: validation.error
    }) as any);

    return validation.isValid;
  };

  const handlePhoneChange = (value: string) => {
    onPhoneChange(value);
    validateField('phone', value);
    setTouched(prev => ({ ...prev, phone: true }));
  };

  const handleFaxChange = (value: string) => {
    onFaxChange(value);
    validateField('fax', value);
    setTouched(prev => ({ ...prev, fax: true }));
  };

  const handleWebsiteChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    onWebsiteChange(value);
    if (value.trim()) {
      validateField('website', value);
    } else {
      setValidationErrors(prev => {
        const { website, ...rest } = prev;
        return rest;
      });
    }
    setTouched(prev => ({ ...prev, website: true }));
  };

  const hasValidationErrors = Object.values(validationErrors).some(error => error !== undefined);

  return (
    <div className="space-y-5">
      <form onSubmit={onSubmit} className="space-y-5">
        {/* Phone & Fax */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <PhoneInput
            id="phone"
            value={phone}
            onChange={handlePhoneChange}
            label="Phone number"
            placeholder="(555) 123-4567"
            disabled={loading}
            error={touched.phone ? validationErrors.phone : undefined}
            showValidation={false}
          />
          <PhoneInput
            id="fax"
            value={fax}
            onChange={handleFaxChange}
            label="Fax number"
            placeholder="(555) 123-4567"
            disabled={loading}
            error={touched.fax ? validationErrors.fax : undefined}
            showValidation={false}
          />
        </div>

        {/* Address */}
        <div className="space-y-2">
          <MapboxInput
            id="address"
            label="Business address"
            value={address}
            onChange={onAddressChange}
            placeholder="Start typing your address..."
            required={false}
          />
        </div>

        {/* Website & Industry */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="website">Website</Label>
            <Input
              id="website"
              value={website}
              onChange={handleWebsiteChange}
              placeholder="https://yourcompany.com"
              className={touched.website && validationErrors.website ? 'border-red-600 focus:border-red-600 focus:ring-red-600' : ''}
              disabled={loading}
            />
            {touched.website && <InlineError message={validationErrors.website} />}
          </div>
          <IndustrySelector
            value={industry}
            onChange={onIndustryChange}
            required={false}
            disabled={loading}
          />
        </div>

        {/* Found Via */}
        <div className="pt-1">
          <FoundViaSelector
            value={foundVia}
            onChange={onFoundViaChange}
            required={false}
            disabled={loading}
          />
        </div>

        <InlineError message={error} />
        <AuthButton type="submit" busy={loading} busyLabel="Saving…" disabled={hasValidationErrors}>Finish setup</AuthButton>
      </form>
      <div className="space-y-1">
        <p className="text-sm text-[var(--content-muted-text)]">You can change any of this later in Settings.</p>
        <SupportLine />
      </div>
    </div>
  );
};
