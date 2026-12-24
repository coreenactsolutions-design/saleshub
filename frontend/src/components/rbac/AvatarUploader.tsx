import { useEffect, useRef, useState } from 'react';
import { Camera, Crop, RotateCcw, Trash2, Upload, ZoomIn, ZoomOut } from 'lucide-react';
import { Avatar, Modal, useToast } from '@/components/ui/Primitives';

const ALLOWED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
const MAX_BYTES = 5 * 1024 * 1024;

interface AvatarUploaderProps {
  name?: string | null;
  value?: string | null;
  onChange: (dataUrl: string | null) => void;
  size?: number;
  disabled?: boolean;
}

export function AvatarUploader({ name, value, onChange, size = 84, disabled }: AvatarUploaderProps) {
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [imgObj, setImgObj] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStart = useRef({ x: 0, y: 0, ox: 0, oy: 0 });

  const handleFile = (file?: File | null) => {
    if (!file) return;
    if (!ALLOWED_TYPES.includes(file.type.toLowerCase())) {
      toast.push('Only JPG, JPEG, PNG, and WebP images are supported', 'error');
      return;
    }
    if (file.size > MAX_BYTES) {
      toast.push('Image exceeds the 5 MB limit', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const img = new Image();
      img.onload = () => {
        setImgObj(img);
        setCropSrc(result);
        setZoom(1);
        setOffset({ x: 0, y: 0 });
      };
      img.onerror = () => toast.push('Could not read the selected image', 'error');
      img.src = result;
    };
    reader.readAsDataURL(file);
  };

  useEffect(() => {
    if (!cropSrc || !imgObj || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dim = 260;
    canvas.width = dim;
    canvas.height = dim;
    ctx.clearRect(0, 0, dim, dim);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, dim, dim);

    const scaleBase = Math.max(dim / imgObj.width, dim / imgObj.height);
    const scale = scaleBase * zoom;
    const drawW = imgObj.width * scale;
    const drawH = imgObj.height * scale;
    const x = (dim - drawW) / 2 + offset.x;
    const y = (dim - drawH) / 2 + offset.y;
    ctx.drawImage(imgObj, x, y, drawW, drawH);

    // Circular mask guide
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.rect(0, 0, dim, dim);
    ctx.arc(dim / 2, dim / 2, dim / 2 - 14, 0, Math.PI * 2, true);
    ctx.fill('evenodd');
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(dim / 2, dim / 2, dim / 2 - 14, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }, [cropSrc, imgObj, zoom, offset]);

  const applyCrop = () => {
    if (!imgObj) return;
    const out = document.createElement('canvas');
    const dim = 320;
    out.width = dim;
    out.height = dim;
    const ctx = out.getContext('2d');
    if (!ctx) return;
    const scaleBase = Math.max(dim / imgObj.width, dim / imgObj.height);
    const scale = scaleBase * zoom;
    const drawW = imgObj.width * scale;
    const drawH = imgObj.height * scale;
    const ratio = dim / 260;
    const x = (dim - drawW) / 2 + offset.x * ratio;
    const y = (dim - drawH) / 2 + offset.y * ratio;
    ctx.drawImage(imgObj, x, y, drawW, drawH);
    const dataUrl = out.toDataURL('image/webp', 0.88);
    onChange(dataUrl);
    setCropSrc(null);
    setImgObj(null);
    if (inputRef.current) inputRef.current.value = '';
  };

  return (
    <div className="flex items-center gap-4">
      <div className="relative group shrink-0">
        <Avatar name={name} src={value} size={size} />
        {!disabled && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="absolute inset-0 rounded-full grid place-items-center bg-black/50 text-white opacity-0 group-hover:opacity-100 transition-opacity"
            title="Upload profile photo"
          >
            <Camera size={Math.max(16, Math.round(size * 0.28))} />
          </button>
        )}
      </div>

      <div className="space-y-1.5 min-w-0">
        <input
          ref={inputRef}
          type="file"
          accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => handleFile(e.target.files?.[0])}
        />
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
            className="btn btn-secondary btn-sm"
          >
            <Upload size={13} />
            {value ? 'Replace Photo' : 'Upload Photo'}
          </button>
          {value && !disabled && (
            <>
              <button
                type="button"
                onClick={() => {
                  const img = new Image();
                  img.onload = () => {
                    setImgObj(img);
                    setCropSrc(value);
                    setZoom(1);
                    setOffset({ x: 0, y: 0 });
                  };
                  img.src = value;
                }}
                className="btn btn-ghost btn-sm"
              >
                <Crop size={13} /> Crop
              </button>
              <button
                type="button"
                onClick={() => onChange(null)}
                className="btn btn-ghost btn-sm text-rose-600"
              >
                <Trash2 size={13} /> Remove
              </button>
            </>
          )}
        </div>
        <div className="text-[11.5px] muted">JPG, JPEG, PNG or WebP · Max 5 MB · Defaults to initials</div>
      </div>

      <Modal
        open={Boolean(cropSrc)}
        title="Crop & Position Profile Photo"
        onClose={() => {
          setCropSrc(null);
          setImgObj(null);
          if (inputRef.current) inputRef.current.value = '';
        }}
        width={420}
        footer={
          <>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setZoom(1);
                setOffset({ x: 0, y: 0 });
              }}
            >
              <RotateCcw size={13} /> Reset
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setCropSrc(null);
                setImgObj(null);
              }}
            >
              Cancel
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={applyCrop}>
              Apply Photo
            </button>
          </>
        }
      >
        <div className="flex flex-col items-center gap-4">
          <canvas
            ref={canvasRef}
            width={260}
            height={260}
            className="rounded-xl cursor-grab active:cursor-grabbing border select-none touch-none"
            style={{ borderColor: 'var(--line)', width: 260, height: 260 }}
            onPointerDown={(e) => {
              setDragging(true);
              dragStart.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
              (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!dragging) return;
              setOffset({
                x: dragStart.current.ox + (e.clientX - dragStart.current.x),
                y: dragStart.current.oy + (e.clientY - dragStart.current.y),
              });
            }}
            onPointerUp={() => setDragging(false)}
          />
          <div className="flex items-center gap-3 w-full max-w-[260px]">
            <ZoomOut size={15} className="muted shrink-0" />
            <input
              type="range"
              min={1}
              max={3}
              step={0.05}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="w-full accent-[var(--brand)]"
            />
            <ZoomIn size={15} className="muted shrink-0" />
          </div>
          <div className="text-[12px] muted text-center">Drag to center your face inside the circle, then zoom to fit.</div>
        </div>
      </Modal>
    </div>
  );
}
