export type MailAuthMode = 'smtp' | 'oauth';

export type SMTPEncryption = 'tls' | 'ssl' | 'none';

export interface SMTPConfig {
  host: string;
  port: number;
  encryption: SMTPEncryption;
  username: string;
  password?: string;
  hasPassword?: boolean;
  fromName: string;
  fromEmail: string;
  replyTo?: string;
}

export interface OAuthConfig {
  provider: 'google' | 'microsoft';
  connected: boolean;
  connectedEmail?: string;
  connectedAt?: string;
  scopes?: string[];
}

export interface MailSettings {
  authMode: MailAuthMode;
  smtp: SMTPConfig;
  oauth: {
    google: OAuthConfig;
    microsoft: OAuthConfig;
  };
  dailySendingLimit: number;
  includeUnsubscribeLink: boolean;
  signature?: string;
}

export type TemplateCategory = 'builders' | 'corporate' | 'followup' | 'vendors' | 'custom';
export type TemplateRole = 'general' | 'template_a' | 'template_b';
export type FollowUpMode = 'none' | 'manual' | 'auto_on_read';

export const TEMPLATE_ROLES: { id: TemplateRole; label: string; badge: string; description: string }[] = [
  { id: 'general', label: 'General Template', badge: 'General', description: 'Usable for any outreach step' },
  { id: 'template_a', label: 'Template A (First Touch)', badge: 'Template A', description: 'Initial outreach email with read tracking' },
  { id: 'template_b', label: 'Template B (On-Read Follow-up)', badge: 'Template B', description: 'Follow-up sent after contact reads Template A' },
];

