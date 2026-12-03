import { fetchWithAuth } from './authApi';
import { BulkSendResultItem } from '../types/outreach';

export interface BackendOutreachCampaignSummary {
  id: number;
  user_id: number;
  template_id?: number | null;
  subject: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  total_recipients: number;
  sent_count: number;
  failed_count: number;
  skipped_count: number;
  progress_percent: number;
  error_message?: string | null;
  created_at: string;
  completed_at?: string | null;
}

export interface BackendOutreachCampaign {
  id: number;
  subject?: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  total_recipients: number;
  sent_count: number;
  failed_count: number;
  skipped_count: number;
  progress_percent: number;
  error_message?: string | null;
  created_at?: string;
  completed_at?: string | null;
  logs: Array<{
    id: number;
    contact_id?: number | null;
    contact_name: string;
    company_name: string;
    recipient_email?: string | null;
    status: 'pending' | 'sent' | 'failed' | 'skipped_no_email';
    error_message?: string | null;
    sent_at?: string | null;
  }>;
}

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

export function mapLogsToResultItems(
  logs: BackendOutreachCampaign['logs']
): BulkSendResultItem[] {
  return logs
    .filter((l) => l.status !== 'pending')
    .map((l) => ({
      contactId: String(l.contact_id ?? l.id),
      contactName: l.contact_name,
      contactEmail: l.recipient_email || 'N/A',
      companyName: l.company_name,
      status: l.status === 'pending' ? 'sent' : l.status,
      sentAt: l.sent_at ? new Date(l.sent_at).toLocaleTimeString() : undefined,
      error: l.error_message || undefined,
    }));
}

export const outreachApi = {
  async sendBulk(payload: {
    contactIds: number[];
    subject: string;
    bodyHtml: string;
    templateId?: number;
    logInteractions?: boolean;
  }): Promise<BackendOutreachCampaign> {
    const res = await fetchWithAuth('/outreach/send-bulk', {
      method: 'POST',
      body: JSON.stringify({
        contact_ids: payload.contactIds,
        subject: payload.subject,
        body_html: payload.bodyHtml,
        ...(payload.templateId ? { template_id: payload.templateId } : {}),
        log_interactions: payload.logInteractions ?? true,
      }),
    });
    if (!res.ok) throw new Error(await extractErrorMessage(res));
    return res.json();
  },

  async getCampaignStatus(campaignId: number): Promise<BackendOutreachCampaign> {
    const res = await fetchWithAuth(`/outreach/campaigns/${campaignId}`);
    if (!res.ok) throw new Error(await extractErrorMessage(res));
    return res.json();
  },

  async listCampaigns(skip = 0, limit = 50): Promise<{
    total: number;
    items: BackendOutreachCampaignSummary[];
  }> {
    const res = await fetchWithAuth(`/outreach/campaigns?skip=${skip}&limit=${limit}`);
    if (!res.ok) throw new Error(await extractErrorMessage(res));
    return res.json();
  },

  async retryFailedCampaign(campaignId: number): Promise<BackendOutreachCampaign> {
    const res = await fetchWithAuth(`/outreach/campaigns/${campaignId}/retry-failed`, {
      method: 'POST',
    });
    if (!res.ok) throw new Error(await extractErrorMessage(res));
    return res.json();
  },

  async getQuotaStatus(): Promise<{
    daily_limit: number;
    sent_today: number;
    remaining_today: number;
  }> {
    const res = await fetchWithAuth('/outreach/quota');
    if (!res.ok) throw new Error(await extractErrorMessage(res));
    return res.json();
  },
};
