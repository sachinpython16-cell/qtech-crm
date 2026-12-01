export type MailAuthMode = 'smtp' | 'oauth';

export type SMTPEncryption = 'tls' | 'ssl' | 'none';

export interface SMTPConfig {
  host: string;
  port: number;
  encryption: SMTPEncryption;
  username: string;
  password?: string;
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

export interface EmailTemplate {
  id: string;
  name: string;
  category: TemplateCategory;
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

export const DEFAULT_EMAIL_TEMPLATES: EmailTemplate[] = [
  {
    id: 'builder-partnership',
    name: '🏗️ Builder Project Collaboration Pitch',
    category: 'builders',
    isDefault: true,
    subject: 'Project Collaboration & Inquiry for {{company}}',
    body: `Dear {{name}},

I hope you are doing well.

I am reaching out to {{company}} regarding your upcoming building and development projects. We specialize in end-to-end technical execution, turnkey digital infrastructure, and project management solutions tailored for builders and real estate developers.

Understanding your key role as {{designation}}, we would welcome an opportunity to briefly present how our solutions accelerate site milestones and streamline project handovers.

Could we schedule a brief 10-minute discovery call next week at a time convenient for you?

Warm regards,
Business Development Team`
  },
  {
    id: 'builder-procurement',
    name: '🧱 Builder Material & Subcontracting Scope',
    category: 'builders',
    isDefault: false,
    subject: 'Vendor & Procurement Scope for {{company}} Developments',
    body: `Hello {{name}},

Hope your ongoing project sites are progressing smoothly.

We have been closely following {{company}}'s recent site launches. We provide specialized subcontracting support, vendor coordination, and verified quality assurances designed to meet rigorous developer specifications.

Could you please direct us to the relevant procurement or project engineering desk to share our company credentials and project portfolio?

Looking forward to hearing from you.

Best regards,
Commercial & Operations Desk`
  },
  {
    id: 'corporate-intro',
    name: '🏢 Corporate Digital Solutions & IT Scope',
    category: 'corporate',
    isDefault: false,
    subject: 'Exploring Strategic Partnership with {{company}}',
    body: `Hi {{name}},

I hope this email finds you well.

I am reaching out regarding {{company}}. We partner with corporate leaders to implement resilient enterprise software, cloud infrastructure, and operational workflows.

Given your leadership as {{designation}}, I would love to connect briefly to share how we have assisted peer organizations in modernizing systems with zero operational downtime.

Would you be open to an introductory conversation this Thursday or Friday?

Best regards,
Enterprise Strategy Team`
  },
  {
    id: 'pipeline-checkin',
    name: '⏱️ Inquiry & Active Deal Check-In',
    category: 'followup',
    isDefault: false,
    subject: 'Quick Follow-Up: {{company}} Project Scope',
    body: `Hi {{name}},

Following up on our earlier discussions regarding {{company}}. 

I wanted to check if there are any immediate inquiries, revised requirements, or project scopes where our team can assist you this month?

Happy to share our latest case studies or jump on a quick call at your convenience.

Warm regards,
Client Relations Team`
  },
  {
    id: 'vendor-partnership',
    name: '🤝 Vendor & Subcontractor Coordination',
    category: 'vendors',
    isDefault: false,
    subject: 'Vendor Onboarding & Partnership Discussion: {{company}}',
    body: `Hello {{name}},

We are currently reviewing strategic vendor partnerships for our upcoming client portfolio and would like to connect with {{company}}.

As {{designation}}, we would appreciate learning more about your active bandwidth and service capabilities for mutual collaboration.

Please let us know who is best to coordinate with on your team.

Sincerely,
Procurement & Alliances Team`
  }
];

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
      if (!data) return DEFAULT_EMAIL_TEMPLATES;
      const parsed = JSON.parse(data);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
      return DEFAULT_EMAIL_TEMPLATES;
    } catch {
      return DEFAULT_EMAIL_TEMPLATES;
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
  getDefault: (): EmailTemplate => {
    const templates = emailTemplatesStorage.get();
    return templates.find(t => t.isDefault) || templates[0] || DEFAULT_EMAIL_TEMPLATES[0];
  }
};