export interface EmailTemplate {
  id: string;
  name: string;
  category: TemplateCategory;
  templateRole?: TemplateRole;
  subject: string;
  body: string;
  isDefault?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface BulkSendResultItem {
  contactId: string;
  contactName: string;
  contactEmail: string;
  companyName: string;
  status: 'sent' | 'failed' | 'skipped_no_email';
  sentAt?: string;
  error?: string;
}

export interface BulkEmailJob {
  id: string;
  createdAt: string;
  subject: string;
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  results: BulkSendResultItem[];
}

export const TEMPLATE_CATEGORIES: { id: TemplateCategory; label: string; icon: string; description: string }[] = [
  { id: 'builders', label: 'Builders & Real Estate', icon: '🏗️', description: 'Real estate developers, civil builders, site directors' },
  { id: 'corporate', label: 'Corporate & Enterprise', icon: '🏢', description: 'Business heads, corporate executives, IT directors' },
  { id: 'followup', label: 'Follow-ups & Inquiries', icon: '⏱️', description: 'Checking in on active inquiries, pipeline touches' },
  { id: 'vendors', label: 'Vendors & Subcontractors', icon: '🤝', description: 'Suppliers, external contractors, trade partners' },
  { id: 'custom', label: 'Custom / Other', icon: '✏️', description: 'Special announcements, seasonal notes, custom pitches' },
];

export const DEFAULT_EMAIL_TEMPLATES: EmailTemplate[] = [];

const MAIL_SETTINGS_KEY = 'relateflow_mail_settings';
const EMAIL_TEMPLATES_KEY = 'relateflow_email_templates';

export const DEFAULT_MAIL_SETTINGS: MailSettings = {
  authMode: 'smtp',
  smtp: {
    host: 'smtp.gmail.com',
    port: 587,
    encryption: 'tls',
    username: 'outreach@relateflow.io',
    password: '',
    fromName: 'RelateFlow CRM Outreach',
    fromEmail: 'outreach@relateflow.io',
    replyTo: 'contact@relateflow.io'
  },
  oauth: {
    google: {
      provider: 'google',
      connected: false,
      scopes: ['https://www.googleapis.com/auth/gmail.send']
    },
    microsoft: {
      provider: 'microsoft',
      connected: false,
      scopes: ['Mail.Send', 'User.Read']
    }
  },
  dailySendingLimit: 150,
  includeUnsubscribeLink: true,
  signature: `--\nSent via RelateFlow B2B CRM Portal\nConfidential Business Communication`
};

export const mailSettingsStorage = {
  get: (): MailSettings => {
    try {
      const data = localStorage.getItem(MAIL_SETTINGS_KEY);
      if (!data) return DEFAULT_MAIL_SETTINGS;
      const parsed = JSON.parse(data);
      return { ...DEFAULT_MAIL_SETTINGS, ...parsed };
    } catch {
      return DEFAULT_MAIL_SETTINGS;
    }
  },
  save: (settings: MailSettings): void => {
    try {
      localStorage.setItem(MAIL_SETTINGS_KEY, JSON.stringify(settings));
    } catch (e) {
      console.error('Failed to save mail settings to localStorage', e);
    }
  }
};

export const emailTemplatesStorage = {
  get: (): EmailTemplate[] => {
    try {
      const data = localStorage.getItem(EMAIL_TEMPLATES_KEY);
      if (!data) return [];
      const parsed = JSON.parse(data);
      if (Array.isArray(parsed)) {
        return parsed;
      }
      return [];
    } catch {
      return [];
    }
  },
  save: (templates: EmailTemplate[]): void => {
    try {
      localStorage.setItem(EMAIL_TEMPLATES_KEY, JSON.stringify(templates));
    } catch (e) {
      console.error('Failed to save email templates to localStorage', e);
    }
  },
  add: (template: Omit<EmailTemplate, 'id' | 'createdAt' | 'updatedAt'>): EmailTemplate => {
    const templates = emailTemplatesStorage.get();
    const newTemplate: EmailTemplate = {
      ...template,
      id: `tmpl-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      isDefault: template.isDefault || templates.length === 0,
    };

    let updated = [newTemplate, ...templates];
    if (newTemplate.isDefault) {
      updated = updated.map(t => t.id === newTemplate.id ? t : { ...t, isDefault: false });
    }
    emailTemplatesStorage.save(updated);
    return newTemplate;
  },
  update: (id: string, updates: Partial<EmailTemplate>): EmailTemplate[] => {
    const templates = emailTemplatesStorage.get();
    let updated = templates.map(t => {
      if (t.id === id) {
        return { ...t, ...updates, updatedAt: new Date().toISOString() };
      }
      return t;
    });

    if (updates.isDefault) {
      updated = updated.map(t => t.id === id ? { ...t, isDefault: true } : { ...t, isDefault: false });
    }

    emailTemplatesStorage.save(updated);
    return updated;
  },
  delete: (id: string): EmailTemplate[] => {
    const templates = emailTemplatesStorage.get();
    const updated = templates.filter(t => t.id !== id);
    // If deleted template was default, make first template default
    if (updated.length > 0 && !updated.some(t => t.isDefault)) {
      updated[0].isDefault = true;
    }
    emailTemplatesStorage.save(updated);
    return updated;
  },
  setDefault: (id: string): EmailTemplate[] => {
    const templates = emailTemplatesStorage.get();
    const updated = templates.map(t => ({
      ...t,
      isDefault: t.id === id
    }));
    emailTemplatesStorage.save(updated);
    return updated;
  },
  duplicate: (id: string): EmailTemplate | null => {
    const templates = emailTemplatesStorage.get();
    const target = templates.find(t => t.id === id);
    if (!target) return null;

    const copy: EmailTemplate = {
      ...target,
      id: `tmpl-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      name: `${target.name} (Copy)`,
      isDefault: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const updated = [copy, ...templates];
    emailTemplatesStorage.save(updated);
    return copy;
  },
  getDefault: (): EmailTemplate | null => {
    const templates = emailTemplatesStorage.get();
    return templates.find(t => t.isDefault) || templates[0] || null;
  }
};
