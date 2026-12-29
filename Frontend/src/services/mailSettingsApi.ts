import { fetchWithAuth } from './authApi';
import {
  EmailTemplate,
  MailSettings,
  TemplateCategory,
  TemplateRole,
  DEFAULT_MAIL_SETTINGS,
} from '../types/outreach';

async function extractErrorMessage(res: Response): Promise<string> {
  try {
    const errorData = await res.json();
    if (errorData?.detail) {
      if (typeof errorData.detail === 'string') return errorData.detail;
      if (Array.isArray(errorData.detail)) {
        return errorData.detail.map((d: any) => d.msg || JSON.stringify(d)).join(', ');
      }
    }
    return `Request failed with status ${res.status}`;
  } catch {
    return `Server returned status ${res.status}`;
  }
}

export function normalizeMailSettings(data: any): MailSettings {
  return {
    authMode: data.auth_mode || 'smtp',
    smtp: {
      host: data.smtp?.host || 'smtp.gmail.com',
      port: data.smtp?.port ?? 587,
      encryption: data.smtp?.encryption || 'tls',
      username: data.smtp?.username || '',
      password: '',
      hasPassword: Boolean(data.smtp?.has_password),
      fromName: data.smtp?.from_name || 'RelateFlow CRM Outreach',
      fromEmail: data.smtp?.from_email || '',
      replyTo: data.smtp?.reply_to || '',
    },
    oauth: {
      google: {
        provider: 'google',
        connected: Boolean(data.oauth?.google?.connected),
        connectedEmail: data.oauth?.google?.connected_email || undefined,
        connectedAt: data.oauth?.google?.connected_at || undefined,
        scopes: DEFAULT_MAIL_SETTINGS.oauth.google.scopes,
      },
      microsoft: {
        provider: 'microsoft',
        connected: Boolean(data.oauth?.microsoft?.connected),
        connectedEmail: data.oauth?.microsoft?.connected_email || undefined,
        connectedAt: data.oauth?.microsoft?.connected_at || undefined,
        scopes: DEFAULT_MAIL_SETTINGS.oauth.microsoft.scopes,
      },
    },
    dailySendingLimit: data.daily_sending_limit ?? 150,
    includeUnsubscribeLink: data.include_unsubscribe_link ?? true,
    signature: data.signature ?? DEFAULT_MAIL_SETTINGS.signature,
  };
}

export function normalizeEmailTemplate(item: any): EmailTemplate {
  return {
    id: String(item.id),
    name: item.name,
    category: (item.category || 'custom') as TemplateCategory,
    templateRole: (item.template_role || 'general') as TemplateRole,
    subject: item.subject,
    body: item.body,
    isDefault: Boolean(item.is_default),
    createdAt: item.created_at,
    updatedAt: item.updated_at,
  };
}

export const mailSettingsApi = {
  async getSettings(): Promise<MailSettings> {
    const res = await fetchWithAuth('/mail-settings');
    if (!res.ok) throw new Error(await extractErrorMessage(res));
    return normalizeMailSettings(await res.json());
  },

  async updateSettings(settings: MailSettings): Promise<MailSettings> {
    const res = await fetchWithAuth('/mail-settings', {
      method: 'PUT',
      body: JSON.stringify({
        auth_mode: settings.authMode,
        smtp: {
          host: settings.smtp.host,
          port: settings.smtp.port,
          encryption: settings.smtp.encryption,
          username: settings.smtp.username,
          ...(settings.smtp.password ? { password: settings.smtp.password } : {}),
          from_name: settings.smtp.fromName,
          from_email: settings.smtp.fromEmail,
          reply_to: settings.smtp.replyTo || '',
        },
        daily_sending_limit: settings.dailySendingLimit,
        include_unsubscribe_link: settings.includeUnsubscribeLink,
        signature: settings.signature ?? '',
      }),
    });
    if (!res.ok) throw new Error(await extractErrorMessage(res));
    return normalizeMailSettings(await res.json());
  },

  async testConnection(
    recipientEmail: string,
    sendSampleEmail = true
  ): Promise<{ success: boolean; message: string }> {
    const res = await fetchWithAuth('/mail-settings/test', {
      method: 'POST',
      body: JSON.stringify({
        recipient_email: recipientEmail,
        send_sample_email: sendSampleEmail,
      }),
    });
    if (!res.ok) throw new Error(await extractErrorMessage(res));
    return res.json();
  },

  async authorizeOAuth(provider: 'google' | 'microsoft'): Promise<{
    configured: boolean;
    provider: 'google' | 'microsoft';
    auth_url?: string | null;
    redirect_uri: string;
    message: string;
  }> {
    const origin = encodeURIComponent(window.location.origin);
    const res = await fetchWithAuth(`/mail-settings/oauth/${provider}/authorize?origin=${origin}`);
    if (!res.ok) throw new Error(await extractErrorMessage(res));
    return res.json();
  },

  async connectOAuth(provider: 'google' | 'microsoft', email?: string): Promise<MailSettings> {
    const res = await fetchWithAuth(`/mail-settings/oauth/${provider}/connect`, {
      method: 'POST',
      body: JSON.stringify({ email: email || undefined }),
    });
    if (!res.ok) throw new Error(await extractErrorMessage(res));
    return normalizeMailSettings(await res.json());
  },

  async disconnectOAuth(provider: 'google' | 'microsoft'): Promise<MailSettings> {
    const res = await fetchWithAuth(`/mail-settings/oauth/${provider}`, {
      method: 'DELETE',
    });
    if (!res.ok) throw new Error(await extractErrorMessage(res));
    return normalizeMailSettings(await res.json());
  },
};

