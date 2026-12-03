import React, { useState, useRef } from 'react';
import {
  X,
  FileSpreadsheet,
  Download,
  Upload,
  CheckCircle2,
  AlertCircle,
  Building2,
  Users,
  Loader2,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import {
  contactApi,
  ContactImportPreviewResponse,
  ContactImportCommitResponse,
} from '../services/contactApi';

interface BulkContactImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImportComplete: () => Promise<void> | void;
}

export const BulkContactImportModal: React.FC<BulkContactImportModalProps> = ({
  isOpen,
  onClose,
  onImportComplete,
}) => {
  const [step, setStep] = useState<'upload' | 'preview' | 'done'>('upload');
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [downloadingExport, setDownloadingExport] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string>('');
  const [previewData, setPreviewData] = useState<ContactImportPreviewResponse | null>(null);
  const [duplicateMode, setDuplicateMode] = useState<'skip' | 'update' | 'create_anyway'>('skip');
  const [commitResult, setCommitResult] = useState<ContactImportCommitResponse | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const resetAndClose = () => {
    setStep('upload');
    setErrorMsg(null);
    setSelectedFileName('');
    setPreviewData(null);
    setCommitResult(null);
    setDuplicateMode('skip');
    onClose();
  };

  const handleDownloadTemplate = async () => {
    setDownloadingTemplate(true);
    setErrorMsg(null);
    try {
      const blob = await contactApi.downloadImportTemplate();
      contactApi.downloadBlob(blob, 'contacts_import_template.xlsx');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to download Excel template.');
    } finally {
      setDownloadingTemplate(false);
    }
  };

  const handleExportExisting = async () => {
    setDownloadingExport(true);
    setErrorMsg(null);
    try {
      const blob = await contactApi.exportContactsToExcel();
      const stamp = new Date().toISOString().slice(0, 10);
      contactApi.downloadBlob(blob, `contacts_export_${stamp}.xlsx`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to export existing contacts.');
    } finally {
      setDownloadingExport(false);
    }
  };

  const handleFilePicked = async (file?: File) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      setErrorMsg('Please select a valid .xlsx Excel file.');
      return;
    }

    setSelectedFileName(file.name);
    setErrorMsg(null);
    setUploading(true);
    try {
      const preview = await contactApi.previewExcelImport(file);
      setPreviewData(preview);
      setStep('preview');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to parse uploaded Excel file.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleConfirmImport = async () => {
    if (!previewData) return;
    setCommitting(true);
    setErrorMsg(null);
    try {
      const res = await contactApi.confirmExcelImport(previewData.rows, duplicateMode);
      setCommitResult(res);
      setStep('done');
      await onImportComplete();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to save imported contacts.');
    } finally {
      setCommitting(false);
    }
  };

  const actionCount = previewData
    ? previewData.valid_new_count +
      (duplicateMode === 'skip' ? 0 : previewData.duplicate_count)
    : 0;

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-2xs z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full flex flex-col max-h-[92vh] overflow-hidden animate-in fade-in zoom-in-95">
        {/* Header */}
        <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
          <div>
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
              Bulk Excel Contact &amp; Company Import / Export
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Download the formatted Excel template, fill in your client/builder contacts, preview validation, and import in bulk.
            </p>
          </div>
          <button
            onClick={resetAndClose}
            disabled={uploading || committing}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Error Alert */}
        {errorMsg && (
          <div className="px-5 py-2.5 bg-red-50 border-b border-red-200 flex items-center gap-2 text-xs font-medium text-red-800">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* STEP 1: DOWNLOAD FORMAT & UPLOAD */}
          {step === 'upload' && (
            <div className="space-y-6">
              {/* Step 1A: Export Format / Existing Data */}
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#088395]">
                      Step 1 — Prepare Excel Sheet
                    </span>
                    <h3 className="text-sm font-bold text-slate-900 mt-0.5">
                      Download Standard Format (.xlsx)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Includes required headers (<code className="font-mono">Company Name *</code>, <code className="font-mono">Contact Name *</code>), optional fields, an example row, and instructions.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={handleDownloadTemplate}
                    disabled={downloadingTemplate}
                    className="px-4 py-2 text-xs font-bold text-white bg-[#088395] hover:bg-[#066B7A] rounded-lg transition-colors flex items-center gap-2 cursor-pointer shadow-xs disabled:opacity-60"
                  >
                    {downloadingTemplate ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Download className="w-4 h-4" />
                    )}
                    Download Blank Format (.xlsx)
                  </button>

                  <button
                    type="button"
                    onClick={handleExportExisting}
                    disabled={downloadingExport}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors flex items-center gap-2 cursor-pointer shadow-2xs disabled:opacity-60"
                  >
                    {downloadingExport ? (
                      <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                    ) : (
                      <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                    )}
                    Export Existing Contacts (.xlsx)
                  </button>
                </div>
              </div>

              {/* Step 1B: Upload Filled File */}
              <div className="space-y-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#EB673E] block">
                  Step 2 — Upload Filled Excel Workbook
                </span>

                <div
                  onClick={() => !uploading && fileInputRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const file = e.dataTransfer.files?.[0];
                    handleFilePicked(file);
                  }}
                  className="border-2 border-dashed border-slate-300 hover:border-[#088395] bg-slate-50/50 hover:bg-teal-50/20 rounded-2xl p-10 text-center cursor-pointer transition-all space-y-3"
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx"
                    className="hidden"
                    onChange={(e) => handleFilePicked(e.target.files?.[0])}
                  />
                  {uploading ? (
                    <>
                      <Loader2 className="w-10 h-10 text-[#088395] animate-spin mx-auto" />
                      <p className="text-sm font-semibold text-slate-800">
                        Validating {selectedFileName}...
                      </p>
                      <p className="text-xs text-slate-500">
                        Checking headers, companies, email formats, and duplicate records.
                      </p>
                    </>
                  ) : (
                    <>
                      <div className="w-12 h-12 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center mx-auto text-[#088395]">
                        <Upload className="w-6 h-6" />
                      </div>
                      <div>
                        <p className="text-sm font-bold text-slate-900">
                          Click to browse or drag &amp; drop your <code className="font-mono">.xlsx</code> file here
                        </p>
                        <p className="text-xs text-slate-500 mt-1">
                          New companies will be auto-created; existing companies are matched automatically by name.
                        </p>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: PREVIEW & VALIDATION */}
          {step === 'preview' && previewData && (
            <div className="space-y-4">
              {/* Summary KPI Pills */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                  <span className="text-[10px] font-bold uppercase text-emerald-700 block">
                    Valid New Contacts
                  </span>
                  <span className="text-xl font-bold font-mono text-emerald-900">
                    {previewData.valid_new_count}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-teal-50 border border-teal-200">
                  <span className="text-[10px] font-bold uppercase text-[#088395] block">
                    New Companies
                  </span>
                  <span className="text-xl font-bold font-mono text-slate-900">
                    {previewData.new_companies_count}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                  <span className="text-[10px] font-bold uppercase text-amber-700 block">
                    Duplicates Found
                  </span>
                  <span className="text-xl font-bold font-mono text-amber-900">
                    {previewData.duplicate_count}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-red-50 border border-red-200">
                  <span className="text-[10px] font-bold uppercase text-red-700 block">
                    Row Errors
                  </span>
                  <span className="text-xl font-bold font-mono text-red-900">
                    {previewData.error_count}
                  </span>
                </div>
              </div>

              {/* Duplicate Handling Policy */}
              {previewData.duplicate_count > 0 && (
                <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div>
                    <span className="font-bold text-amber-900 block">
                      Duplicate Contact Handling ({previewData.duplicate_count} matched)
                    </span>
                    <span className="text-amber-800">
                      Choose how to process rows whose email or name + company already exist in CRM:
                    </span>
                  </div>
                  <select
                    value={duplicateMode}
                    onChange={(e) => setDuplicateMode(e.target.value as any)}
                    className="px-3 py-1.5 text-xs font-semibold bg-white border border-amber-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#088395]"
                  >
                    <option value="skip">Skip Duplicates (Safe Default)</option>
                    <option value="update">Update Existing Contacts</option>
                    <option value="create_anyway">Import Anyway (Create Duplicate)</option>
                  </select>
                </div>
              )}

              {/* Preview Table */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="overflow-x-auto max-h-72">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 text-[11px] font-bold text-slate-500 uppercase">
                      <tr>
                        <th className="py-2.5 px-3">Row</th>
                        <th className="py-2.5 px-3">Company</th>
                        <th className="py-2.5 px-3">Contact &amp; Title</th>
                        <th className="py-2.5 px-3">Email / Phone</th>
                        <th className="py-2.5 px-3">Validation Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {previewData.rows.map((r) => (
                        <tr
                          key={r.row_number}
                          className={
                            r.status === 'error'
                              ? 'bg-red-50/50'
                              : r.status === 'duplicate'
                              ? 'bg-amber-50/40'
                              : 'bg-white'
                          }
                        >
                          <td className="py-2.5 px-3 font-mono text-slate-400">#{r.row_number}</td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                              <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <span>{r.company_name || '-'}</span>
                            </div>
                            {r.company_action === 'create_new' && (
                              <span className="inline-block mt-0.5 px-1.5 py-0.2 text-[10px] font-bold bg-teal-100 text-[#088395] rounded">
                                + New Company
                              </span>
                            )}
                            {r.company_action === 'existing' && (
                              <span className="inline-block mt-0.5 px-1.5 py-0.2 text-[10px] font-medium bg-slate-100 text-slate-600 rounded">
                                Existing Company
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-slate-900">{r.contact_name || '-'}</div>
                            <div className="text-[11px] text-slate-500">{r.designation}</div>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-slate-700">
                            <div>{r.email || <span className="text-slate-400 italic">No email</span>}</div>
                            {r.phone && <div className="text-slate-500">{r.phone}</div>}
                          </td>
                          <td className="py-2.5 px-3">
                            {r.status === 'valid' && (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                {r.status_reason}
                              </span>
                            )}
                            {r.status === 'duplicate' && (
                              <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                {r.status_reason}
                              </span>
                            )}
                            {r.status === 'error' && (
                              <span className="inline-flex items-center gap-1 text-red-700 font-semibold">
                                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                {r.status_reason}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: DONE SUMMARY */}
          {step === 'done' && commitResult && (
            <div className="py-6 text-center space-y-5">
              <div className="w-14 h-14 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  Bulk Excel Import Completed!
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Your CRM contacts and associated companies have been synced to PostgreSQL.
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 max-w-2xl mx-auto text-left">
                <div className="p-3 bg-teal-50 border border-teal-200 rounded-xl">
                  <span className="text-[10px] font-bold uppercase text-[#088395] block">
                    Companies Created
                  </span>
                  <span className="text-xl font-bold font-mono text-slate-900">
                    {commitResult.companies_created}
                  </span>
                </div>
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
                  <span className="text-[10px] font-bold uppercase text-emerald-700 block">
                    Contacts Created
                  </span>
                  <span className="text-xl font-bold font-mono text-emerald-900">
                    {commitResult.contacts_created}
                  </span>
                </div>
                <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl">
                  <span className="text-[10px] font-bold uppercase text-blue-700 block">
                    Contacts Updated
                  </span>
                  <span className="text-xl font-bold font-mono text-blue-900">
                    {commitResult.contacts_updated}
                  </span>
                </div>
                <div className="p-3 bg-slate-100 border border-slate-200 rounded-xl">
                  <span className="text-[10px] font-bold uppercase text-slate-600 block">
                    Skipped / Errors
                  </span>
                  <span className="text-xl font-bold font-mono text-slate-800">
                    {commitResult.contacts_skipped + commitResult.errors_skipped}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
          <div className="text-xs text-slate-500">
            {step === 'upload' && <span>Supports standard <code className="font-mono">.xlsx</code> spreadsheets</span>}
            {step === 'preview' && previewData && (
              <span>
                File: <strong>{selectedFileName}</strong> ({previewData.total_rows} rows parsed)
              </span>
            )}
            {step === 'done' && <span className="text-emerald-700 font-semibold">✓ Directory updated</span>}
          </div>

          <div className="flex items-center gap-2">
            {step === 'preview' && (
              <button
                type="button"
                onClick={() => {
                  setStep('upload');
                  setPreviewData(null);
                  setErrorMsg(null);
                }}
                disabled={committing}
                className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Upload Different File
              </button>
            )}

            <button
              type="button"
              onClick={resetAndClose}
              disabled={uploading || committing}
              className="px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200 rounded-lg cursor-pointer disabled:opacity-50"
            >
              {step === 'done' ? 'Done' : 'Cancel'}
            </button>

            {step === 'preview' && (
              <button
                type="button"
                onClick={handleConfirmImport}
                disabled={committing || actionCount === 0}
                className="px-5 py-2 text-xs font-bold text-white bg-[#EB673E] hover:bg-[#D5562E] rounded-lg transition-colors flex items-center gap-2 shadow-xs cursor-pointer disabled:opacity-50"
              >
                {committing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Importing...
                  </>
                ) : (
                  <>
                    <span>Import {actionCount} Contact(s)</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
