import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OnlineOnlyBanner: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="max-w-md w-full rounded-2xl bg-white dark:bg-zinc-900 border border-amber-300 dark:border-amber-700 p-6 text-center shadow-2xl">
        <div className="mx-auto w-12 h-12 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center justify-center mb-4">
          <WifiOff className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-bold text-stone-900 dark:text-zinc-100">
          انقطع الاتصال بالإنترنت
        </h2>
        <p className="mt-2 text-sm text-stone-600 dark:text-zinc-300 leading-relaxed">
          تعمل منصة «الكشاف التونسي» عبر الإنترنت فقط لضمان مزامنة البيانات وحفظ التعديلات بأمان في قاعدة البيانات السحابية. يرجى إعادة الاتصال للمتابعة.
        </p>
      </div>
    </div>
  );
};
