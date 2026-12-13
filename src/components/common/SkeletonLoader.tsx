import React from 'react';

export const Skeleton: React.FC<{
  className?: string;
  variant?: 'rectangular' | 'rounded' | 'circular';
  style?: React.CSSProperties;
}> = ({ className = '', variant = 'rounded', style }) => {
  const variantClass =
    variant === 'circular'
      ? 'rounded-full'
      : variant === 'rounded'
      ? 'rounded-2xl'
      : 'rounded-none';

  return (
    <div
      aria-hidden="true"
      style={style}
      className={`relative overflow-hidden bg-slate-200/70 dark:bg-slate-800/60 animate-pulse ${variantClass} ${className}`}
    >
      <div className="absolute inset-0 -translate-x-full animate-[shimmer_2s_infinite] bg-gradient-to-r from-transparent via-white/20 dark:via-white/5 to-transparent motion-reduce:animate-none" />
    </div>
  );
};

export const SkeletonStatCard: React.FC = () => {
  return (
    <div className="p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] space-y-3 min-h-[140px]">
      <div className="flex items-center justify-between">
        <Skeleton className="h-4 w-28" />
        <Skeleton variant="circular" className="w-8 h-8" />
      </div>
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-3 w-24" />
    </div>
  );
};

export const SkeletonTable: React.FC<{ rows?: number }> = ({ rows = 5 }) => {
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl overflow-hidden shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)]">
      <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
        <Skeleton className="h-5 w-44" />
        <Skeleton className="h-8 w-24 rounded-full" />
      </div>
      <div className="divide-y divide-slate-100 dark:divide-slate-800">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="p-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 flex-1">
              <Skeleton variant="circular" className="w-9 h-9 shrink-0" />
              <div className="space-y-1.5 flex-1">
                <Skeleton className="h-3.5 w-3/4 max-w-[200px]" />
                <Skeleton className="h-2.5 w-1/2 max-w-[120px]" />
              </div>
            </div>
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-6 w-16 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
};

export const SkeletonChart: React.FC = () => {
  return (
    <div className="p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] space-y-4">
      <div className="flex justify-between items-center">
        <Skeleton className="h-5 w-36" />
        <Skeleton className="h-6 w-20 rounded-full" />
      </div>
      <div className="h-48 flex items-end justify-between gap-2 pt-6">
        {Array.from({ length: 12 }).map((_, i) => (
          <Skeleton
            key={i}
            className="w-full"
            style={{ height: `${20 + ((i * 19) % 75)}%` }}
          />
        ))}
      </div>
    </div>
  );
};
