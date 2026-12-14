import React, { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { AnimatePresence, motion } from 'motion/react';
import { X, Copy, Check, ExternalLink, RefreshCw, Globe } from 'lucide-react';

interface PairingModalProps {
  open: boolean;
  childName: string;
  pairingCode: string;
  paired: boolean;
  onClose: () => void;
  onRegenerateCode: () => Promise<void>;
}

const EASE_OUT = [0.16, 1, 0.3, 1] as const;

export const PairingModal: React.FC<PairingModalProps> = ({
  open,
  childName,
  pairingCode,
  paired,
  onClose,
  onRegenerateCode,
}) => {
  const [copied, setCopied] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [regenerating, setRegenerating] = useState(false);

  const isDevPreview = window.location.hostname.startsWith('ais-dev-');
  const sharedOrigin = isDevPreview
    ? window.location.origin.replace('://ais-dev-', '://ais-pre-')
    : window.location.origin;
  const pairUrl = `${window.location.origin}/?mode=child&pair=${pairingCode}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(pairUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(pairingCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleRegen = async () => {
    setRegenerating(true);
    try {
      await onRegenerateCode();
    } finally {
      setRegenerating(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-sm p-4 overflow-y-auto"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.22, ease: EASE_OUT }}
            className="w-full max-w-md bg-[#f1f3f6] rounded-[28px] shadow-2xl overflow-hidden border border-white/70 my-auto"
          >
            <div className="flex items-center justify-between px-6 py-4 bg-white border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Hubungkan Perangkat {childName}
                </h3>
                <p className="text-xs text-[#2481CC] font-medium mt-0.5">
                  {paired ? 'Perangkat sudah terhubung' : 'Menunggu perangkat anak'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup modal"
                className="w-9 h-9 rounded-full bg-[#f1f3f6] flex items-center justify-center text-slate-600 hover:bg-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 max-h-[82vh] overflow-y-auto">
              {isDevPreview && (
                <div className="rounded-[22px] bg-amber-50 border border-amber-200 p-4 space-y-2.5">
                  <div className="flex items-start gap-2.5">
                    <span className="w-8 h-8 rounded-full bg-amber-500 text-white flex items-center justify-center shrink-0">
                      <Globe className="w-4 h-4" />
                    </span>
                    <div className="min-w-0 text-xs text-amber-950 leading-relaxed">
                      <div className="font-bold">Dipindai di HP lain? Buka Link Publik dulu</div>
                      <p className="text-amber-900/90 mt-0.5">
                        Anda sedang membuka mode pratinjau developer yang hanya bisa dibuka akun Anda. Agar HP anak bisa memindai QR tanpa terkunci, buka dasbor di <strong>Link Publik</strong> lalu pindai QR dari sana.
                      </p>
                    </div>
                  </div>
                  <a
                    href={sharedOrigin}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-amber-500 text-white text-xs font-semibold hover:bg-amber-600 transition-colors shadow-xs"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Buka Dasbor di Link Publik
                  </a>
                </div>
              )}

              <div className="tg-card rounded-[24px] p-5 flex flex-col items-center">
                <div className="bg-white p-3 rounded-2xl border border-slate-100 shadow-xs">
                  <QRCodeSVG value={pairUrl} size={156} level="M" />
                </div>
                <div className="mt-4 flex items-center gap-2">
                  <p className="text-xs font-medium text-slate-500">Kode Pairing 6 Digit</p>
                  <button
                    type="button"
                    onClick={() => void handleCopyCode()}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2481CC] hover:text-[#1b6cb0] cursor-pointer"
                  >
                    {copiedCode ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copiedCode ? 'Tersalin' : 'Salin Kode'}
                  </button>
                </div>
                <div className="mt-2 flex items-center gap-1.5">
                  {pairingCode.split('').map((digit, idx) => (
                    <span
                      key={idx}
                      className="w-10 h-11 rounded-2xl bg-[#f1f3f6] flex items-center justify-center text-xl font-mono font-bold text-slate-900 tabular-nums"
                    >
                      {digit}
                    </span>
                  ))}
                </div>
              </div>

              <div className="tg-card rounded-[22px] p-4 space-y-1.5 text-xs text-slate-600 leading-relaxed">
                <p>
                  <strong>1.</strong> Buka kamera atau pemindai QR di HP anak, lalu pindai kode QR di atas.
                </p>
                <p>
                  <strong>2.</strong> Perangkat anak akan terhubung otomatis, atau masukkan 6 digit angka di menu{' '}
                  <strong>Mode Perangkat Anak</strong>.
                </p>
              </div>

              <div className="flex flex-wrap gap-2.5">
                <motion.button
                  whileTap={{ scale: 0.97 }}
                  type="button"
                  onClick={() => void handleCopy()}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-full bg-[#3390EC] text-white text-xs font-semibold hover:bg-[#2481CC] transition-colors cursor-pointer whitespace-nowrap shadow-xs"
                >
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  {copied ? 'Tautan Disalin' : 'Salin Tautan Anak'}
                </motion.button>

                <a
                  href={pairUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-full bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 transition-colors whitespace-nowrap shadow-xs"
                >
                  <ExternalLink className="w-4 h-4 text-[#2481CC]" />
                  Buka Tab Anak
                </a>
              </div>

              <button
                type="button"
                disabled={regenerating}
                onClick={() => void handleRegen()}
                className="w-full inline-flex items-center justify-center gap-2 py-2 text-xs font-semibold text-[#2481CC] hover:text-[#1b6cb0] transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${regenerating ? 'animate-spin' : ''}`} />
                Buat Kode Pairing Baru
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
