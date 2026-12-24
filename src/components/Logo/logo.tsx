import React from 'react';

// The N is a cloakroom tag: a punched hole at the top of the first stem.
// Everything is drawn in currentColor, so set the colour with a text class.
const N =
  'M6 13a9 9 0 0 1 18 0L40 38V14H58V60H40L24 35V60H6ZM15 9.5a3.75 3.75 0 1 0 0 7.5a3.75 3.75 0 1 0 0-7.5Z';
const AVA =
  'M64 60L78 14H96L110 60H92L87 43.5L82 60ZM102 14H120L125 30.5L130 14H148L134 60H116ZM140 60L154 14H172L186 60H168L163 43.5L158 60Z';

interface LogoProps {
  variant?: 'mark' | 'wordmark';
  className?: string;
}

const Logo: React.FC<LogoProps> = ({ variant = 'wordmark', className = '' }) => (
  <svg
    viewBox={variant === 'mark' ? '0 0 64 64' : '0 0 192 64'}
    className={className}
    fill="currentColor"
    role="img"
    aria-label="Nava"
  >
    <path fillRule="evenodd" d={N} />
    {variant === 'wordmark' && <path d={AVA} />}
  </svg>
);

export default Logo;
