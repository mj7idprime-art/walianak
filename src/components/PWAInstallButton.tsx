import React, { useState } from 'react';
import { Download, Share } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ variant?: 'compact' | 'full' }> = ({
  variant = 'compact',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`inline-flex items-center justify-center gap-2 rounded-full bg-[#3390EC] text-white font-semibold hover:bg-[#2481CC] transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs ${
          variant === 'full' ? 'w-full px-4 py-2.5 text-xs min-h-[40px]' : 'px-3.5 py-2 text-xs'
        }`}
      >
        <Download className="w-4 h-4 shrink-0" />
        Pasang Aplikasi
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center justify-center gap-2 rounded-full bg-white text-slate-700 font-semibold hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs ${
            variant === 'full' ? 'w-full px-4 py-2.5 text-xs min-h-[40px]' : 'px-3.5 py-2 text-xs'
          }`}
        >
          <Share className="w-4 h-4 shrink-0 text-[#2481CC]" />
          Pasang di iOS
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-[28px] bg-white p-6 shadow-2xl">
              <h3 className="text-base font-bold text-slate-900">Pasang di iPhone / iPad</h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                1. Ketuk tombol <strong>Bagikan (Share)</strong> di bilah bawah Safari.
                <br />
                2. Gulir ke bawah lalu pilih <strong>Tambahkan ke Layar Utama</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-full bg-[#3390EC] py-2.5 text-sm font-semibold text-white hover:bg-[#2481CC] transition-colors cursor-pointer"
              >
                Mengerti
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
