# AI Providers, OCR & Evaluation Configuration Guide

## 1. Provider-Independent Design

TradeCheck AI never locks verification logic to a single LLM vendor:
- **Deterministic Core (`AI_DEFAULT_PROVIDER=deterministic`)**: Runs out-of-the-box with zero external API keys. Executes native PDF text & bounding-box extraction (`pdfplumber`), regex/key-value parsing, deterministic normalization (units, currencies, dates, Incoterms), cross-document comparisons, LC checks, India EXIM checks, and grounded Copilot synthesis.
- **Google Gemini (`AI_DEFAULT_PROVIDER=gemini`)**: Set `GEMINI_API_KEY` and `GEMINI_MODEL=gemini-2.5-flash` to enrich ambiguous extraction fields and natural-language Copilot responses.
- **OpenAI (`AI_DEFAULT_PROVIDER=openai`)**: Set `OPENAI_API_KEY` and `OPENAI_MODEL=gpt-4o-mini` as an alternative provider.

## 2. Security Against Prompt Injection

Uploaded documents are treated strictly as untrusted input:
1. `sanitize_untrusted_document_text()` strips directive patterns and flags `prompt_injection_flagged=true` on the document record.
2. External LLM prompts isolate document content inside `<UNTRUSTED_DOCUMENT>` delimiters.
3. Final compliance and discrepancy outcomes are evaluated deterministically and require human review.

## 3. Scanned Document OCR

Install Tesseract OCR on the host/container and set `TESSERACT_CMD` (e.g., `/usr/bin/tesseract` on Linux or `C:\Program Files\Tesseract-OCR\tesseract.exe` on Windows). Without `TESSERACT_CMD`, scanned image-only PDFs are transparently marked `needs_ocr_review` rather than fabricating text.
