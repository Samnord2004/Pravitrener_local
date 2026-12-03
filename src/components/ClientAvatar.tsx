import React, { useEffect, useState } from 'react';

interface ClientAvatarProps {
  name: string;
  avatarUrl?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

export function getClientInitials(fullName: string): string {
  const parts = (fullName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'КЛ';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

const SIZE_CLASSES: Record<NonNullable<ClientAvatarProps['size']>, string> = {
  xs: 'w-7 h-7 text-[10px]',
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-14 h-14 text-base',
  xl: 'w-20 h-20 text-xl',
};

export const ClientAvatar: React.FC<ClientAvatarProps> = ({
  name,
  avatarUrl,
  size = 'md',
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const cleanUrl = (avatarUrl || '').trim();
  const dim = SIZE_CLASSES[size];

  useEffect(() => {
    setImgFailed(false);
  }, [cleanUrl]);

  if (cleanUrl && !imgFailed) {
    return (
      <img
        key={cleanUrl}
        src={cleanUrl}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${dim} rounded-full object-cover border st-border bg-slate-100 dark:bg-slate-800 shrink-0 ${className}`}
      />
    );
  }

  return (
    <div
      aria-label={name}
      className={`${dim} rounded-full st-accent-bg flex items-center justify-center font-display font-bold shrink-0 select-none ${className}`}
    >
      {getClientInitials(name)}
    </div>
  );
};
