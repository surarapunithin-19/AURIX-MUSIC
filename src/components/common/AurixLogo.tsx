import React from 'react';

interface AurixLogoProps {
  className?: string;
}

export const AurixLogo: React.FC<AurixLogoProps> = ({ className = 'w-6 h-6' }) => (
  <svg
    viewBox="0 0 32 32"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    className={className}
  >
    <path
      d="M16 4L5.5 27H10.5L16 14.5L21.5 27H26.5L16 4Z"
      fill="currentColor"
      fillOpacity="0.95"
    />
    <path
      d="M12.2 21.5H19.8L21.3 25H10.7L12.2 21.5Z"
      fill="currentColor"
      fillOpacity="0.45"
    />
  </svg>
);
