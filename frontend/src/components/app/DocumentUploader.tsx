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
        className={`border-2 border-dashed rounded-xl p-8 text-center transition-colors ${
          disabled
            ? "border-[#E2E8ED] bg-[#F5F7F8]/60 opacity-60 cursor-not-allowed"
            : dragging
            ? "cursor-pointer border-[#168C85] bg-[#E8F4F0]/60"
            : "cursor-pointer border-[#DCE4E9] bg-[#F5F7F8] hover:border-[#168C85]/60"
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
          <div className="flex flex-col items-center gap-2">
            <Loader2 className="w-7 h-7 text-[#168C85] animate-spin" />
            <p className="text-sm font-semibold text-[#14283D]">Validating, Hashing &amp; Extracting Trade Intelligence...</p>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2">
            <FileUp className="w-7 h-7 text-[#168C85]" />
            <p className="text-sm font-bold text-[#14283D]">Drag &amp; drop trade documents or click to browse</p>
            <p className="text-xs text-[#738091]">
              Supports multiple PDF, JPG, JPEG, PNG, or TIFF files (max 25 MB each). SHA-256 duplicate protection enabled.
            </p>
          </div>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-[#C84F55]/10 border border-[#C84F55]/30 text-xs text-[#C84F55] flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {summary && summary.length > 0 && (
        <div className="p-3 rounded-lg bg-[#E8F4F0] border border-[#168C85]/30 text-xs space-y-1">
          {summary.map((item) => (
            <div key={item.document.id} className="flex items-center justify-between gap-2 text-[#14283D]">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#31876B]" />
                {item.document.filename} → <strong>{item.document.category}</strong>
              </span>
              <span className="font-mono text-[11px] text-[#738091]">
                {item.duplicate ? "Duplicate Detected (Existing Kept)" : item.document.processing_status}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