export const emailTemplatesApi = {
  async listTemplates(params?: { category?: string; search?: string }): Promise<EmailTemplate[]> {
    const query = new URLSearchParams();
    if (params?.category && params.category !== 'all') query.append('category', params.category);
    if (params?.search) query.append('search', params.search);
    const endpoint = `/email-templates${query.toString() ? `?${query.toString()}` : ''}`;
    const res = await fetchWithAuth(endpoint);
    if (!res.ok) throw new Error(await extractErrorMessage(res));
    const data = await res.json();
    return (data.items || []).map(normalizeEmailTemplate);
  },

  async createTemplate(payload: {
    name: string;
    category: TemplateCategory;
    templateRole?: TemplateRole;
    subject: string;
    body: string;
    isDefault?: boolean;
  }): Promise<EmailTemplate> {
    const res = await fetchWithAuth('/email-templates', {
      method: 'POST',
      body: JSON.stringify({
        name: payload.name,
        category: payload.category,
        template_role: payload.templateRole || 'general',
        subject: payload.subject,
        body: payload.body,
        is_default: Boolean(payload.isDefault),
      }),
    });
    if (!res.ok) throw new Error(await extractErrorMessage(res));
    return normalizeEmailTemplate(await res.json());
  },

  async updateTemplate(
    id: string,
    payload: {
      name?: string;
      category?: TemplateCategory;
      templateRole?: TemplateRole;
      subject?: string;
      body?: string;
      isDefault?: boolean;
    }
  ): Promise<EmailTemplate> {
    const res = await fetchWithAuth(`/email-templates/${id}`, {
      method: 'PUT',
      body: JSON.stringify({
        ...(payload.name !== undefined ? { name: payload.name } : {}),
        ...(payload.category !== undefined ? { category: payload.category } : {}),
        ...(payload.templateRole !== undefined ? { template_role: payload.templateRole } : {}),
        ...(payload.subject !== undefined ? { subject: payload.subject } : {}),
        ...(payload.body !== undefined ? { body: payload.body } : {}),
        ...(payload.isDefault !== undefined ? { is_default: payload.isDefault } : {}),
      }),
    });
    if (!res.ok) throw new Error(await extractErrorMessage(res));
    return normalizeEmailTemplate(await res.json());
  },

  async setDefaultTemplate(id: string): Promise<EmailTemplate> {
    const res = await fetchWithAuth(`/email-templates/${id}/set-default`, {
      method: 'POST',
    });
    if (!res.ok) throw new Error(await extractErrorMessage(res));
    return normalizeEmailTemplate(await res.json());
  },

  async duplicateTemplate(id: string): Promise<EmailTemplate> {
    const res = await fetchWithAuth(`/email-templates/${id}/duplicate`, {
      method: 'POST',
    });
    if (!res.ok) throw new Error(await extractErrorMessage(res));
    return normalizeEmailTemplate(await res.json());
  },

  async deleteTemplate(id: string): Promise<void> {
    const res = await fetchWithAuth(`/email-templates/${id}`, {
      method: 'DELETE',
    });
    if (!res.ok) throw new Error(await extractErrorMessage(res));
  },
};
