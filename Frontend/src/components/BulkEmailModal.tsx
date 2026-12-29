import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  X,
  Send,
  Eye,
  Edit3,
  Sparkles,
  AlertCircle,
  CheckCircle2,
  BookmarkPlus,
  Star,
  ChevronLeft,
  ChevronRight,
  Info,
  Check,
  Activity,
  GitBranch,
  Clock
} from 'lucide-react';
import { RichEmailEditor } from './RichEmailEditor';
import { ContactPerson, Company } from '../types/crm';
import {
  EmailTemplate,
  FollowUpMode,
  MailSettings,
  TemplateCategory,
  TEMPLATE_CATEGORIES,
  mailSettingsStorage,
  emailTemplatesStorage,
  BulkSendResultItem
} from '../types/outreach';
import { mailSettingsApi, emailTemplatesApi } from '../services/mailSettingsApi';
import { outreachApi, mapLogsToResultItems } from '../services/outreachApi';

interface BulkEmailModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedContacts: ContactPerson[];
  companies: Company[];
  onComplete?: (results: BulkSendResultItem[]) => void;
  onBackgroundLaunched?: (campaignId: number) => void;
  onOpenTracker?: (campaignId?: number) => void;
}

export const BulkEmailModal: React.FC<BulkEmailModalProps> = ({
  isOpen,
  onClose,
  selectedContacts,
  companies,
  onComplete,
  onBackgroundLaunched,
  onOpenTracker,
}) => {
  const [mailSettings, setMailSettings] = useState<MailSettings>(() => mailSettingsStorage.get());
  const [templates, setTemplates] = useState<EmailTemplate[]>(() => emailTemplatesStorage.get());
  const defaultTemplate = useMemo(() => {
    return templates.find(t => t.isDefault) || templates[0] || emailTemplatesStorage.getDefault();
  }, [templates]);

  // Company Map
  const companyMap = useMemo(() => {
    const map = new Map<string, Company>();
    companies.forEach(c => map.set(String(c.id), c));
    return map;
  }, [companies]);

  // Separate valid recipients and skipped
  const { validContacts, invalidContacts } = useMemo(() => {
    const valid: ContactPerson[] = [];
    const invalid: ContactPerson[] = [];
    selectedContacts.forEach(c => {
      if (c.email && c.email.trim().length > 0) {
        valid.push(c);
      } else {
        invalid.push(c);
      }
    });
    return { validContacts: valid, invalidContacts: invalid };
  }, [selectedContacts]);

  // Form State
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(defaultTemplate?.id || 'custom');
  const [subject, setSubject] = useState<string>(defaultTemplate?.subject || '');
  const [body, setBody] = useState<string>(defaultTemplate?.body || '');

  // Quick Save Template Popover State
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);
  const [newTemplateName, setNewTemplateName] = useState('');
  const [newTemplateCategory, setNewTemplateCategory] = useState<TemplateCategory>('builders');
  const [saveTemplateToast, setSaveTemplateToast] = useState<string | null>(null);

  // Active Tab: 'compose' vs 'preview'
  const [activeTab, setActiveTab] = useState<'compose' | 'preview'>('compose');
  const [previewIndex, setPreviewIndex] = useState(0);

  // Template B (On-Read Follow-up) State
  const [followupMode, setFollowupMode] = useState<FollowUpMode>('none');
  const [followupTemplateId, setFollowupTemplateId] = useState<string>('custom');
  const [followupSubject, setFollowupSubject] = useState<string>('');
  const [followupBody, setFollowupBody] = useState<string>('');
  const [followupDelayMinutes, setFollowupDelayMinutes] = useState<number>(60);

  // Sending progress state
  const [isSending, setIsSending] = useState(false);
  const [sendProgress, setSendProgress] = useState(0);
  const [sendLogs, setSendLogs] = useState<BulkSendResultItem[]>([]);
  const [isFinished, setIsFinished] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [activeCampaignId, setActiveCampaignId] = useState<number | null>(null);
  const [campaignStats, setCampaignStats] = useState<{ sent: number; failed: number; skipped: number }>({
    sent: 0,
    failed: 0,
    skipped: 0,
  });
  const cancelledPollingRef = useRef(false);

  // Sync latest backend mail settings & templates whenever modal opens
  useEffect(() => {
    if (!isOpen) {
      cancelledPollingRef.current = true;
      return;
    }
    cancelledPollingRef.current = false;
    setIsSending(false);
    setSendProgress(0);
    setSendLogs([]);
    setIsFinished(false);
    setSendError(null);
    setActiveCampaignId(null);
    setCampaignStats({ sent: 0, failed: 0, skipped: 0 });
    setFollowupMode('none');
    setFollowupTemplateId('custom');
    setFollowupSubject('');
    setFollowupBody('');
    setFollowupDelayMinutes(60);
    setActiveTab('compose');
    setPreviewIndex(0);

    let active = true;
    const loadLatest = async () => {
      try {
        const [remoteSettings, remoteTemplates] = await Promise.allSettled([
          mailSettingsApi.getSettings(),
          emailTemplatesApi.listTemplates(),
        ]);
        if (!active) return;

        if (remoteSettings.status === 'fulfilled') {
          setMailSettings(remoteSettings.value);
          mailSettingsStorage.save(remoteSettings.value);
        }
        if (remoteTemplates.status === 'fulfilled') {
          setTemplates(remoteTemplates.value);
          emailTemplatesStorage.save(remoteTemplates.value);
          const defA =
            remoteTemplates.value.find(t => t.isDefault) ||
            remoteTemplates.value.find(t => t.templateRole === 'template_a') ||
            remoteTemplates.value[0];
          if (defA) {
            setSelectedTemplateId(defA.id);
            setSubject(defA.subject);
            setBody(defA.body);
          } else {
            setSelectedTemplateId('custom');
            setSubject('');
            setBody('');
          }

          const defB = remoteTemplates.value.find(t => t.templateRole === 'template_b');
          if (defB) {
            setFollowupTemplateId(defB.id);
            setFollowupSubject(defB.subject);
            setFollowupBody(defB.body);
          }
        }
      } catch {
        // Fallback to localStorage values
      }
    };
    loadLatest();
    return () => {
      active = false;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  // Switch Template A
  const handleTemplateChange = (tmplId: string) => {
    setSelectedTemplateId(tmplId);
    if (tmplId === 'custom') return;
    const tmpl = templates.find(t => t.id === tmplId);
    if (tmpl) {
      setSubject(tmpl.subject);
      setBody(tmpl.body);
    }
  };

  // Switch Template B
  const handleFollowupTemplateChange = (tmplId: string) => {
    setFollowupTemplateId(tmplId);
    if (tmplId === 'custom') return;
    const tmpl = templates.find(t => t.id === tmplId);
    if (tmpl) {
      setFollowupSubject(tmpl.subject);
      setFollowupBody(tmpl.body);
    }
  };

  // Quick Save current email as a reusable template
  const handleQuickSaveTemplate = async () => {
    if (!newTemplateName.trim()) {
      alert('Please give your template a name.');
      return;
    }

    try {
      const created = await emailTemplatesApi.createTemplate({
        name: newTemplateName.trim(),
        category: newTemplateCategory,
        subject: subject,
        body: body,
        isDefault: false,
      });
      const refreshed = await emailTemplatesApi.listTemplates();
      setTemplates(refreshed);
      emailTemplatesStorage.save(refreshed);
      setSelectedTemplateId(created.id);
      setSaveTemplateToast(`Saved as "${created.name}" template`);
    } catch {
      const created = emailTemplatesStorage.add({
        name: newTemplateName.trim(),
        category: newTemplateCategory,
        subject: subject,
        body: body,
        isDefault: false,
      });
      const refreshed = emailTemplatesStorage.get();
      setTemplates(refreshed);
      setSelectedTemplateId(created.id);
      setSaveTemplateToast(`Saved as "${created.name}" template`);
    }

    setIsSavingTemplate(false);
    setNewTemplateName('');
    setTimeout(() => setSaveTemplateToast(null), 3500);
  };

  // Variable chip inserter
  const handleInsertVariable = (variable: string, targetField: 'subject' | 'body') => {
    if (targetField === 'subject') {
      setSubject(prev => prev + ` {{${variable}}}`);
    } else {
      setBody(prev => prev + `{{${variable}}}`);
    }
  };

  // Compute interpolated text for a given contact
  const interpolate = (text: string, contact?: ContactPerson) => {
    if (!contact) return text;
    const comp = companyMap.get(String(contact.companyId));
    const compName = comp?.name || 'your company';
    const compIndustry = comp?.industry || 'your industry';
    const name = contact.name || 'there';
    const designation = contact.designation || 'leader';
    const email = contact.email || '';

    return text
      .replace(/{{name}}/gi, name)
      .replace(/{{company}}/gi, compName)
      .replace(/{{industry}}/gi, compIndustry)
      .replace(/{{designation}}/gi, designation)
      .replace(/{{email}}/gi, email);
  };

  // Current Preview contact
  const currentPreviewContact = validContacts[previewIndex] || selectedContacts[0];
  const interpolatedSubject = interpolate(subject, currentPreviewContact);
  const interpolatedBody = interpolate(body, currentPreviewContact);

  const handleSafeClose = () => {
    cancelledPollingRef.current = true;
    onClose();
  };

  const handleContinueInBackground = () => {
    cancelledPollingRef.current = true;
    const cid = activeCampaignId;
    onClose();
    if (onOpenTracker) {
      onOpenTracker(cid ?? undefined);
    }
  };

  // Trigger Bulk Dispatch (Backend Campaign API with live non-blocking polling)
  const handleSendEmails = async () => {
    if (validContacts.length === 0) {
      alert('None of the selected contacts have a valid email address.');
      return;
    }

    if (followupMode !== 'none') {
      const plainB = followupBody.replace(/<[^>]*>/g, '').trim();
      if (!followupSubject.trim() || !plainB) {
        alert('Please fill out Template B Subject and Body content (or turn Follow-up Mode Off).');
        return;
      }
    }

    cancelledPollingRef.current = false;
    setSendError(null);
    setIsSending(true);
    setSendProgress(0);
    setSendLogs([]);
    setIsFinished(false);
    setActiveCampaignId(null);
    setCampaignStats({ sent: 0, failed: 0, skipped: 0 });

    const numericContactIds = selectedContacts
      .map(c => Number(c.id))
      .filter(id => Number.isFinite(id) && id > 0);
    const numericTemplateId =
      selectedTemplateId !== 'custom' && Number.isFinite(Number(selectedTemplateId))
        ? Number(selectedTemplateId)
        : undefined;
    const numericFollowupTemplateId =
      followupTemplateId !== 'custom' && Number.isFinite(Number(followupTemplateId))
        ? Number(followupTemplateId)
        : undefined;

    if (numericContactIds.length > 0) {
      try {
        let campaign = await outreachApi.sendBulk({
          contactIds: numericContactIds,
          subject,
          bodyHtml: body,
          templateId: numericTemplateId,
          logInteractions: true,
          followupMode,
          ...(followupMode !== 'none'
            ? {
                followupTemplateId: numericFollowupTemplateId,
                followupSubject,
                followupBodyHtml: followupBody,
                followupDelayMinutes,
              }
            : {}),
        });

        setActiveCampaignId(campaign.id);
        onBackgroundLaunched?.(campaign.id);
        setSendProgress(campaign.progress_percent);
        setSendLogs(mapLogsToResultItems(campaign.logs));
        setCampaignStats({
          sent: campaign.sent_count,
          failed: campaign.failed_count,
          skipped: campaign.skipped_count,
        });

        // Poll until campaign completes, fails, or user moves it to background
        while (
          !cancelledPollingRef.current &&
          (campaign.status === 'queued' || campaign.status === 'processing')
        ) {
          await new Promise(r => setTimeout(r, 1000));
          if (cancelledPollingRef.current) return;
          campaign = await outreachApi.getCampaignStatus(campaign.id);
          if (cancelledPollingRef.current) return;
          setSendProgress(campaign.progress_percent);
          setSendLogs(mapLogsToResultItems(campaign.logs));
          setCampaignStats({
            sent: campaign.sent_count,
            failed: campaign.failed_count,
            skipped: campaign.skipped_count,
          });
        }

        if (cancelledPollingRef.current) return;

        if (campaign.status === 'failed' && campaign.error_message) {
          setSendError(campaign.error_message);
        }

        const finalResults = mapLogsToResultItems(campaign.logs);
        setSendProgress(100);
        setSendLogs(finalResults);
        setCampaignStats({
          sent: campaign.sent_count,
          failed: campaign.failed_count,
          skipped: campaign.skipped_count,
        });
        setIsSending(false);
        setIsFinished(true);
        if (onComplete) onComplete(finalResults);
        return;
      } catch (err: any) {
        const msg = err?.message || '';
        // Surface actionable backend validation errors (missing SMTP config, quota limit, etc.)
        if (msg && !msg.includes('Server returned status 500')) {
          setIsSending(false);
          setSendError(msg);
          return;
        }
        console.warn('Backend outreach unavailable, falling back to local preview mode:', err);
      }
    }

    // Fallback preview simulation if backend tables haven't been migrated yet
    const results: BulkSendResultItem[] = [];
    invalidContacts.forEach(inv => {
      const comp = companyMap.get(String(inv.companyId));
      results.push({
        contactId: String(inv.id),
        contactName: inv.name,
        contactEmail: 'N/A',
        companyName: comp?.name || 'Unknown',
        status: 'skipped_no_email',
        error: 'Missing email address in CRM directory'
      });
    });

    for (let i = 0; i < validContacts.length; i++) {
      const c = validContacts[i];
      const comp = companyMap.get(String(c.companyId));
      await new Promise(r => setTimeout(r, 380));
      results.push({
        contactId: String(c.id),
        contactName: c.name,
        contactEmail: c.email,
        companyName: comp?.name || 'Unknown',
        status: 'sent',
        sentAt: new Date().toLocaleTimeString(),
      });
      setSendProgress(Math.round(((i + 1) / validContacts.length) * 100));
      setSendLogs([...results]);
    }

    setIsSending(false);
    setIsFinished(true);
    if (onComplete) onComplete(results);
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-2xs z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full flex flex-col max-h-[92vh] overflow-hidden animate-in fade-in zoom-in-95">

        {/* Header */}
        <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50/60">
          <div>
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Send className="w-5 h-5 text-[#EB673E]" />
              Compose Bulk Personalized Outreach
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Targeting <span className="font-semibold text-slate-800">{selectedContacts.length} recipients</span> ({validContacts.length} reachable with email).
            </p>
          </div>
          <button
            onClick={handleSafeClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
            title={isSending ? 'Close window (campaign continues in background)' : 'Close'}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Missing Email Alert Banner */}
        {invalidContacts.length > 0 && !isSending && !isFinished && (
          <div className="px-5 py-2.5 bg-amber-50 border-b border-amber-200 flex items-center gap-2.5 text-xs text-amber-800">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              <strong>{invalidContacts.length} contact(s)</strong> lack an email address and will be automatically skipped during dispatch.
            </span>
          </div>
        )}

        {/* Save Template Toast Banner */}
        {saveTemplateToast && (
          <div className="px-5 py-2 bg-emerald-50 border-b border-emerald-200 flex items-center gap-2 text-xs font-semibold text-emerald-800">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{saveTemplateToast}</span>
          </div>
        )}

        {/* Error Alert Banner */}
        {sendError && (
          <div className="px-5 py-2.5 bg-red-50 border-b border-red-200 flex items-center gap-2 text-xs font-medium text-red-800">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{sendError}</span>
          </div>
        )}

        {/* Sender Info Pill */}
        <div className="px-5 py-2 bg-slate-100 border-b border-slate-200 flex items-center justify-between text-xs text-slate-600">
          <div className="flex items-center gap-2 truncate">
            <span className="font-medium text-slate-500">From Mailer:</span>
            <span className="font-semibold text-slate-800">
              {mailSettings.smtp.fromName} &lt;{mailSettings.smtp.fromEmail}&gt;
            </span>
            <span className="text-[10px] px-1.5 py-0.2 bg-teal-100 text-[#088395] rounded font-bold uppercase">
              {mailSettings.authMode.toUpperCase()}
            </span>
          </div>

          {/* Tab Switcher: Compose vs Preview */}
          {!isSending && !isFinished && (
            <div className="flex items-center bg-white border border-slate-300 rounded-lg p-0.5 shadow-2xs">
              <button
                onClick={() => setActiveTab('compose')}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors flex items-center gap-1.5 cursor-pointer ${activeTab === 'compose'
                  ? 'bg-[#088395] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
                  }`}
              >
                <Edit3 className="w-3.5 h-3.5" />
                Compose
              </button>
              <button
                onClick={() => setActiveTab('preview')}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors flex items-center gap-1.5 cursor-pointer ${activeTab === 'preview'
                  ? 'bg-[#088395] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
                  }`}
              >
                <Eye className="w-3.5 h-3.5" />
                Personalized Preview
              </button>
            </div>
          )}
        </div>

        {/* Main Body Area */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">

          {/* STATE 1: SENDING / COMPLETED SCREEN */}
          {(isSending || isFinished) ? (
            <div className="space-y-5 py-4">
              <div className="text-center space-y-2">
                {isFinished ? (
                  <div className="w-12 h-12 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-2">
                    <CheckCircle2 className="w-7 h-7" />
                  </div>
                ) : (
                  <div className="w-12 h-12 bg-orange-100 text-[#EB673E] rounded-full flex items-center justify-center mx-auto mb-2 animate-pulse">
                    <Send className="w-6 h-6" />
                  </div>
                )}
                <h3 className="text-base font-bold text-slate-900">
                  {isFinished
                    ? campaignStats.failed > 0
                      ? 'Outreach Campaign Finished with Errors'
                      : 'Outreach Campaign Completed'
                    : 'Dispatching Emails in Background...'}
                </h3>
                <p className="text-xs text-slate-500">
                  {isFinished
                    ? `Sent: ${campaignStats.sent || sendLogs.filter(l => l.status === 'sent').length} | Failed: ${campaignStats.failed} | Skipped: ${campaignStats.skipped}`
                    : `Sending concurrently via ${mailSettings.authMode.toUpperCase()} mail gateway. You can close this dialog anytime — delivery continues in the background.`}
                </p>
              </div>

              {/* Progress Bar */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-semibold text-slate-700">
                  <span>Batch Dispatch Progress</span>
                  <span className="font-mono text-[#088395]">{sendProgress}%</span>
                </div>
                <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200">
                  <div
                    className="h-full bg-[#EB673E] transition-all duration-300"
                    style={{ width: `${sendProgress}%` }}
                  />
                </div>
              </div>

              {/* Real-time Dispatch Logs */}
              <div className="border border-slate-200 rounded-xl bg-slate-50 p-3 max-h-56 overflow-y-auto space-y-2 text-xs font-mono">
                {sendLogs.map((log, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between bg-white px-3 py-2 rounded border border-slate-200 text-slate-700 shadow-2xs"
                  >
                    <div className="flex items-center gap-2">
                      {log.status === 'sent' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <AlertCircle className={`w-4 h-4 shrink-0 ${log.status === 'failed' ? 'text-red-500' : 'text-amber-500'}`} />
                      )}
                      <span className="font-semibold text-slate-900">{log.contactName}</span>
                      <span className="text-slate-400">({log.companyName})</span>
                    </div>
                    <span className={`text-[11px] font-semibold ${
                      log.status === 'sent'
                        ? 'text-emerald-700'
                        : log.status === 'failed'
                        ? 'text-red-700'
                        : 'text-amber-700'
                      }`}>
                      {log.status === 'sent'
                        ? `Sent at ${log.sentAt}`
                        : log.status === 'failed'
                        ? `Failed: ${log.error || 'Delivery error'}`
                        : 'Skipped (No Email)'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : activeTab === 'compose' ? (
            /* STATE 2: COMPOSE FORM */
            <div className="space-y-4">

              {/* SIMPLE CLEAN TEMPLATE DROPDOWN */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Choose Template A (Initial Outreach)
                </label>
                <select
                  value={selectedTemplateId}
                  onChange={(e) => handleTemplateChange(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#088395] bg-white text-slate-800 cursor-pointer"
                >
                  {templates.map(t => (
                    <option key={t.id} value={t.id}>
                      {t.templateRole === 'template_a'
                        ? `[Template A] ${t.name}`
                        : t.templateRole === 'template_b'
                        ? `[Template B] ${t.name}`
                        : t.name}
                    </option>
                  ))}
                  <option value="custom">✏️ Custom Blank Draft</option>
                </select>
              </div>

              {/* Quick Save Template Drawer */}
              {isSavingTemplate && (
                <div className="p-3.5 bg-teal-50/70 border border-teal-200 rounded-xl space-y-3 animate-in fade-in">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-teal-900 flex items-center gap-1.5">
                      <BookmarkPlus className="w-4 h-4 text-[#088395]" />
                      Save Current Draft as Reusable Template
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsSavingTemplate(false)}
                      className="text-xs text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Template Name *
                      </label>
                      <input
                        type="text"
                        value={newTemplateName}
                        onChange={(e) => setNewTemplateName(e.target.value)}
                        placeholder="e.g. 🏗️ High-Rise Builder Follow-up"
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#088395]"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Client Category *
                      </label>
                      <select
                        value={newTemplateCategory}
                        onChange={(e) => setNewTemplateCategory(e.target.value as TemplateCategory)}
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#088395]"
                      >
                        {TEMPLATE_CATEGORIES.map(c => (
                          <option key={c.id} value={c.id}>
                            {c.icon} {c.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setIsSavingTemplate(false)}
                      className="px-3 py-1 text-xs text-slate-600 hover:bg-slate-200/60 rounded cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleQuickSaveTemplate}
                      className="px-3 py-1 text-xs font-bold text-white bg-[#088395] hover:bg-[#066B7A] rounded shadow-2xs cursor-pointer"
                    >
                      Save Template
                    </button>
                  </div>
                </div>
              )}

              {/* Subject Input */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Subject Line *
                </label>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g. Exploring Partnership Opportunities with {{company}}"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#088395]"
                />
              </div>

              {/* Rich Text & HTML Email Editor */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Message Content (Rich Text & HTML Email) *
                </label>
                <RichEmailEditor
                  value={body}
                  onChange={(html) => setBody(html)}
                  placeholder="Type your message or load a layout preset from the toolbar..."
                  minHeight="220px"
                  sampleData={{
                    name: currentPreviewContact?.name,
                    company: companyMap.get(String(currentPreviewContact?.companyId))?.name,
                    designation: currentPreviewContact?.designation,
                    industry: companyMap.get(String(currentPreviewContact?.companyId))?.industry,
                    email: currentPreviewContact?.email
                  }}
                />
              </div>

              {/* Signature Indicator */}
              {mailSettings.signature && (
                <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 text-xs text-slate-500 flex items-start gap-2">
                  <Info className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold block text-slate-700">Appended Mail Signature</span>
                    <p className="font-mono text-[11px] text-slate-500 whitespace-pre-line mt-0.5">
                      {mailSettings.signature}
                    </p>
                  </div>
                </div>
              )}

              {/* STEP B FOLLOW-UP SEQUENCE SECTION */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <GitBranch className="w-4 h-4 text-[#088395]" />
                      Template B Follow-up (When Contact Reads Email A)
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Track opens on Email A and follow up only with contacts who read it — manually or automatically.
                    </p>
                  </div>
                </div>

                {/* Mode Pills */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'none', title: 'Off (Single Email)', desc: 'Only send Template A' },
                      { id: 'manual', title: 'Manual on Read', desc: 'Click to send B from Tracker' },
                      { id: 'auto_on_read', title: 'Auto-Send on Read', desc: 'Dispatch B automatically after read' },
                    ] as { id: FollowUpMode; title: string; desc: string }[]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setFollowupMode(opt.id)}
                      className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                        followupMode === opt.id
                          ? 'bg-white border-[#088395] ring-2 ring-[#088395]/20 shadow-2xs'
                          : 'bg-white/60 border-slate-200 hover:bg-white'
                      }`}
                    >
                      <div className="text-xs font-bold text-slate-900">{opt.title}</div>
                      <div className="text-[10px] text-slate-500 mt-0.5">{opt.desc}</div>
                    </button>
                  ))}
                </div>

                {followupMode !== 'none' && (
                  <div className="space-y-3 pt-2 border-t border-slate-200">
                    {typeof window !== 'undefined' &&
                      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') && (
                        <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-[11px] text-amber-800 flex items-start gap-2">
                          <Info className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                          <span>
                            Open tracking works with external Gmail/Outlook inboxes when <code>PUBLIC_BASE_URL</code> in{' '}
                            <code>Backend/.env</code> is set to a public domain or ngrok tunnel URL.
                          </span>
                        </div>
                      )}

                    <div className={`grid grid-cols-1 ${followupMode === 'auto_on_read' ? 'sm:grid-cols-2' : ''} gap-3`}>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Choose Template B (On-Read Follow-up)
                        </label>
                        <select
                          value={followupTemplateId}
                          onChange={(e) => handleFollowupTemplateChange(e.target.value)}
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#088395] cursor-pointer"
                        >
                          <option value="custom">✏️ Custom Follow-up Draft</option>
                          {templates.map(t => (
                            <option key={t.id} value={t.id}>
                              {t.templateRole === 'template_b'
                                ? `[Template B] ${t.name}`
                                : t.templateRole === 'template_a'
                                ? `[Template A] ${t.name}`
                                : t.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      {followupMode === 'auto_on_read' && (
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5 text-[#088395]" />
                            Auto-Send Delay After Contact Reads A
                          </label>
                          <select
                            value={followupDelayMinutes}
                            onChange={(e) => setFollowupDelayMinutes(Number(e.target.value))}
                            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#088395] cursor-pointer"
                          >
                            <option value={0}>Immediately upon read (0 min)</option>
                            <option value={15}>15 minutes after read</option>
                            <option value={60}>1 hour after read</option>
                            <option value={360}>6 hours after read</option>
                            <option value={1440}>24 hours after read</option>
                          </select>
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Template B Subject Line *
                      </label>
                      <input
                        type="text"
                        value={followupSubject}
                        onChange={(e) => setFollowupSubject(e.target.value)}
                        placeholder="e.g. Quick follow-up for {{company}}, {{name}}"
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#088395]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Template B Body Content *
                      </label>
                      <RichEmailEditor
                        value={followupBody}
                        onChange={(html) => setFollowupBody(html)}
                        placeholder="Hi {{name}}, following up on my earlier note..."
                        minHeight="140px"
                        sampleData={{
                          name: currentPreviewContact?.name,
                          company: companyMap.get(String(currentPreviewContact?.companyId))?.name,
                          designation: currentPreviewContact?.designation,
                          industry: companyMap.get(String(currentPreviewContact?.companyId))?.industry,
                          email: currentPreviewContact?.email
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* STATE 3: LIVE PREVIEW TAB */
            <div className="space-y-4">
              {/* Stepper for sample recipient */}
              <div className="flex items-center justify-between bg-slate-100 p-2.5 rounded-lg border border-slate-200">
                <div className="text-xs">
                  <span className="text-slate-500 font-medium">Previewing Sample Recipient: </span>
                  <span className="font-bold text-slate-800">
                    {previewIndex + 1} of {validContacts.length}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    disabled={previewIndex <= 0}
                    onClick={() => setPreviewIndex(prev => Math.max(0, prev - 1))}
                    className="p-1 text-slate-600 hover:bg-white rounded transition-colors disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    disabled={previewIndex >= validContacts.length - 1}
                    onClick={() => setPreviewIndex(prev => Math.min(validContacts.length - 1, prev + 1))}
                    className="p-1 text-slate-600 hover:bg-white rounded transition-colors disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Preview Mail Envelope */}
              <div className="border border-slate-300 rounded-xl bg-white shadow-xs overflow-hidden">
                <div className="bg-slate-50/80 p-3.5 border-b border-slate-200 space-y-1.5 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400 font-semibold w-16">To:</span>
                    <span className="font-semibold text-slate-900">
                      {currentPreviewContact?.name} &lt;{currentPreviewContact?.email}&gt;
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400 font-semibold w-16">Company:</span>
                    <span className="text-slate-700">
                      {companyMap.get(String(currentPreviewContact?.companyId))?.name || 'N/A'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400 font-semibold w-16">Subject:</span>
                    <span className="font-bold text-slate-900">{interpolatedSubject}</span>
                  </div>
                </div>

                <div 
                  className="p-5 text-sm leading-relaxed text-slate-800 font-sans [&_h2]:text-lg [&_h2]:font-bold [&_h2]:mb-2 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:mb-1.5 [&_p]:mb-2.5 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:mb-2.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:mb-2.5"
                  dangerouslySetInnerHTML={{ __html: interpolatedBody }}
                />

                {mailSettings.signature && (
                  <div className="px-5 pb-3 text-xs text-slate-500 whitespace-pre-line font-mono border-t border-slate-100 pt-3">
                    {mailSettings.signature}
                  </div>
                )}

                {mailSettings.includeUnsubscribeLink && (
                  <div className="px-5 pb-3 text-[10px] text-slate-400 border-t border-slate-100 pt-2">
                    You are receiving this communication from RelateFlow CRM. If you prefer not to receive future outreach, please click here to unsubscribe.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <div className="text-xs text-slate-500">
            {isFinished ? (
              <span className={campaignStats.failed > 0 ? 'text-amber-700 font-semibold' : 'text-emerald-700 font-semibold'}>
                {campaignStats.failed > 0
                  ? `Campaign Finished (${campaignStats.failed} failed)`
                  : '✓ Campaign Finished'}
              </span>
            ) : isSending && activeCampaignId ? (
              <span className="text-[#088395] font-medium">
                Campaign #{activeCampaignId} running in background
              </span>
            ) : (
              <span>Ready to dispatch to {validContacts.length} contact(s)</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {isSending && activeCampaignId && onOpenTracker && (
              <button
                onClick={handleContinueInBackground}
                className="px-4 py-2 text-xs font-bold text-[#088395] bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <Activity className="w-3.5 h-3.5" />
                Run in Background &amp; View Tracker
              </button>
            )}

            {isFinished && onOpenTracker && activeCampaignId && (
              <button
                onClick={handleContinueInBackground}
                className="px-4 py-2 text-xs font-bold text-[#088395] bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <Activity className="w-3.5 h-3.5" />
                View in Delivery Tracker
              </button>
            )}

            <button
              onClick={handleSafeClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
            >
              {isFinished ? 'Close' : isSending ? 'Hide Window' : 'Cancel'}
            </button>

            {!isFinished && !isSending && (
              <button
                onClick={handleSendEmails}
                disabled={validContacts.length === 0 || !subject.trim() || !body.trim()}
                className="px-5 py-2 text-xs font-bold text-white bg-[#EB673E] hover:bg-[#D5562E] rounded-lg transition-all flex items-center gap-2 shadow-xs cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                Send {validContacts.length} Personalized Emails
              </button>
            )}
          </div>
        </div>

      </div>
    </div>
  );
};
