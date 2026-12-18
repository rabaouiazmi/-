import React, { useState } from 'react';

export const OFFICIAL_LOGO_SRC = '/assets/aistudio/logo_3a4e2348.png';

interface OfficialLogoSlotProps {
  logoUrl?: string | null;
  size?: 'sm' | 'md' | 'lg';
}

/**
 * Displays the official Scouts Tunisia emblem (/assets/aistudio/logo_3a4e2348.png)
 * or an optional custom troop emblem override.
 */
export const OfficialLogoSlot: React.FC<OfficialLogoSlotProps> = ({ logoUrl, size = 'md' }) => {
  const [customFailed, setCustomFailed] = useState(false);
  const src = logoUrl && !customFailed ? logoUrl : OFFICIAL_LOGO_SRC;

  const dims =
    size === 'sm'
      ? 'h-10 w-10'
      : size === 'lg'
        ? 'h-24 w-24'
        : 'h-12 w-12';

  return (
    <div className={`${dims} shrink-0 rounded-full flex items-center justify-center overflow-hidden`}>
      <img
        src={src}
        alt="شعار جمعية الكشاف التونسي الرسمي"
        className="h-full w-full object-contain"
        onError={() => {
          if (logoUrl && !customFailed) {
            setCustomFailed(true);
          }
        }}
      />
    </div>
  );
};
