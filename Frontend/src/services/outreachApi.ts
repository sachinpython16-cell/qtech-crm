import { fetchWithAuth } from './authApi';
import { BulkSendResultItem, FollowUpMode } from '../types/outreach';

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
  opened_count: number;
  followup_mode: FollowUpMode;
  followup_template_id?: number | null;
  followup_subject?: string | null;
  followup_delay_minutes: number;
  followup_sent_count: number;
  parent_campaign_id?: number | null;
  progress_percent: number;
  error_message?: string | null;
  created_at: string;
  completed_at?: string | null;
}

export interface BackendOutreachRecipientLog {
  id: number;
  campaign_id: number;
  contact_id?: number | null;
  company_id?: number | null;
  contact_name: string;
  company_name: string;
  recipient_email?: string | null;
  step_number: number;
  tracking_token?: string | null;
  status: 'pending' | 'sent' | 'failed' | 'skipped_no_email';
  error_message?: string | null;
  sent_at?: string | null;
  opened_at?: string | null;
  last_opened_at?: string | null;
  open_count: number;
  click_count: number;
  followup_status: 'none' | 'waiting_read' | 'scheduled' | 'queued' | 'sent' | 'failed' | 'skipped';
  followup_due_at?: string | null;
  followup_sent_at?: string | null;
  parent_log_id?: number | null;
}

export interface BackendOutreachCampaign {
  id: number;
  subject?: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  total_recipients: number;
  sent_count: number;
  failed_count: number;
  skipped_count: number;
  opened_count: number;
  followup_mode: FollowUpMode;
  followup_template_id?: number | null;
  followup_subject?: string | null;
  followup_body_html?: string | null;
  followup_delay_minutes: number;
  followup_sent_count: number;
  parent_campaign_id?: number | null;
  progress_percent: number;
  error_message?: string | null;
  created_at?: string;
  completed_at?: string | null;
  logs: BackendOutreachRecipientLog[];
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
    .filter((l) => l.status !== 'pending' && l.step_number !== 2)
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
    followupMode?: FollowUpMode;
    followupTemplateId?: number;
    followupSubject?: string;
    followupBodyHtml?: string;
    followupDelayMinutes?: number;
    trackingBaseUrl?: string;
  }): Promise<BackendOutreachCampaign> {
    const res = await fetchWithAuth('/outreach/send-bulk', {
      method: 'POST',
      body: JSON.stringify({
        contact_ids: payload.contactIds,
        subject: payload.subject,
        body_html: payload.bodyHtml,
        ...(payload.templateId ? { template_id: payload.templateId } : {}),
        log_interactions: payload.logInteractions ?? true,
        followup_mode: payload.followupMode || 'none',
        ...(payload.followupTemplateId ? { followup_template_id: payload.followupTemplateId } : {}),
        ...(payload.followupSubject ? { followup_subject: payload.followupSubject } : {}),
        ...(payload.followupBodyHtml ? { followup_body_html: payload.followupBodyHtml } : {}),
        followup_delay_minutes: payload.followupDelayMinutes ?? 0,
        tracking_base_url:
          payload.trackingBaseUrl ??
          (typeof window !== 'undefined' ? window.location.origin : undefined),
      }),
    });
    if (!res.ok) throw new Error(await extractErrorMessage(res));
    return res.json();
  },

  async sendManualFollowUp(
    campaignId: number,
    payload: {
      contactIds?: number[];
      followupTemplateId?: number;
      followupSubject?: string;
      followupBodyHtml?: string;
      logInteractions?: boolean;
      trackingBaseUrl?: string;
    }
  ): Promise<BackendOutreachCampaign> {
    const res = await fetchWithAuth(`/outreach/campaigns/${campaignId}/send-followup`, {
      method: 'POST',
      body: JSON.stringify({
        ...(payload.contactIds && payload.contactIds.length > 0
          ? { contact_ids: payload.contactIds }
          : {}),
        ...(payload.followupTemplateId ? { followup_template_id: payload.followupTemplateId } : {}),
        ...(payload.followupSubject ? { followup_subject: payload.followupSubject } : {}),
        ...(payload.followupBodyHtml ? { followup_body_html: payload.followupBodyHtml } : {}),
        log_interactions: payload.logInteractions ?? true,
        tracking_base_url:
          payload.trackingBaseUrl ??
          (typeof window !== 'undefined' ? window.location.origin : undefined),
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

  async getTrackingStatus(): Promise<{
    tracking_enabled: boolean;
    public_base_url: string;
  }> {
    const res = await fetchWithAuth('/outreach/tracking-status');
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
