"use client";

import React, { useRef, useState } from "react";
import { AlertCircle, CheckCircle2, FileUp, Loader2 } from "lucide-react";
import { API_BASE, refreshAccessToken } from "@/lib/api";

interface UploadResultItem {
  duplicate: boolean;
  document: {
    id: string;
    filename: string;
    category: string;
    processing_status: string;
  };
}

export function DocumentUploader({
  transactionId,
  onUploaded,
  disabled = false,
}: {
  transactionId: string;
  onUploaded: () => void;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<UploadResultItem[] | null>(null);

  const handleFiles = async (fileList: FileList | null) => {
    if (disabled || !fileList || fileList.length === 0) return;
    setError(null);
    setSummary(null);
    setUploading(true);

    try {
      const sendUpload = async (overrideToken?: string | null) => {
        const formData = new FormData();
        Array.from(fileList).forEach((f) => formData.append("files", f));
        const token = overrideToken ?? localStorage.getItem("tc_access_token");
        const orgId = localStorage.getItem("tc_org_id");
        return fetch(`${API_BASE}/transactions/${transactionId}/documents`, {
          method: "POST",
          headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...(orgId ? { "X-Organisation-Id": orgId } : {}),
          },
          body: formData,
        });
      };

      let res = await sendUpload();
      if (res.status === 401) {
        const newToken = await refreshAccessToken();
        if (newToken) {
          res = await sendUpload(newToken);
        }
      }

      const rawText = await res.text();
      let body: any = null;
      if (rawText) {
        try {
          body = JSON.parse(rawText);
        } catch {
          body = { detail: rawText.slice(0, 220) };
        }
      }
      if (!res.ok) {
        throw new Error(body?.detail || `Upload failed (${res.status})`);
      }
      setSummary(body?.uploaded || []);
      onUploaded();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div className="space-y-3">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!disabled) void handleFiles(e.dataTransfer.files);
        }}
        onClick={() => {
          if (!disabled) inputRef.current?.click();
        }}
        className={`rounded-xl border-2 border-dashed p-7 text-center transition-all ${
          disabled
            ? "border-slate-200 bg-slate-50 opacity-60 cursor-not-allowed"
            : dragging
              ? "cursor-pointer border-teal-600 bg-teal-50/60"
              : "cursor-pointer border-slate-200/90 bg-slate-50/70 hover:border-teal-600/60 hover:bg-white"
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".pdf,.jpg,.jpeg,.png,.tiff,.tif"
          className="hidden"
          onChange={(e) => void handleFiles(e.target.files)}
        />
        {uploading ? (
          <div className="flex flex-col items-center gap-2.5">
            <Loader2 className="w-6 h-6 text-teal-600 animate-spin" />
            <p className="text-xs font-semibold text-slate-900">
              Validating, Hashing &amp; Extracting Trade Intelligence...
            </p>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-teal-700 shadow-sm">
              <FileUp className="w-5 h-5" />
            </div>
            <p className="text-[13px] font-semibold text-slate-900">
              Drag &amp; drop trade documents or click to browse
            </p>
            <p className="text-xs text-slate-500">
              PDF, JPG, PNG, or TIFF up to 25 MB each · Automatic SHA-256 duplicate protection
            </p>
          </div>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {summary && summary.length > 0 && (
        <div className="p-3.5 rounded-xl bg-emerald-50/80 border border-emerald-200 text-xs space-y-1.5">
          {summary.map((item) => (
            <div key={item.document.id} className="flex items-center justify-between gap-2 text-slate-900">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                {item.document.filename} → <strong>{item.document.category}</strong>
              </span>
              <span className="font-mono text-[11px] text-slate-500">
                {item.duplicate ? "Duplicate Kept" : item.document.processing_status}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
