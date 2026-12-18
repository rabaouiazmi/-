import React, { useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, Upload, Check, X } from 'lucide-react';

interface CameraDocumentCaptureProps {
  onFileSelected: (file: File) => void;
  selectedFile: File | null;
}

export const CameraDocumentCapture: React.FC<CameraDocumentCaptureProps> = ({
  onFileSelected,
  selectedFile,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const startCamera = async () => {
    setCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1600 }, height: { ideal: 1200 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 50);
    } catch {
      setCameraError('تعذر فتح كاميرا الجهاز. يرجى منح الإذن للكاميرا أو رفع ملف صورة/PDF مباشرة.');
    }
  };

  const capturePhoto = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 960;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `document-${Date.now()}.jpg`, { type: 'image/jpeg' });
        setPreviewUrl(URL.createObjectURL(file));
        onFileSelected(file);
        stopCamera();
      },
      'image/jpeg',
      0.9
    );
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.type.startsWith('image/')) {
      setPreviewUrl(URL.createObjectURL(f));
    } else {
      setPreviewUrl(null);
    }
    onFileSelected(f);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {!cameraOpen && (
          <button
            type="button"
            onClick={startCamera}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2.5 text-sm font-semibold min-h-[44px]"
          >
            <Camera className="w-4 h-4" />
            <span>تصوير الوثيقة بالكاميرا</span>
          </button>
        )}

        <label className="inline-flex items-center gap-2 rounded-xl border border-stone-300 dark:border-zinc-700 hover:bg-stone-100 dark:hover:bg-zinc-800 px-4 py-2.5 text-sm font-medium cursor-pointer min-h-[44px]">
          <Upload className="w-4 h-4" />
          <span>رفع صورة أو ملف PDF</span>
          <input
            type="file"
            accept="image/*,application/pdf"
            capture="environment"
            className="hidden"
            onChange={handleFileInput}
          />
        </label>
      </div>

      {cameraError && (
        <p className="text-xs text-red-600 dark:text-red-400">{cameraError}</p>
      )}

      {cameraOpen && (
        <div className="rounded-2xl overflow-hidden border border-stone-300 dark:border-zinc-700 bg-black">
          <video ref={videoRef} playsInline muted className="w-full max-h-80 object-contain" />
          <div className="p-3 bg-zinc-900 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={capturePhoto}
              className="inline-flex items-center gap-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white px-5 py-2.5 text-sm font-bold min-h-[44px]"
            >
              <Check className="w-4 h-4" />
              <span>التقاط الصورة</span>
            </button>
            <button
              type="button"
              onClick={stopCamera}
              className="inline-flex items-center gap-2 rounded-xl bg-zinc-700 hover:bg-zinc-600 text-white px-4 py-2.5 text-sm min-h-[44px]"
            >
              <X className="w-4 h-4" />
              <span>إلغاء</span>
            </button>
          </div>
        </div>
      )}

      {selectedFile && (
        <div className="rounded-xl border border-stone-200 dark:border-zinc-800 p-3 bg-stone-50 dark:bg-zinc-950 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-stone-800 dark:text-zinc-200 truncate">
              {selectedFile.name}
            </span>
            <button
              type="button"
              onClick={startCamera}
              className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline font-medium"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>إعادة التصوير</span>
            </button>
          </div>
          {previewUrl && (
            <img
              src={previewUrl}
              alt="معاينة الوثيقة"
              className="max-h-56 rounded-lg object-contain mx-auto border border-stone-200 dark:border-zinc-800"
            />
          )}
        </div>
      )}
    </div>
  );
};
