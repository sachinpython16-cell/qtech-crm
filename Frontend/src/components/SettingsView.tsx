import React, { useState, useMemo, useRef, useEffect } from 'react';
import { 
  Mail, 
  Key, 
  ShieldCheck, 
  CheckCircle2, 
  AlertCircle, 
  Eye, 
  EyeOff, 
  Send, 
  RotateCcw, 
  Check, 
  Sliders, 
  Server, 
  Info,
  CheckCheck,
  FileText,
  Plus,
  Star,
  Copy,
  Trash2,
  Edit2,
  Sparkles,
  Search,
  Building2,
  Users,
  LayoutGrid,
  Columns,
  ChevronRight,
  ExternalLink,
  Tag
} from 'lucide-react';
import { RichEmailEditor } from './RichEmailEditor';
import { mailSettingsApi, emailTemplatesApi } from '../services/mailSettingsApi';
import { 
  MailSettings, 
  SMTPEncryption, 
  mailSettingsStorage, 
  DEFAULT_MAIL_SETTINGS,
  EmailTemplate,
  TemplateCategory,
  TemplateRole,
  TEMPLATE_CATEGORIES,
  TEMPLATE_ROLES,
  emailTemplatesStorage
} from '../types/outreach';

interface SettingsViewProps {
  onNotify?: (message: string, type: 'success' | 'error' | 'info') => void;
  onNavigateToOutreach?: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ onNotify, onNavigateToOutreach }) => {
  const [settings, setSettings] = useState<MailSettings>(() => mailSettingsStorage.get());
  const [templates, setTemplates] = useState<EmailTemplate[]>(() => emailTemplatesStorage.get());
  const [activeSubTab, setActiveSubTab] = useState<'templates' | 'mail' | 'signature' | 'quotas'>('templates');
  
  // Layout mode for templates: 'split' (Master-Detail workspace) vs 'grid' (Cards)
  const [templateLayoutMode, setTemplateLayoutMode] = useState<'split' | 'grid'>('split');
  
  // Selected template in Master-Detail view
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(() => {
    const defaultTmpl = emailTemplatesStorage.getDefault();
    return defaultTmpl ? defaultTmpl.id : (templates[0]?.id || '');
  });

  // Preview toggle in details pane: raw tags vs sample interpolated
  const [previewMode, setPreviewMode] = useState<'sample' | 'tags'>('sample');

  const [showPassword, setShowPassword] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  // Template Filter & Search State
  const [templateCategoryFilter, setTemplateCategoryFilter] = useState<string>('all');
  const [templateSearchQuery, setTemplateSearchQuery] = useState('');

  // Template Modal State (Create / Edit)
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<EmailTemplate | null>(null);
  const [templateForm, setTemplateForm] = useState<{
    name: string;
    category: TemplateCategory;
    templateRole: TemplateRole;
    subject: string;
    body: string;
    isDefault: boolean;
  }>({
    name: '',
    category: 'builders',
    templateRole: 'general',
    subject: '',
    body: '',
    isDefault: false,
  });

  // Test Email Modal State
  const [testModalOpen, setTestModalOpen] = useState(false);
  const [testRecipient, setTestRecipient] = useState(settings.smtp.fromEmail || 'test@example.com');
  const [testSending, setTestSending] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);

  // Inline Toast Notification State
  const [toastBanner, setToastBanner] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [isBackendSynced, setIsBackendSynced] = useState<boolean>(false);

  // OAuth Authorization & Setup Modal State
  const [oauthConnectingProvider, setOauthConnectingProvider] = useState<'google' | 'microsoft' | null>(null);
  const [oauthSetupModal, setOauthSetupModal] = useState<{
    provider: 'google' | 'microsoft';
    redirectUri: string;
    message: string;
    authUrl?: string | null;
    popupBlocked?: boolean;
  } | null>(null);

  const notify = (message: string, type: 'success' | 'error' | 'info' = 'success') => {
    setToastBanner({ message, type });
    if (onNotify) onNotify(message, type);
    setTimeout(() => {
      setToastBanner(prev => (prev?.message === message ? null : prev));
    }, 3500);
  };

  // Sync Mail Settings & Templates from Backend on Mount (falls back gracefully to localStorage if unmigrated)
  useEffect(() => {
    let active = true;
    const syncFromBackend = async () => {
      try {
        const [remoteSettings, remoteTemplates] = await Promise.allSettled([
          mailSettingsApi.getSettings(),
          emailTemplatesApi.listTemplates(),
        ]);
        if (!active) return;

        if (remoteSettings.status === 'fulfilled') {
          setIsBackendSynced(true);
          setSettings(remoteSettings.value);
          mailSettingsStorage.save(remoteSettings.value);
          if (remoteSettings.value.smtp.fromEmail) {
            setTestRecipient(remoteSettings.value.smtp.fromEmail);
          }
        }
        if (remoteTemplates.status === 'fulfilled') {
          setIsBackendSynced(true);
          setTemplates(remoteTemplates.value);
          emailTemplatesStorage.save(remoteTemplates.value);
          const def = remoteTemplates.value.find(t => t.isDefault) || remoteTemplates.value[0];
          setSelectedTemplateId(def ? def.id : '');
        }
      } catch (err) {
        console.warn('Mail settings backend sync skipped (using local storage):', err);
      }
    };
    syncFromBackend();
    return () => {
      active = false;
    };
  }, []);

  // Listen for OAuth popup completion via postMessage
  useEffect(() => {
    const handleOAuthMessage = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type !== 'RELATEFLOW_OAUTH_RESULT') return;

      setOauthConnectingProvider(null);
      if (event.data.success) {
        try {
          const fresh = await mailSettingsApi.getSettings();
          setSettings(fresh);
          mailSettingsStorage.save(fresh);
        } catch {
          // Ignore refresh error
        }
        setOauthSetupModal(null);
        notify(
          `Connected ${event.data.email || event.data.provider} via OAuth 2.0!`,
          'success'
        );
      } else {
        notify(event.data.message || 'OAuth authorization failed.', 'error');
      }
    };

    window.addEventListener('message', handleOAuthMessage);
    return () => window.removeEventListener('message', handleOAuthMessage);
  }, []);

  // Filtered Templates
  const filteredTemplates = useMemo(() => {
    return templates.filter(tmpl => {
      if (templateCategoryFilter !== 'all' && tmpl.category !== templateCategoryFilter) {
        return false;
      }
      if (templateSearchQuery.trim()) {
        const q = templateSearchQuery.toLowerCase();
        return (
          tmpl.name.toLowerCase().includes(q) ||
          tmpl.subject.toLowerCase().includes(q) ||
          tmpl.body.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [templates, templateCategoryFilter, templateSearchQuery]);

  // Selected Template Object
  const activeTemplate = useMemo(() => {
    return templates.find(t => t.id === selectedTemplateId) || filteredTemplates[0] || templates[0];
  }, [templates, selectedTemplateId, filteredTemplates]);

  // Quick Preset Provider Handler
  const handleApplyPreset = (provider: 'gmail' | 'outlook' | 'zoho' | 'custom') => {
    if (provider === 'gmail') {
      setSettings(prev => ({
        ...prev,
        smtp: {
          ...prev.smtp,
          host: 'smtp.gmail.com',
          port: 587,
          encryption: 'tls',
        }
      }));
    } else if (provider === 'outlook') {
      setSettings(prev => ({
        ...prev,
        smtp: {
          ...prev.smtp,
          host: 'smtp.office365.com',
          port: 587,
          encryption: 'tls',
        }
      }));
    } else if (provider === 'zoho') {
      setSettings(prev => ({
        ...prev,
        smtp: {
          ...prev.smtp,
          host: 'smtp.zoho.com',
          port: 465,
          encryption: 'ssl',
        }
      }));
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const saved = await mailSettingsApi.updateSettings(settings);
      setSettings(saved);
      mailSettingsStorage.save(saved);
    } catch (err) {
      console.warn('Backend save mail settings failed, saving locally:', err);
      mailSettingsStorage.save(settings);
    } finally {
      setIsSaving(false);
      setSaveSuccess(true);
      if (onNotify) onNotify('Mail configuration successfully saved', 'success');
      setTimeout(() => setSaveSuccess(false), 3000);
    }
  };

  const handleReset = async () => {
    if (confirm('Are you sure you want to reset all mail settings to defaults?')) {
      setSettings(DEFAULT_MAIL_SETTINGS);
      mailSettingsStorage.save(DEFAULT_MAIL_SETTINGS);
      try {
        await mailSettingsApi.updateSettings(DEFAULT_MAIL_SETTINGS);
      } catch {
        // Fallback saved locally
      }
      if (onNotify) onNotify('Mail settings reset to default values', 'info');
    }
  };

  const handleRunTestEmail = async () => {
    if (!testRecipient) return;
    setTestSending(true);
    setTestResult(null);

    try {
      // Persist latest settings first before running test handshake
      try {
        const saved = await mailSettingsApi.updateSettings(settings);
        setSettings(saved);
      } catch {
        // Ignore if backend unmigrated
      }
      const res = await mailSettingsApi.testConnection(testRecipient, true);
      setTestResult(res);
    } catch (err) {
      console.warn('Backend test mail unavailable, running local check:', err);
      const isConfigured = settings.authMode === 'oauth' 
        ? (settings.oauth.google.connected || settings.oauth.microsoft.connected)
        : (settings.smtp.host && settings.smtp.username);

      if (isConfigured) {
        setTestResult({
          success: true,
          message: `Local check passed for ${testRecipient}. (Apply backend migration to run live SMTP verification)`
        });
      } else {
        setTestResult({
          success: false,
          message: settings.authMode === 'oauth' 
            ? 'No OAuth provider connected. Please connect Google or Microsoft first.' 
            : 'SMTP Host or Username is missing. Please check your credentials.'
        });
      }
    } finally {
      setTestSending(false);
    }
  };

  const handleOAuthAction = async (provider: 'google' | 'microsoft') => {
    const isConnected =
      provider === 'google'
        ? settings.oauth.google.connected
        : settings.oauth.microsoft.connected;

    if (isConnected) {
      setOauthConnectingProvider(provider);
      try {
        const updated = await mailSettingsApi.disconnectOAuth(provider);
        setSettings(updated);
        mailSettingsStorage.save(updated);
        notify(`Disconnected ${provider === 'google' ? 'Google Workspace' : 'Microsoft 365'} account.`, 'info');
      } catch (err: any) {
        notify(err?.message || 'Failed to disconnect OAuth account.', 'error');
      } finally {
        setOauthConnectingProvider(null);
      }
      return;
    }

    // Open blank popup synchronously inside click handler so browser popup blockers don't block it
    const w = 540;
    const h = 680;
    const left = Math.max(0, window.screenX + (window.outerWidth - w) / 2);
    const top = Math.max(0, window.screenY + (window.outerHeight - h) / 2);
    const popup = window.open(
      'about:blank',
      `relateflow_oauth_${provider}`,
      `width=${w},height=${h},left=${left},top=${top},scrollbars=yes,resizable=yes`
    );

    if (popup && !popup.closed) {
      popup.document.write(
        `<html><body style="font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;color:#334155;">Connecting to ${provider === 'google' ? 'Google Workspace' : 'Microsoft 365'}...</body></html>`
      );
    }

    setOauthConnectingProvider(provider);
    try {
      const authRes = await mailSettingsApi.authorizeOAuth(provider);
      if (!authRes.configured || !authRes.auth_url) {
        if (popup && !popup.closed) popup.close();
        setOauthConnectingProvider(null);
        setOauthSetupModal({
          provider,
          redirectUri: authRes.redirect_uri,
          message: authRes.message,
          authUrl: null,
          popupBlocked: false,
        });
        return;
      }

      if (popup && !popup.closed) {
        popup.location.href = authRes.auth_url;
        // Watch in case user closes popup manually without completing
        const pollTimer = window.setInterval(() => {
          if (popup.closed) {
            window.clearInterval(pollTimer);
            setOauthConnectingProvider(null);
          }
        }, 600);
      } else {
        // Popup blocked by browser; give user a direct link modal
        setOauthConnectingProvider(null);
        setOauthSetupModal({
          provider,
          redirectUri: authRes.redirect_uri,
          message: 'Your browser blocked the authorization popup window.',
          authUrl: authRes.auth_url,
          popupBlocked: true,
        });
      }
    } catch (err: any) {
      if (popup && !popup.closed) popup.close();
      setOauthConnectingProvider(null);
      notify(err?.message || 'Unable to start OAuth authorization.', 'error');
    }
  };

  const handleToggleGoogleOAuth = () => handleOAuthAction('google');
  const handleToggleMicrosoftOAuth = () => handleOAuthAction('microsoft');

  // --- TEMPLATE CRUD ACTIONS ---
  const handleOpenCreateTemplate = () => {
    setEditingTemplate(null);
    setTemplateForm({
      name: '',
      category: 'builders',
      templateRole: 'general',
      subject: '',
      body: '',
      isDefault: false,
    });
    setTemplateModalOpen(true);
  };

  const handleOpenEditTemplate = (tmpl: EmailTemplate) => {
    setEditingTemplate(tmpl);
    setTemplateForm({
      name: tmpl.name,
      category: tmpl.category,
      templateRole: tmpl.templateRole || 'general',
      subject: tmpl.subject,
      body: tmpl.body,
      isDefault: Boolean(tmpl.isDefault),
    });
    setTemplateModalOpen(true);
  };

  const handleSaveTemplateModal = async () => {
    const plainBodyText = templateForm.body.replace(/<[^>]*>/g, '').trim();
    if (!templateForm.name.trim() || !templateForm.subject.trim() || !plainBodyText) {
      alert('Please fill out the template name, subject, and body.');
      return;
    }

    if (editingTemplate) {
      try {
        const updatedItem = await emailTemplatesApi.updateTemplate(editingTemplate.id, {
          name: templateForm.name,
          category: templateForm.category,
          templateRole: templateForm.templateRole,
          subject: templateForm.subject,
          body: templateForm.body,
          isDefault: templateForm.isDefault,
        });
        const refreshed = await emailTemplatesApi.listTemplates();
        setTemplates(refreshed);
        emailTemplatesStorage.save(refreshed);
        setSelectedTemplateId(updatedItem.id);
      } catch (err: any) {
        if (isBackendSynced && err?.message) {
          notify(err.message, 'error');
          return;
        }
        const updated = emailTemplatesStorage.update(editingTemplate.id, {
          name: templateForm.name,
          category: templateForm.category,
          templateRole: templateForm.templateRole,
          subject: templateForm.subject,
          body: templateForm.body,
          isDefault: templateForm.isDefault,
        });
        setTemplates(updated);
        setSelectedTemplateId(editingTemplate.id);
      }
      notify(`Template "${templateForm.name}" updated`, 'success');
    } else {
      try {
        const created = await emailTemplatesApi.createTemplate({
          name: templateForm.name,
          category: templateForm.category,
          templateRole: templateForm.templateRole,
          subject: templateForm.subject,
          body: templateForm.body,
          isDefault: templateForm.isDefault,
        });
        const refreshed = await emailTemplatesApi.listTemplates();
        setTemplates(refreshed);
        emailTemplatesStorage.save(refreshed);
        setSelectedTemplateId(created.id);
        notify(`Template "${created.name}" created`, 'success');
      } catch (err: any) {
        if (isBackendSynced && err?.message) {
          notify(err.message, 'error');
          return;
        }
        const created = emailTemplatesStorage.add({
          name: templateForm.name,
          category: templateForm.category,
          templateRole: templateForm.templateRole,
          subject: templateForm.subject,
          body: templateForm.body,
          isDefault: templateForm.isDefault,
        });
        const refreshed = emailTemplatesStorage.get();
        setTemplates(refreshed);
        setSelectedTemplateId(created.id);
        notify(`Template "${created.name}" created`, 'success');
      }
    }

    setTemplateModalOpen(false);
  };

  // Keyboard Shortcut: Ctrl+S / Cmd+S to save template when modal is open
  const handleSaveTemplateRef = useRef(handleSaveTemplateModal);
  handleSaveTemplateRef.current = handleSaveTemplateModal;

  useEffect(() => {
    if (!templateModalOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        e.stopPropagation();
        handleSaveTemplateRef.current();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [templateModalOpen]);

  const handleSetDefaultTemplate = async (id: string) => {
    try {
      await emailTemplatesApi.setDefaultTemplate(id);
      const refreshed = await emailTemplatesApi.listTemplates();
      setTemplates(refreshed);
      emailTemplatesStorage.save(refreshed);
      const tmpl = refreshed.find(t => t.id === id);
      notify(`"${tmpl?.name}" is now the active default template`, 'success');
    } catch {
      const updated = emailTemplatesStorage.setDefault(id);
      setTemplates(updated);
      const tmpl = updated.find(t => t.id === id);
      notify(`"${tmpl?.name}" is now the active default template`, 'success');
    }
  };

  const handleDuplicateTemplate = async (id: string) => {
    try {
      const copy = await emailTemplatesApi.duplicateTemplate(id);
      const refreshed = await emailTemplatesApi.listTemplates();
      setTemplates(refreshed);
      emailTemplatesStorage.save(refreshed);
      setSelectedTemplateId(copy.id);
      notify(`Duplicated into "${copy.name}"`, 'success');
    } catch {
      const copy = emailTemplatesStorage.duplicate(id);
      if (copy) {
        const refreshed = emailTemplatesStorage.get();
        setTemplates(refreshed);
        setSelectedTemplateId(copy.id);
        notify(`Duplicated into "${copy.name}"`, 'success');
      }
    }
  };

  const handleDeleteTemplate = async (id: string, name: string) => {
    if (confirm(`Are you sure you want to delete template "${name}"?`)) {
      try {
        await emailTemplatesApi.deleteTemplate(id);
        const refreshed = await emailTemplatesApi.listTemplates();
        setTemplates(refreshed);
        emailTemplatesStorage.save(refreshed);
        if (selectedTemplateId === id) {
          setSelectedTemplateId(refreshed[0]?.id || '');
        }
      } catch {
        const updated = emailTemplatesStorage.delete(id);
        setTemplates(updated);
        if (selectedTemplateId === id) {
          setSelectedTemplateId(updated[0]?.id || '');
        }
      }
      notify(`Template "${name}" deleted`, 'info');
    }
  };

  const handleInsertVariableInModal = (tag: string, field: 'subject' | 'body') => {
    if (field === 'subject') {
      setTemplateForm(prev => ({
        ...prev,
        subject: prev.subject + ` {{${tag}}}`
      }));
    } else {
      setTemplateForm(prev => ({
        ...prev,
        body: prev.body + `{{${tag}}}`
      }));
    }
  };

  // Sample data interpolation for preview
  const sampleContact = {
    name: 'Rajesh Sharma',
    company: 'Skyline Infrastructure & Developers',
    industry: 'Real Estate & Civil Construction',
    designation: 'VP of Procurement & Site Projects',
    email: 'r.sharma@skylinedev.com'
  };

  const interpolateSample = (text: string) => {
    if (!text) return '';
    return text
      .replace(/{{name}}/gi, sampleContact.name)
      .replace(/{{company}}/gi, sampleContact.company)
      .replace(/{{industry}}/gi, sampleContact.industry)
      .replace(/{{designation}}/gi, sampleContact.designation)
      .replace(/{{email}}/gi, sampleContact.email);
  };

  return (
    <div className="space-y-5 max-w-6xl mx-auto pb-12">
      {/* Top Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold font-display text-slate-900 tracking-tight flex items-center gap-2.5">
            <Mail className="w-6 h-6 text-[#088395]" />
            Mail & Outreach Settings
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Organize client-specific email templates, configure SMTP/OAuth mailers, and customize delivery policies.
          </p>
        </div>

        {/* Global Actions Bar */}
        <div className="flex items-center gap-2 shrink-0">
          {activeSubTab === 'templates' ? (
            <button
              onClick={handleOpenCreateTemplate}
              className="px-4 py-2 text-xs font-bold text-white bg-[#EB673E] hover:bg-[#D5562E] rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Plus className="w-4 h-4" />
              Create New Template
            </button>
          ) : (
            <>
              <button
                onClick={() => setTestModalOpen(true)}
                className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
              >
                <Send className="w-3.5 h-3.5 text-[#088395]" />
                Test Mail
              </button>
              <button
                onClick={handleReset}
                title="Reset to factory defaults"
                className="p-2 text-slate-500 hover:text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                onClick={handleSave}
                disabled={isSaving}
                className={`px-4 py-2 text-xs font-semibold text-white rounded-lg transition-all flex items-center gap-1.5 shadow-xs cursor-pointer ${
                  saveSuccess 
                    ? 'bg-emerald-600 hover:bg-emerald-700' 
                    : 'bg-[#088395] hover:bg-[#066B7A]'
                }`}
              >
                {isSaving ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Saving...
                  </>
                ) : saveSuccess ? (
                  <>
                    <Check className="w-4 h-4" />
                    Saved!
                  </>
                ) : (
                  <>
                    <CheckCheck className="w-4 h-4" />
                    Save Changes
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Inline Toast Feedback Banner */}
      {toastBanner && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between shadow-2xs animate-in fade-in ${
            toastBanner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : toastBanner.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-blue-50 border-blue-200 text-blue-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {toastBanner.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            )}
            <span>{toastBanner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setToastBanner(null)}
            className="text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Primary Subtab Navigation */}
      <div className="flex items-center gap-2 border-b border-slate-200 overflow-x-auto">
        <button
          onClick={() => setActiveSubTab('templates')}
          className={`pb-3 px-3.5 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 cursor-pointer shrink-0 ${
            activeSubTab === 'templates'
              ? 'border-[#088395] text-[#088395] font-semibold'
              : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
          }`}
        >
          <FileText className="w-4 h-4" />
          Email Templates Hub
          <span className="px-2 py-0.5 text-[11px] bg-teal-100 text-[#088395] rounded-full font-bold">
            {templates.length}
          </span>
        </button>
        <button
          onClick={() => setActiveSubTab('mail')}
          className={`pb-3 px-3.5 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 cursor-pointer shrink-0 ${
            activeSubTab === 'mail'
              ? 'border-[#088395] text-[#088395] font-semibold'
              : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
          }`}
        >
          <Server className="w-4 h-4" />
          Mail Delivery & Authentication
        </button>
        <button
          onClick={() => setActiveSubTab('signature')}
          className={`pb-3 px-3.5 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 cursor-pointer shrink-0 ${
            activeSubTab === 'signature'
              ? 'border-[#088395] text-[#088395] font-semibold'
              : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
          }`}
        >
          <Key className="w-4 h-4" />
          Sender Identity & Signature
        </button>
        <button
          onClick={() => setActiveSubTab('quotas')}
          className={`pb-3 px-3.5 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 cursor-pointer shrink-0 ${
            activeSubTab === 'quotas'
              ? 'border-[#088395] text-[#088395] font-semibold'
              : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
          }`}
        >
          <Sliders className="w-4 h-4" />
          Throttling & Deliverability Quotas
        </button>
      </div>

      {/* ======================================================== */}
      {/* SUBTAB 0: USER-FRIENDLY MULTI-TEMPLATE MANAGER           */}
      {/* ======================================================== */}
      {activeSubTab === 'templates' && (
        <div className="space-y-4">
          
          {/* Top Control Bar: Category Pills + Search + Layout Switcher */}
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            {/* Category Filter Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                onClick={() => setTemplateCategoryFilter('all')}
                className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer shrink-0 ${
                  templateCategoryFilter === 'all'
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                All Templates ({templates.length})
              </button>
              {TEMPLATE_CATEGORIES.map(cat => {
                const count = templates.filter(t => t.category === cat.id).length;
                return (
                  <button
                    key={cat.id}
                    onClick={() => setTemplateCategoryFilter(cat.id)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer shrink-0 flex items-center gap-1.5 ${
                      templateCategoryFilter === cat.id
                        ? 'bg-[#088395] text-white font-semibold shadow-2xs'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    <span>{cat.icon}</span>
                    <span>{cat.label}</span>
                    <span className="text-[10px] opacity-75 font-mono">({count})</span>
                  </button>
                );
              })}
            </div>

            {/* Right Tools: Search & Layout Toggle */}
            <div className="flex items-center gap-2 shrink-0">
              <div className="relative w-full sm:w-56">
                <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  value={templateSearchQuery}
                  onChange={(e) => setTemplateSearchQuery(e.target.value)}
                  placeholder="Search template name, content..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#088395]"
                />
              </div>

              {/* View Layout Switcher: Split Workspace vs Grid Cards */}
              <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                <button
                  onClick={() => setTemplateLayoutMode('split')}
                  title="Split Workspace (Master List + Live Reader Pane)"
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                    templateLayoutMode === 'split'
                      ? 'bg-white text-[#088395] shadow-2xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Columns className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setTemplateLayoutMode('grid')}
                  title="Grid Cards Overview"
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                    templateLayoutMode === 'grid'
                      ? 'bg-white text-[#088395] shadow-2xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <LayoutGrid className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* VIEW MODE 1: MASTER-DETAIL SPLIT WORKSPACE (Recommended) */}
          {templateLayoutMode === 'split' ? (
            <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[580px]">
              
              {/* Left Column: Template List (5 columns) */}
              <div className="lg:col-span-5 border-r border-slate-200 flex flex-col bg-slate-50/50">
                {/* List Header */}
                <div className="p-3 border-b border-slate-200 bg-slate-100/70 flex items-center justify-between text-xs font-semibold text-slate-600">
                  <span>Available Templates ({filteredTemplates.length})</span>
                  <span className="text-[11px] text-slate-400">Click to inspect & edit</span>
                </div>

                {/* List Items */}
                <div className="flex-1 overflow-y-auto divide-y divide-slate-100 p-2 space-y-1.5">
                  {filteredTemplates.length === 0 ? (
                    <div className="py-16 text-center text-slate-400 text-xs">
                      <FileText className="w-8 h-8 mx-auto text-slate-300 mb-2" />
                      <p className="font-semibold text-slate-600">No matching templates</p>
                      <p className="text-[11px] mt-0.5">Try clearing filters or search terms.</p>
                    </div>
                  ) : (
                    filteredTemplates.map(tmpl => {
                      const isSelected = tmpl.id === activeTemplate?.id;
                      const catMeta = TEMPLATE_CATEGORIES.find(c => c.id === tmpl.category);

                      return (
                        <div
                          key={tmpl.id}
                          onClick={() => setSelectedTemplateId(tmpl.id)}
                          className={`p-3.5 rounded-xl cursor-pointer transition-all border text-left ${
                            isSelected
                              ? 'bg-white border-[#088395] shadow-xs ring-1 ring-[#088395]/20'
                              : 'bg-white hover:bg-slate-50/90 border-slate-200/80'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="px-2 py-0.5 text-[10px] font-semibold bg-slate-100 text-slate-700 rounded flex items-center gap-1">
                                <span>{catMeta?.icon || '📁'}</span>
                                <span>{catMeta?.label || tmpl.category}</span>
                              </span>
                              {tmpl.templateRole === 'template_a' && (
                                <span className="px-1.5 py-0.5 text-[10px] font-bold bg-teal-100 text-[#088395] rounded">
                                  Template A
                                </span>
                              )}
                              {tmpl.templateRole === 'template_b' && (
                                <span className="px-1.5 py-0.5 text-[10px] font-bold bg-orange-100 text-[#EB673E] rounded">
                                  Template B
                                </span>
                              )}
                            </div>

                            {tmpl.isDefault && (
                              <span className="px-2 py-0.5 text-[10px] font-bold bg-emerald-100 text-emerald-800 rounded flex items-center gap-1 shrink-0">
                                <Star className="w-3 h-3 fill-emerald-600 text-emerald-600" />
                                Active
                              </span>
                            )}
                          </div>

                          <h4 className="text-xs font-bold text-slate-900 truncate">
                            {tmpl.name}
                          </h4>

                          <p className="text-[11px] font-mono text-slate-500 truncate mt-1">
                            {tmpl.subject}
                          </p>

                          <div className="flex items-center justify-between mt-2 pt-1.5 border-t border-slate-100 text-[10px] text-slate-400">
                            <span>{tmpl.updatedAt ? `Edited ${new Date(tmpl.updatedAt).toLocaleDateString()}` : 'System Preset'}</span>
                            <span className="text-[#088395] font-semibold flex items-center gap-0.5">
                              View full letter <ChevronRight className="w-3 h-3" />
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Right Column: Full Template Inspector & Workspace (7 columns) */}
              <div className="lg:col-span-7 flex flex-col bg-white">
                {activeTemplate ? (
                  <>
                    {/* Workspace Top Toolbar */}
                    <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                            Active Workspace
                          </span>
                          {activeTemplate.isDefault ? (
                            <span className="px-2 py-0.5 text-[10px] font-bold bg-emerald-100 text-emerald-800 rounded-full flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                              Active Default for Bulk Dispatch
                            </span>
                          ) : (
                            <button
                              onClick={() => handleSetDefaultTemplate(activeTemplate.id)}
                              className="px-2 py-0.5 text-[11px] font-medium text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-md transition-colors flex items-center gap-1 cursor-pointer"
                            >
                              <Star className="w-3 h-3" />
                              Set as Active Default
                            </button>
                          )}
                        </div>
                        <h2 className="text-base font-bold text-slate-900 mt-0.5">
                          {activeTemplate.name}
                        </h2>
                      </div>

                      {/* Action Buttons */}
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handleOpenEditTemplate(activeTemplate)}
                          className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
                        >
                          <Edit2 className="w-3.5 h-3.5 text-[#088395]" />
                          Edit
                        </button>
                        <button
                          onClick={() => handleDuplicateTemplate(activeTemplate.id)}
                          title="Clone as new template"
                          className="p-1.5 text-slate-600 hover:text-[#088395] hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDeleteTemplate(activeTemplate.id, activeTemplate.name)}
                          title="Delete template"
                          className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 border border-slate-200 rounded-lg transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Email Letter Preview Box */}
                    <div className="p-5 flex-1 overflow-y-auto space-y-4">
                      
                      {/* Preview Mode Switcher */}
                      <div className="flex items-center justify-between bg-slate-100/80 p-2 rounded-lg border border-slate-200 text-xs">
                        <span className="text-slate-500 font-medium flex items-center gap-1.5">
                          <Eye className="w-3.5 h-3.5 text-[#088395]" />
                          Display Format:
                        </span>

                        <div className="flex items-center gap-1 bg-white p-0.5 rounded-md border border-slate-200 shadow-2xs">
                          <button
                            onClick={() => setPreviewMode('sample')}
                            className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                              previewMode === 'sample'
                                ? 'bg-[#088395] text-white font-semibold'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Sample Client Data
                          </button>
                          <button
                            onClick={() => setPreviewMode('tags')}
                            className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                              previewMode === 'tags'
                                ? 'bg-[#088395] text-white font-semibold'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Raw Tags &#123;&#123;tags&#125;&#125;
                          </button>
                        </div>
                      </div>

                      {/* Formatted Envelope Card */}
                      <div className="border border-slate-300 rounded-xl bg-white shadow-xs overflow-hidden">
                        {/* Meta Header */}
                        <div className="bg-slate-50 p-4 border-b border-slate-200 space-y-2 text-xs">
                          <div className="flex items-center gap-2">
                            <span className="text-slate-400 font-semibold w-20">Sample Recipient:</span>
                            <span className="font-semibold text-slate-800">
                              {sampleContact.name} &lt;{sampleContact.email}&gt;
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-slate-400 font-semibold w-20">Target Client:</span>
                            <span className="text-slate-700">
                              {sampleContact.company} ({sampleContact.industry})
                            </span>
                          </div>
                          <div className="flex items-center gap-2 pt-1 border-t border-slate-200/60">
                            <span className="text-slate-400 font-semibold w-20">Subject Line:</span>
                            <span className="font-bold text-slate-900 font-mono text-xs">
                              {previewMode === 'sample' 
                                ? interpolateSample(activeTemplate.subject) 
                                : activeTemplate.subject}
                            </span>
                          </div>
                        </div>

                        {/* Letter Body */}
                        <div 
                          className="p-6 text-sm leading-relaxed text-slate-800 font-sans [&_h2]:text-lg [&_h2]:font-bold [&_h2]:mb-2 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:mb-1.5 [&_p]:mb-2.5 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:mb-2.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:mb-2.5"
                          dangerouslySetInnerHTML={{
                            __html: previewMode === 'sample' 
                              ? interpolateSample(activeTemplate.body) 
                              : activeTemplate.body
                          }}
                        />

                        {/* Signature snippet */}
                        {settings.signature && (
                          <div className="px-6 pb-4 text-xs text-slate-500 whitespace-pre-line font-mono border-t border-slate-100 pt-3">
                            {settings.signature}
                          </div>
                        )}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center p-12 text-slate-400">
                    <FileText className="w-12 h-12 text-slate-300 mb-2" />
                    <p className="font-semibold text-slate-700">
                      {templates.length === 0 ? 'No templates created yet' : 'No template selected'}
                    </p>
                    <p className="text-xs mt-1 mb-4 text-center max-w-xs">
                      {templates.length === 0
                        ? 'Create your own custom HTML email templates tailored to your clients.'
                        : 'Select a template on the left or create a new one.'}
                    </p>
                    <button
                      onClick={handleOpenCreateTemplate}
                      className="px-4 py-2 text-xs font-bold text-white bg-[#EB673E] hover:bg-[#D5562E] rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs"
                    >
                      <Plus className="w-4 h-4" />
                      Create New Template
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* VIEW MODE 2: GRID CARDS OVERVIEW */
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredTemplates.length === 0 ? (
                <div className="md:col-span-2 bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-400">
                  <FileText className="w-12 h-12 mx-auto text-slate-300 mb-2" />
                  <p className="font-semibold text-slate-700">
                    {templates.length === 0 ? 'No email templates created yet' : 'No matching templates found'}
                  </p>
                  <p className="text-xs mt-1 mb-4">
                    {templates.length === 0
                      ? 'Click below to create your first custom template.'
                      : 'Try clearing category filters or search terms.'}
                  </p>
                  <button
                    onClick={handleOpenCreateTemplate}
                    className="px-4 py-2 text-xs font-bold text-white bg-[#EB673E] hover:bg-[#D5562E] rounded-lg transition-colors inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Plus className="w-4 h-4" />
                    Create New Template
                  </button>
                </div>
              ) : (
              filteredTemplates.map(tmpl => {
                const catMeta = TEMPLATE_CATEGORIES.find(c => c.id === tmpl.category);
                return (
                  <div
                    key={tmpl.id}
                    className={`bg-white rounded-xl border p-5 shadow-2xs flex flex-col justify-between transition-all hover:border-[#088395]/60 ${
                      tmpl.isDefault ? 'border-[#088395] ring-2 ring-[#088395]/15' : 'border-slate-200'
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-2 py-0.5 text-[10px] font-semibold bg-slate-100 text-slate-700 rounded flex items-center gap-1">
                          <span>{catMeta?.icon || '📁'}</span>
                          <span>{catMeta?.label || tmpl.category}</span>
                        </span>

                        {tmpl.isDefault ? (
                          <span className="px-2 py-0.5 text-[10px] font-bold bg-emerald-100 text-emerald-800 rounded flex items-center gap-1">
                            <Star className="w-3 h-3 fill-emerald-600 text-emerald-600" />
                            Active Default
                          </span>
                        ) : (
                          <button
                            onClick={() => handleSetDefaultTemplate(tmpl.id)}
                            className="text-[11px] text-slate-400 hover:text-amber-600 flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <Star className="w-3.5 h-3.5" />
                            Set as Active
                          </button>
                        )}
                      </div>

                      <h3 className="font-bold text-slate-900 text-sm">
                        {tmpl.name}
                      </h3>

                      <div className="text-xs bg-slate-50 p-2.5 rounded-lg border border-slate-200 font-mono text-slate-700 truncate">
                        <span className="font-semibold text-slate-400">Subject: </span>
                        {tmpl.subject}
                      </div>

                      <p className="text-xs text-slate-500 line-clamp-3 leading-relaxed font-sans">
                        {tmpl.body.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()}
                      </p>
                    </div>

                    <div className="pt-4 mt-4 border-t border-slate-100 flex items-center justify-between">
                      <span className="text-[10px] text-slate-400">
                        {tmpl.updatedAt ? `Updated ${new Date(tmpl.updatedAt).toLocaleDateString()}` : 'System Preset'}
                      </span>

                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => {
                            setSelectedTemplateId(tmpl.id);
                            setTemplateLayoutMode('split');
                          }}
                          className="px-2 py-1 text-xs font-semibold text-[#088395] hover:bg-teal-50 rounded transition-colors"
                        >
                          Inspect &rarr;
                        </button>
                        <button
                          onClick={() => handleDuplicateTemplate(tmpl.id)}
                          title="Duplicate"
                          className="p-1.5 text-slate-500 hover:text-[#088395] hover:bg-teal-50 rounded transition-colors"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleOpenEditTemplate(tmpl)}
                          title="Edit"
                          className="p-1.5 text-slate-500 hover:text-[#088395] hover:bg-teal-50 rounded transition-colors"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDeleteTemplate(tmpl.id, tmpl.name)}
                          title="Delete"
                          className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
              )}
            </div>
          )}

        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 1: MAIL DELIVERY & AUTHENTICATION (SMTP vs OAuth)     */}
      {/* ======================================================== */}
      {activeSubTab === 'mail' && (
        <div className="space-y-6">
          {/* Method Selector: SMTP vs OAuth */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-2xs space-y-4">
            <div>
              <label className="text-sm font-semibold text-slate-900 block">
                Primary Outbound Delivery Method
              </label>
              <p className="text-xs text-slate-500 mt-0.5">
                Choose how RelateFlow will authenticate and route your bulk outreach emails.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Option 1: SMTP */}
              <div
                onClick={() => setSettings(prev => ({ ...prev, authMode: 'smtp' }))}
                className={`p-4 rounded-xl border-2 cursor-pointer transition-all flex items-start gap-3 ${
                  settings.authMode === 'smtp'
                    ? 'border-[#088395] bg-teal-50/40 text-slate-900 shadow-xs'
                    : 'border-slate-200 bg-white hover:border-slate-300 text-slate-600'
                }`}
              >
                <div className={`p-2 rounded-lg shrink-0 ${
                  settings.authMode === 'smtp' ? 'bg-[#088395] text-white' : 'bg-slate-100 text-slate-500'
                }`}>
                  <Server className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm">Standard SMTP Server</span>
                    {settings.authMode === 'smtp' && (
                      <span className="px-1.5 py-0.5 text-[10px] font-bold bg-[#088395] text-white rounded">
                        Active
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    Direct credentials connection via host, port, TLS/SSL and username/password. Works with any custom mail server or app passwords.
                  </p>
                </div>
              </div>

              {/* Option 2: OAuth 2.0 */}
              <div
                onClick={() => setSettings(prev => ({ ...prev, authMode: 'oauth' }))}
                className={`p-4 rounded-xl border-2 cursor-pointer transition-all flex items-start gap-3 ${
                  settings.authMode === 'oauth'
                    ? 'border-[#088395] bg-teal-50/40 text-slate-900 shadow-xs'
                    : 'border-slate-200 bg-white hover:border-slate-300 text-slate-600'
                }`}
              >
                <div className={`p-2 rounded-lg shrink-0 ${
                  settings.authMode === 'oauth' ? 'bg-[#088395] text-white' : 'bg-slate-100 text-slate-500'
                }`}>
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm">OAuth 2.0 SSO Connect</span>
                    {settings.authMode === 'oauth' && (
                      <span className="px-1.5 py-0.5 text-[10px] font-bold bg-[#088395] text-white rounded">
                        Active
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    Zero password storage. Secure token authentication via Google Workspace Gmail API or Microsoft 365 Graph API.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* If Standard SMTP Selected */}
          {settings.authMode === 'smtp' && (
            <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-2xs space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                <div>
                  <h3 className="font-semibold text-slate-900 text-base">
                    SMTP Server Configuration
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Configure your mail host, authentication ports, and sending credentials.
                  </p>
                </div>

                {/* Presets */}
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-slate-400 font-medium mr-1">Quick Presets:</span>
                  <button
                    onClick={() => handleApplyPreset('gmail')}
                    type="button"
                    className="px-2.5 py-1 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 rounded transition-colors cursor-pointer"
                  >
                    Gmail
                  </button>
                  <button
                    onClick={() => handleApplyPreset('outlook')}
                    type="button"
                    className="px-2.5 py-1 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 rounded transition-colors cursor-pointer"
                  >
                    Office 365
                  </button>
                  <button
                    onClick={() => handleApplyPreset('zoho')}
                    type="button"
                    className="px-2.5 py-1 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 rounded transition-colors cursor-pointer"
                  >
                    Zoho
                  </button>
                </div>
              </div>

              {/* Host & Port Grid */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    SMTP Host / Server Address *
                  </label>
                  <input
                    type="text"
                    value={settings.smtp.host}
                    onChange={(e) => setSettings(prev => ({
                      ...prev,
                      smtp: { ...prev.smtp, host: e.target.value }
                    }))}
                    placeholder="e.g. smtp.gmail.com or mail.yourdomain.com"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#088395] focus:border-transparent font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Port *
                  </label>
                  <input
                    type="number"
                    value={settings.smtp.port}
                    onChange={(e) => setSettings(prev => ({
                      ...prev,
                      smtp: { ...prev.smtp, port: Number(e.target.value) || 587 }
                    }))}
                    placeholder="587"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#088395] focus:border-transparent font-mono"
                  />
                </div>
              </div>

              {/* Encryption & Security */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Encryption Protocol
                </label>
                <div className="grid grid-cols-3 gap-3">
                  {(['tls', 'ssl', 'none'] as SMTPEncryption[]).map((mode) => (
                    <label
                      key={mode}
                      className={`flex items-center justify-center gap-2 p-2.5 border rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                        settings.smtp.encryption === mode
                          ? 'border-[#088395] bg-teal-50 text-[#088395] font-semibold'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="encryption"
                        value={mode}
                        checked={settings.smtp.encryption === mode}
                        onChange={() => setSettings(prev => ({
                          ...prev,
                          smtp: { ...prev.smtp, encryption: mode }
                        }))}
                        className="sr-only"
                      />
                      <span className="uppercase">{mode === 'none' ? 'Plain / None' : mode}</span>
                      {mode === 'tls' && <span className="text-[10px] text-slate-400">(Port 587)</span>}
                      {mode === 'ssl' && <span className="text-[10px] text-slate-400">(Port 465)</span>}
                    </label>
                  ))}
                </div>
              </div>

              {/* Credentials */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    SMTP Username / Login Email *
                  </label>
                  <input
                    type="text"
                    value={settings.smtp.username}
                    onChange={(e) => setSettings(prev => ({
                      ...prev,
                      smtp: { ...prev.smtp, username: e.target.value }
                    }))}
                    placeholder="e.g. outreach@qtech.com"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#088395] focus:border-transparent"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    SMTP Password / App Password *
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={settings.smtp.password || ''}
                      onChange={(e) => setSettings(prev => ({
                        ...prev,
                        smtp: { ...prev.smtp, password: e.target.value }
                      }))}
                      placeholder={settings.smtp.hasPassword ? 'Saved securely (leave blank to keep)' : '••••••••••••••••'}
                      className="w-full px-3 py-2 pr-10 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#088395] focus:border-transparent font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              {/* Helpful Notice about Gmail / 2FA */}
              <div className="p-3.5 bg-blue-50/70 border border-blue-200 rounded-lg flex items-start gap-2.5 text-xs text-blue-800">
                <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <span className="font-semibold">Using Google Workspace or Gmail?</span>
                  <p className="text-blue-700 leading-relaxed">
                    Google requires generating a 16-character <strong>App Password</strong> in your Google Account security settings if 2-Step Verification is active. Standard account passwords will fail authentication.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* If OAuth 2.0 Selected */}
          {settings.authMode === 'oauth' && (
            <div className="space-y-4">
              {/* Google Workspace Card */}
              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-start gap-3.5">
                  <div className="w-10 h-10 rounded-lg bg-red-50 border border-red-200 flex items-center justify-center font-bold text-red-600 text-lg shrink-0">
                    G
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <h4 className="font-semibold text-slate-900 text-sm">
                        Google Workspace / Gmail API
                      </h4>
                      {settings.oauth.google.connected ? (
                        <span className="px-2 py-0.5 text-[10px] font-semibold bg-emerald-100 text-emerald-800 rounded-full flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" />
                          Connected
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 text-[10px] font-semibold bg-slate-100 text-slate-600 rounded-full">
                          Disconnected
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      Send bulk outreach directly via your authorized Google Workspace domain mailbox.
                    </p>
                    {settings.oauth.google.connected && (
                      <div className="text-xs font-mono text-slate-600 bg-slate-50 px-2 py-1 rounded border border-slate-200 inline-block mt-1">
                        Active Account: {settings.oauth.google.connectedEmail || 'workspace@qtech.com'}
                      </div>
                    )}
                  </div>
                </div>

                <div className="shrink-0">
                  <button
                    onClick={handleToggleGoogleOAuth}
                    disabled={oauthConnectingProvider === 'google'}
                    type="button"
                    className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-60 ${
                      settings.oauth.google.connected
                        ? 'border border-red-300 text-red-700 bg-red-50 hover:bg-red-100'
                        : 'bg-[#EB673E] text-white hover:bg-[#D5562E] shadow-2xs'
                    }`}
                  >
                    {oauthConnectingProvider === 'google'
                      ? 'Waiting for Google...'
                      : settings.oauth.google.connected
                      ? 'Disconnect Google Account'
                      : 'Connect Google Workspace'}
                  </button>
                </div>
              </div>

              {/* Microsoft 365 Card */}
              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-start gap-3.5">
                  <div className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center font-bold text-blue-600 text-lg shrink-0">
                    M
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <h4 className="font-semibold text-slate-900 text-sm">
                        Microsoft 365 / Azure AD Graph
                      </h4>
                      {settings.oauth.microsoft.connected ? (
                        <span className="px-2 py-0.5 text-[10px] font-semibold bg-emerald-100 text-emerald-800 rounded-full flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" />
                          Connected
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 text-[10px] font-semibold bg-slate-100 text-slate-600 rounded-full">
                          Disconnected
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      OAuth 2.0 integration for enterprise Microsoft Exchange / Outlook business mailboxes.
                    </p>
                    {settings.oauth.microsoft.connected && (
                      <div className="text-xs font-mono text-slate-600 bg-slate-50 px-2 py-1 rounded border border-slate-200 inline-block mt-1">
                        Active Account: {settings.oauth.microsoft.connectedEmail || 'admin@m365.qtech.com'}
                      </div>
                    )}
                  </div>
                </div>

                <div className="shrink-0">
                  <button
                    onClick={handleToggleMicrosoftOAuth}
                    disabled={oauthConnectingProvider === 'microsoft'}
                    type="button"
                    className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-60 ${
                      settings.oauth.microsoft.connected
                        ? 'border border-red-300 text-red-700 bg-red-50 hover:bg-red-100'
                        : 'bg-[#088395] text-white hover:bg-[#066B7A] shadow-2xs'
                    }`}
                  >
                    {oauthConnectingProvider === 'microsoft'
                      ? 'Waiting for Microsoft...'
                      : settings.oauth.microsoft.connected
                      ? 'Disconnect Microsoft Account'
                      : 'Connect Microsoft 365'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 2: SENDER IDENTITY & SIGNATURE                       */}
      {/* ======================================================== */}
      {activeSubTab === 'signature' && (
        <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-2xs space-y-5">
          <div>
            <h3 className="font-semibold text-slate-900 text-base">
              Default Sender Identity
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              These details appear in the "From" and "Reply-To" fields of all bulk outreach communications.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Sender Display Name *
              </label>
              <input
                type="text"
                value={settings.smtp.fromName}
                onChange={(e) => setSettings(prev => ({
                  ...prev,
                  smtp: { ...prev.smtp, fromName: e.target.value }
                }))}
                placeholder="e.g. Sarah Jenkins | RelateFlow Sales"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#088395]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                From Email Address *
              </label>
              <input
                type="email"
                value={settings.smtp.fromEmail}
                onChange={(e) => setSettings(prev => ({
                  ...prev,
                  smtp: { ...prev.smtp, fromEmail: e.target.value }
                }))}
                placeholder="outreach@relateflow.io"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#088395]"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Reply-To Email Address (Optional)
              </label>
              <input
                type="email"
                value={settings.smtp.replyTo || ''}
                onChange={(e) => setSettings(prev => ({
                  ...prev,
                  smtp: { ...prev.smtp, replyTo: e.target.value }
                }))}
                placeholder="replies@relateflow.io (defaults to From Email if empty)"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#088395]"
              />
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Global Email Signature & Disclaimer
            </label>
            <p className="text-xs text-slate-500 mb-2">
              Automatically appended at the end of each personalized email body.
            </p>
            <textarea
              rows={4}
              value={settings.signature || ''}
              onChange={(e) => setSettings(prev => ({
                ...prev,
                signature: e.target.value
              }))}
              placeholder="e.g. Warm regards,&#10;Business Development Team&#10;Qrious Tech Innovations"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#088395] font-mono text-xs"
            />
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 3: DELIVERABILITY & QUOTAS                           */}
      {/* ======================================================== */}
      {activeSubTab === 'quotas' && (
        <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-2xs space-y-5">
          <div>
            <h3 className="font-semibold text-slate-900 text-base">
              Deliverability Protection & Quotas
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Prevent domain blacklisting and spam filtering by pacing bulk emails and honoring opt-outs.
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <div className="flex items-center justify-between text-xs font-semibold text-slate-700 mb-1">
                <span>Maximum Daily Sending Limit</span>
                <span className="font-mono text-[#088395] font-bold text-sm">
                  {settings.dailySendingLimit} emails / day
                </span>
              </div>
              <input
                type="range"
                min="20"
                max="500"
                step="10"
                value={settings.dailySendingLimit}
                onChange={(e) => setSettings(prev => ({
                  ...prev,
                  dailySendingLimit: Number(e.target.value)
                }))}
                className="w-full accent-[#088395] cursor-pointer"
              />
              <div className="flex justify-between text-[11px] text-slate-400 mt-1">
                <span>20 (Safe warmup)</span>
                <span>150 (Recommended)</span>
                <span>500 (High-volume)</span>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-100 flex items-start gap-3">
              <input
                type="checkbox"
                id="optout"
                checked={settings.includeUnsubscribeLink}
                onChange={(e) => setSettings(prev => ({
                  ...prev,
                  includeUnsubscribeLink: e.target.checked
                }))}
                className="mt-1 h-4 w-4 rounded border-slate-300 text-[#088395] focus:ring-[#088395]"
              />
              <label htmlFor="optout" className="text-xs text-slate-700 cursor-pointer">
                <span className="font-semibold block text-slate-900">Include standard opt-out footer</span>
                <span>
                  Appends a single-click unsubscribe notice in outreach emails to comply with CAN-SPAM and GDPR guidelines.
                </span>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* CREATE / EDIT TEMPLATE MODAL */}
      {templateModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-2xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full p-6 space-y-4 max-h-[92vh] overflow-y-auto animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#088395]" />
                {editingTemplate ? 'Edit Client Email Template' : 'Create New Client Email Template'}
              </h3>
              <button
                onClick={() => setTemplateModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 text-sm font-semibold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4">
              {/* Template Name, Category & Sequence Role */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Template Display Name *
                  </label>
                  <input
                    type="text"
                    value={templateForm.name}
                    onChange={(e) => setTemplateForm(prev => ({ ...prev, name: e.target.value }))}
                    placeholder="e.g. 🏗️ Builder Site Milestone Intro"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#088395]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Target Client Segment *
                  </label>
                  <select
                    value={templateForm.category}
                    onChange={(e) => setTemplateForm(prev => ({ ...prev, category: e.target.value as TemplateCategory }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#088395] bg-white"
                  >
                    {TEMPLATE_CATEGORIES.map(cat => (
                      <option key={cat.id} value={cat.id}>
                        {cat.icon} {cat.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Campaign Stage (A / B Role)
                  </label>
                  <select
                    value={templateForm.templateRole}
                    onChange={(e) => setTemplateForm(prev => ({ ...prev, templateRole: e.target.value as TemplateRole }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#088395] bg-white"
                  >
                    {TEMPLATE_ROLES.map(role => (
                      <option key={role.id} value={role.id}>
                        {role.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Subject Line */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Email Subject Line *
                </label>
                <input
                  type="text"
                  value={templateForm.subject}
                  onChange={(e) => setTemplateForm(prev => ({ ...prev, subject: e.target.value }))}
                  placeholder="e.g. Project Scope & Inquiry for {{company}}"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#088395]"
                />
              </div>

              {/* Rich Text & HTML Email Editor */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Email Body Content (Rich Text & HTML Template) *
                </label>
                <RichEmailEditor
                  value={templateForm.body}
                  onChange={(html) => setTemplateForm(prev => ({ ...prev, body: html }))}
                  placeholder="Dear {{name}},&#10;&#10;Write your letter or choose a Layout Preset from the toolbar..."
                  minHeight="220px"
                  sampleData={sampleContact}
                />
              </div>

              {/* Default Active Checkbox */}
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="template-default-check"
                  checked={templateForm.isDefault}
                  onChange={(e) => setTemplateForm(prev => ({ ...prev, isDefault: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-[#088395] focus:ring-[#088395]"
                />
                <label htmlFor="template-default-check" className="text-xs font-semibold text-slate-700 cursor-pointer flex items-center gap-1.5">
                  <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                  Set as Active Default Template (Selected automatically when composing bulk email)
                </label>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                onClick={() => setTemplateModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveTemplateModal}
                title="Save template (Shortcut: Ctrl+S)"
                className="px-4 py-2 text-xs font-bold text-white bg-[#088395] hover:bg-[#066B7A] rounded-lg transition-colors flex items-center gap-2 cursor-pointer shadow-xs"
              >
                <Check className="w-4 h-4" />
                <span>{editingTemplate ? 'Update Template' : 'Save Template'}</span>
                <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-white/20 text-white rounded border border-white/30 tracking-tight">
                  Ctrl+S
                </kbd>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TEST CONNECTION MODAL */}
      {testModalOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-2xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Send className="w-4 h-4 text-[#088395]" />
                Test Mail Delivery Handshake
              </h3>
              <button
                onClick={() => {
                  setTestModalOpen(false);
                  setTestResult(null);
                }}
                className="text-slate-400 hover:text-slate-600 text-sm font-semibold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-slate-500">
              Send an instant verification ping to confirm SMTP credentials or OAuth authorization headers without running a full bulk campaign.
            </p>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Recipient Test Address
                </label>
                <input
                  type="email"
                  value={testRecipient}
                  onChange={(e) => setTestRecipient(e.target.value)}
                  placeholder="your-email@example.com"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#088395]"
                />
              </div>

              {testResult && (
                <div className={`p-3 rounded-lg text-xs flex items-start gap-2 ${
                  testResult.success 
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' 
                    : 'bg-red-50 text-red-800 border border-red-200'
                }`}>
                  {testResult.success ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  )}
                  <span className="leading-relaxed">{testResult.message}</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => {
                  setTestModalOpen(false);
                  setTestResult(null);
                }}
                className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Close
              </button>
              <button
                onClick={handleRunTestEmail}
                disabled={testSending || !testRecipient}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#088395] hover:bg-[#066B7A] rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {testSending ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Testing Handshake...
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    Send Verification Ping
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* OAUTH APP SETUP / POPUP FALLBACK MODAL */}
      {oauthSetupModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-2xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-6 space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-[#088395]" />
                {oauthSetupModal.popupBlocked
                  ? `Authorize ${oauthSetupModal.provider === 'google' ? 'Google Workspace' : 'Microsoft 365'}`
                  : `${oauthSetupModal.provider === 'google' ? 'Google Workspace' : 'Microsoft 365'} OAuth Setup Required`}
              </h3>
              <button
                onClick={() => setOauthSetupModal(null)}
                className="text-slate-400 hover:text-slate-600 text-sm font-semibold cursor-pointer"
              >
                ✕
              </button>
            </div>

            {oauthSetupModal.popupBlocked && oauthSetupModal.authUrl ? (
              <div className="space-y-4">
                <p className="text-xs text-slate-600 leading-relaxed">
                  Your browser blocked the automatic popup window. Click the button below to open the official authorization page and sign in to your mailbox.
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setOauthSetupModal(null)}
                    className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                  >
                    Cancel
                  </button>
                  <a
                    href={oauthSetupModal.authUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setOauthSetupModal(null)}
                    className="px-4 py-2 text-xs font-bold text-white bg-[#088395] hover:bg-[#066B7A] rounded-lg inline-flex items-center gap-1.5 shadow-xs"
                  >
                    Open Authorization Window &rarr;
                  </a>
                </div>
              </div>
            ) : (
              <div className="space-y-4 text-xs">
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-900 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>{oauthSetupModal.message}</span>
                </div>

                <div className="space-y-2">
                  <div className="font-semibold text-slate-800">
                    1. Register this Authorized Redirect URI in{' '}
                    {oauthSetupModal.provider === 'google' ? 'Google Cloud Console' : 'Azure Portal'}:
                  </div>
                  <div className="flex items-center gap-2 bg-slate-100 p-2 rounded-lg border border-slate-200 font-mono text-[11px] text-slate-800">
                    <span className="truncate flex-1">{oauthSetupModal.redirectUri}</span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(oauthSetupModal.redirectUri);
                        notify('Redirect URI copied to clipboard!', 'info');
                      }}
                      className="px-2 py-1 bg-white border border-slate-300 rounded text-[10px] font-semibold hover:bg-slate-50 cursor-pointer shrink-0"
                    >
                      Copy
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="font-semibold text-slate-800">
                    2. Add your OAuth Client credentials to <code className="bg-slate-100 px-1 rounded">Backend/.env</code>:
                  </div>
                  <pre className="bg-slate-900 text-slate-100 p-3 rounded-lg font-mono text-[11px] overflow-x-auto">
{oauthSetupModal.provider === 'google'
  ? `GOOGLE_CLIENT_ID="your-google-client-id.apps.googleusercontent.com"\nGOOGLE_CLIENT_SECRET="your-google-client-secret"`
  : `MICROSOFT_CLIENT_ID="your-azure-application-client-id"\nMICROSOFT_CLIENT_SECRET="your-azure-client-secret"\nMICROSOFT_TENANT_ID="common"`}
                  </pre>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => setOauthSetupModal(null)}
                    className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const prov = oauthSetupModal.provider;
                      setOauthSetupModal(null);
                      handleOAuthAction(prov);
                    }}
                    className="px-4 py-2 text-xs font-bold text-white bg-[#088395] hover:bg-[#066B7A] rounded-lg cursor-pointer shadow-xs"
                  >
                    Retry Authorization Popup
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
