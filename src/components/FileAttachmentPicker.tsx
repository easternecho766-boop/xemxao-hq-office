import React, { useRef, useState } from 'react';
import { FileCode, FileText, Image as ImageIcon, Loader2, Paperclip, X } from 'lucide-react';
import type { UploadedAttachment } from '../shared/types.ts';

interface FileAttachmentPickerProps {
  attachments: UploadedAttachment[];
  onChange: (next: UploadedAttachment[]) => void;
  onError?: (msg: string) => void;
  compact?: boolean;
  disabled?: boolean;
  maxFiles?: number;
}

const ACCEPTED_FILE_TYPES =
  '.pdf,.docx,.png,.jpg,.jpeg,.webp,.gif,.ts,.tsx,.js,.jsx,.py,.php,.dart,.go,.rs,.java,.kt,.swift,.sql,.json,.yaml,.yml,.md,.txt,.html,.css,.scss,.sh,.xml,.toml,.csv,.prisma,.graphql';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error(`Could not read "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

export const FileAttachmentPicker: React.FC<FileAttachmentPickerProps> = ({
  attachments,
  onChange,
  onError,
  compact = false,
  disabled = false,
  maxFiles = 4,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [parsing, setParsing] = useState(false);

  const handleSelectFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (selected.length === 0) return;

    const remainingSlots = Math.max(0, maxFiles - attachments.length);
    if (remainingSlots === 0) {
      onError?.(`Maximum ${maxFiles} attachments allowed per message.`);
      return;
    }

    const toProcess = selected.slice(0, remainingSlots);
    setParsing(true);
    try {
      const payloadFiles = await Promise.all(
        toProcess.map(async (file) => {
          if (file.size > 6 * 1024 * 1024) {
            throw new Error(`"${file.name}" exceeds the 6 MB per-file limit.`);
          }
          const base64Data = await readFileAsBase64(file);
          return {
            name: file.name,
            mimeType: file.type || '',
            base64Data,
          };
        })
      );

      const resp = await fetch('/api/files/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ files: payloadFiles }),
      });
      const data = (await resp.json()) as { attachments?: UploadedAttachment[]; error?: string };
      if (!resp.ok || !data.attachments) {
        throw new Error(data.error || 'Could not parse uploaded file.');
      }

      onChange([...attachments, ...data.attachments].slice(0, maxFiles));
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'File upload failed.');
    } finally {
      setParsing(false);
    }
  };

  const renderIcon = (kind: UploadedAttachment['kind']) => {
    if (kind === 'image') return <ImageIcon className="w-3 h-3 text-sky-400 shrink-0" />;
    if (kind === 'code') return <FileCode className="w-3 h-3 text-emerald-400 shrink-0" />;
    return <FileText className="w-3 h-3 text-amber-400 shrink-0" />;
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPTED_FILE_TYPES}
        onChange={(e) => void handleSelectFiles(e)}
        className="hidden"
      />
      <button
        type="button"
        disabled={disabled || parsing || attachments.length >= maxFiles}
        onClick={() => inputRef.current?.click()}
        className={`${
          compact ? 'h-9 w-9' : 'px-2.5 py-1.5 text-xs gap-1.5'
        } rounded-lg border border-slate-700/80 bg-[#0B101B] hover:border-amber-500/60 text-slate-300 hover:text-white disabled:opacity-45 inline-flex items-center justify-center shrink-0 transition-colors`}
        title="Attach PDF, Word (.docx), image, or code files (max 4 files, 6 MB each)"
        aria-label="Attach files"
      >
        {parsing ? <Loader2 className="w-4 h-4 animate-spin text-amber-400" /> : <Paperclip className="w-4 h-4" />}
        {!compact && <span>{parsing ? 'Reading...' : `Attach (${attachments.length}/${maxFiles})`}</span>}
      </button>

      {!compact && attachments.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 w-full pt-1">
          {attachments.map((att) => (
            <span
              key={att.id}
              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-slate-700 bg-[#0B101B] text-[11px] text-slate-200 max-w-[230px]"
            >
              {renderIcon(att.kind)}
              <span className="truncate">{att.name}</span>
              <span className="text-[10px] font-mono text-slate-500 shrink-0">{formatBytes(att.sizeBytes)}</span>
              <button
                type="button"
                onClick={() => onChange(attachments.filter((a) => a.id !== att.id))}
                className="text-slate-400 hover:text-rose-300 shrink-0"
                aria-label={`Remove ${att.name}`}
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}
    </>
  );
};

export const AttachmentChipsBar: React.FC<{
  attachments: UploadedAttachment[];
  onRemove: (id: string) => void;
}> = ({ attachments, onRemove }) => {
  if (attachments.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {attachments.map((att) => (
        <span
          key={att.id}
          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-slate-700 bg-[#0B101B] text-[11px] text-slate-200 max-w-[220px]"
        >
          {att.kind === 'image' ? (
            <ImageIcon className="w-3 h-3 text-sky-400 shrink-0" />
          ) : att.kind === 'code' ? (
            <FileCode className="w-3 h-3 text-emerald-400 shrink-0" />
          ) : (
            <FileText className="w-3 h-3 text-amber-400 shrink-0" />
          )}
          <span className="truncate">{att.name}</span>
          <span className="text-[10px] font-mono text-slate-500 shrink-0">{formatBytes(att.sizeBytes)}</span>
          <button
            type="button"
            onClick={() => onRemove(att.id)}
            className="text-slate-400 hover:text-rose-300 shrink-0"
            aria-label={`Remove ${att.name}`}
          >
            <X className="w-3 h-3" />
          </button>
        </span>
      ))}
    </div>
  );
};
